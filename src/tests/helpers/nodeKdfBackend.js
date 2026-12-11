// Node stand-in for the native KDF backend (src/utils/crypto/kdfNative.js).
// Node 24.7+ has crypto.argon2 (OpenSSL). Node 22 (.nvmrc) does not; see the
// fallbacks below.
const nodeCrypto = require('crypto');
const { Buffer } = require('buffer');

const hasNativeArgon2 = typeof nodeCrypto.argon2 === 'function';

const nativeArgon2id = ({ password, salt, memoryKiB, passes, parallelism, outputBytes, secret, associatedData }) =>
  new Promise((resolve, reject) =>
    nodeCrypto.argon2(
      'argon2id',
      {
        message: password,
        nonce: salt,
        parallelism,
        tagLength: outputBytes,
        memory: memoryKiB,
        passes,
        ...(secret ? { secret } : {}),
        ...(associatedData ? { associatedData } : {}),
      },
      (err, out) => (err ? reject(err) : resolve(Buffer.from(out))),
    ),
  );

// Pure-JS Argon2id inside Jest's vm runs about 20x slower than plain Node
// (about 45 s for m=65536, t=3). This guard keeps a production-cost
// derivation from running there: it would look like a hang.
const SLOW_JS_MAX_COST = 4096; // memoryKiB * passes
const slowPathError = ({ memoryKiB, passes }) =>
  new Error(
    `Argon2id with m=${memoryKiB} KiB, t=${passes} would run on the pure-JS fallback inside Jest ` +
      `(Node ${process.versions.node} has no crypto.argon2; it arrives in Node 24.7). That takes about ` +
      'a minute per derivation. Run the tests on Node 24.7 or newer (nvm use 24), or call ' +
      'argon2idExact, which runs the real parameters in a plain Node child process.',
  );

const nobleArgon2id = ({ password, salt, memoryKiB, passes, parallelism, outputBytes, secret, associatedData }) => {
  if (memoryKiB * passes > SLOW_JS_MAX_COST) throw slowPathError({ memoryKiB, passes });
  const { argon2idAsync } = require('@noble/hashes/argon2');
  return argon2idAsync(password, salt, {
    t: passes,
    m: memoryKiB,
    p: parallelism,
    dkLen: outputBytes,
    ...(secret ? { key: secret } : {}),
    ...(associatedData ? { personalization: associatedData } : {}),
  }).then(out => Buffer.from(out));
};

// Test backend for app code. With native crypto.argon2 it uses the stored
// parameters as they are. Without it (Node 22), it derives with light
// parameters (m <= 256 KiB, t = 1): the same code path and a deterministic
// key that depends on every input, but fast. Header values in the envelope
// stay the production ones. Known-answer checks must use argon2idExact.
const LIGHT_MEMORY_KIB = 256;
const argon2id = args => {
  if (hasNativeArgon2) return nativeArgon2id(args);
  return Promise.resolve().then(() =>
    nobleArgon2id({
      ...args,
      memoryKiB: Math.max(8 * args.parallelism, Math.min(args.memoryKiB, LIGHT_MEMORY_KIB)),
      passes: 1,
    }),
  );
};

// Real parameters, always. Native crypto.argon2 when present. Otherwise a
// plain Node child process runs @noble/hashes (about 2 s for m=65536, t=3),
// outside Jest's vm.
const CHILD_SCRIPT = `
const { argon2idAsync } = require(process.argv[1]);
let raw = '';
process.stdin.on('data', d => { raw += d; });
process.stdin.on('end', async () => {
  const a = JSON.parse(raw);
  const h = k => (a[k] ? Buffer.from(a[k], 'hex') : undefined);
  const out = await argon2idAsync(h('password'), h('salt'), {
    t: a.passes, m: a.memoryKiB, p: a.parallelism, dkLen: a.outputBytes,
    ...(a.secret ? { key: h('secret') } : {}),
    ...(a.associatedData ? { personalization: h('associatedData') } : {}),
  });
  process.stdout.write(Buffer.from(out).toString('hex'));
});
`;

const argon2idExact = args => {
  if (hasNativeArgon2) return nativeArgon2id(args);
  const { execFile } = require('child_process');
  const hex = b => (b ? Buffer.from(b).toString('hex') : undefined);
  const payload = JSON.stringify({
    password: hex(args.password),
    salt: hex(args.salt),
    secret: hex(args.secret),
    associatedData: hex(args.associatedData),
    memoryKiB: args.memoryKiB,
    passes: args.passes,
    parallelism: args.parallelism,
    outputBytes: args.outputBytes,
  });
  return new Promise((resolve, reject) => {
    const child = execFile(
      process.execPath,
      ['-e', CHILD_SCRIPT, require.resolve('@noble/hashes/argon2')],
      { timeout: 120000, maxBuffer: 1 << 20 },
      (err, stdout, stderr) =>
        err ? reject(new Error(`argon2idExact child process failed: ${stderr || err.message}`)) : resolve(Buffer.from(stdout.trim(), 'hex')),
    );
    child.stdin.end(payload);
  });
};

const pbkdf2Sha256 = ({ password, salt, iterations, outputBytes }) =>
  new Promise((resolve, reject) =>
    nodeCrypto.pbkdf2(password, salt, iterations, outputBytes, 'sha256', (err, out) =>
      err ? reject(err) : resolve(Buffer.from(out)),
    ),
  );

module.exports = { argon2id, argon2idExact, pbkdf2Sha256 };
