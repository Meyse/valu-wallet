// Builds src/tests/helpers/backupGolden.json from the cloud backup file format
// in the plan (A3) with Node's crypto only. It shares no code with
// src/utils/crypto/envelope.js, so the fixture checks the format, not just
// the encoder. Inputs are fixed test values, not secrets. Needs Node >= 24.7
// (crypto.argon2Sync).
// Run: node scripts/make-backup-golden.js > src/tests/helpers/backupGolden.json
const crypto = require('crypto');

const password = 'golden test password';
const plaintext = JSON.stringify({
  seed: 'abandon ability able about above absent absorb abstract absurd abuse access accident',
  channel: 'electrum',
});

const gcm = (key, nonce, pt, aad) => {
  const c = crypto.createCipheriv('aes-256-gcm', key, nonce);
  c.setAAD(aad);
  return Buffer.concat([c.update(pt), c.final(), c.getAuthTag()]);
};
const base64Url = buf => buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

// The exact header bytes are the GCM associated data.
const backupFile = ({ kdf, key, nonce, createdAt, backupId }) => {
  const header = Buffer.from(JSON.stringify({ v: 1, createdAt, backupId, kdf, cipher: { id: 'aes-256-gcm', nonce: nonce.toString('base64') } }), 'utf8');
  return {
    format: 'valu-wallet-backup',
    header: base64Url(header),
    ct: gcm(key, nonce, Buffer.from(plaintext, 'utf8'), header).toString('base64'),
  };
};

// The production default: Argon2id v1.3, m = 64 MiB, t = 3, p = 1, 16-byte salt.
const aSalt = Buffer.alloc(16, 0x11);
const aNonce = Buffer.alloc(12, 0x22);
const aKdf = { id: 'argon2id', ver: 19, m: 65536, t: 3, p: 1, salt: aSalt.toString('base64') };
const aKey = crypto.argon2Sync('argon2id', {
  message: Buffer.from(password, 'utf8'), nonce: aSalt, parallelism: 1, tagLength: 32, memory: 65536, passes: 3,
});
const backupArgon2id = backupFile({ kdf: aKdf, key: aKey, nonce: aNonce, createdAt: '2026-12-04T12:00:00Z', backupId: 'ffeeddccbbaa99887766554433221100' });

// The second adapter: PBKDF2-SHA256, 600,000 iterations.
const bSalt = Buffer.alloc(16, 0x55);
const bNonce = Buffer.alloc(12, 0x66);
const bKdf = { id: 'pbkdf2-sha256', iter: 600000, salt: bSalt.toString('base64') };
const bKey = crypto.pbkdf2Sync(Buffer.from(password, 'utf8'), bSalt, 600000, 32, 'sha256');
const backup = backupFile({ kdf: bKdf, key: bKey, nonce: bNonce, createdAt: '2026-11-26T12:00:00Z', backupId: '00112233445566778899aabbccddeeff' });

process.stdout.write(JSON.stringify({
  note: 'Fixed test inputs; see scripts/make-backup-golden.js. Not a real wallet.',
  password, backupPlaintext: plaintext, backup, backupArgon2id,
}, null, 2) + '\n');
