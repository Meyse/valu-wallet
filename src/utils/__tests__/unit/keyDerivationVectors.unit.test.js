// Known-answer tests for the PBKDF2 and BIP39 code that derives wallet keys.
// Every expected value is copied from a published test vector, never from
// running this code:
// - RFC 6070 section 2 (PBKDF2-HMAC-SHA1)
// - RFC 7914 section 11 (PBKDF2-HMAC-SHA256)
// - Trezor BIP39 vectors (../fixtures/bip39TrezorEnglishVectors.json)
//
// Jest resolves `pbkdf2` to its Node entry (index.js, Node crypto).
// Metro reads the `browser` field of pbkdf2/package.json and ships the pure JS
// build: `./index.js` -> `./browser.js` and `./lib/sync.js` ->
// `./lib/sync-browser.js`. Jest ignores that field, so loadMetroPbkdf2()
// applies the same two mappings. The tests run both builds, and run `bip39`
// against both.

const trezor = require('../fixtures/bip39TrezorEnglishVectors.json');

const hex = s => s.replace(/\s+/g, '');

// Must run inside jest.isolateModules. Returns the pbkdf2 module as Metro
// builds it, and throws if `pbkdf2Sync` is not lib/sync-browser.js.
const mockMetroPbkdf2 = () => {
  let syncBrowser;
  jest.doMock(require.resolve('pbkdf2/lib/sync'), () => {
    syncBrowser = jest.requireActual('pbkdf2/lib/sync-browser');
    return syncBrowser;
  });
  const impl = require('pbkdf2/browser');
  if (syncBrowser == null || impl.pbkdf2Sync !== syncBrowser) {
    throw new Error('pbkdf2/browser did not load lib/sync-browser.js');
  }
  return impl;
};

const loadMetroPbkdf2 = () => {
  let impl;
  jest.isolateModules(() => {
    impl = mockMetroPbkdf2();
  });
  jest.dontMock(require.resolve('pbkdf2/lib/sync'));
  return impl;
};

// RFC 6070 section 2. The c = 16777216 vector is left out: it takes minutes.
const RFC6070_SHA1 = [
  {P: 'password', S: 'salt', c: 1, dkLen: 20,
    DK: '0c 60 c8 0f 96 1f 0e 71 f3 a9 b5 24 af 60 12 06 2f e0 37 a6'},
  {P: 'password', S: 'salt', c: 2, dkLen: 20,
    DK: 'ea 6c 01 4d c7 2d 6f 8c cd 1e d9 2a ce 1d 41 f0 d8 de 89 57'},
  {P: 'password', S: 'salt', c: 4096, dkLen: 20,
    DK: '4b 00 79 01 b7 65 48 9a be ad 49 d9 26 f7 21 d0 65 a4 29 c1'},
  {P: 'passwordPASSWORDpassword', S: 'saltSALTsaltSALTsaltSALTsaltSALTsalt',
    c: 4096, dkLen: 25,
    DK: '3d 2e ec 4f e4 1c 84 9b 80 c8 d8 36 62 c0 e4 4a 8b 29 1a 96 4c f2 f0 70 38'},
  {P: 'pass\0word', S: 'sa\0lt', c: 4096, dkLen: 16,
    DK: '56 fa 6a a7 55 48 09 9d cc 37 d7 f0 34 25 e0 c3'},
];

// RFC 7914 section 11.
const RFC7914_SHA256 = [
  {P: 'passwd', S: 'salt', c: 1, dkLen: 64,
    DK: `55 ac 04 6e 56 e3 08 9f ec 16 91 c2 25 44 b6 05
         f9 41 85 21 6d de 04 65 e6 8b 9d 57 c2 0d ac bc
         49 ca 9c cc f1 79 b6 45 99 16 64 b3 9d 77 ef 31
         7c 71 b8 45 b1 e3 0b d5 09 11 20 41 d3 a1 97 83`},
  {P: 'Password', S: 'NaCl', c: 80000, dkLen: 64,
    DK: `4d dc d8 f6 0b 98 be 21 83 0c ee 5e f2 27 01 f9
         64 1a 44 18 d0 4c 04 14 ae ff 08 87 6b 34 ab 56
         a1 d4 25 a1 22 58 33 54 9a db 84 1b 51 c9 b3 17
         6a 27 2b de bb a1 d0 78 47 8f 62 b3 97 f3 3c 8d`},
];

const PBKDF2_CASES = [
  ...RFC6070_SHA1.map(v => ({...v, digest: 'sha1', ref: 'RFC 6070'})),
  ...RFC7914_SHA256.map(v => ({...v, digest: 'sha256', ref: 'RFC 7914'})),
];

const PBKDF2_ENTRIES = [
  ['pbkdf2 (Node entry, as Jest loads it)', () => jest.requireActual('pbkdf2')],
  ['pbkdf2 JS build (as Metro ships it)', loadMetroPbkdf2],
];

const pbkdf2Async = (impl, password, salt, c, dkLen, digest) =>
  new Promise((resolve, reject) => {
    impl.pbkdf2(password, salt, c, dkLen, digest, (err, key) =>
      err ? reject(err) : resolve(key),
    );
  });

describe.each(PBKDF2_ENTRIES)('%s known answers', (_name, load) => {
  const impl = load();

  it.each(PBKDF2_CASES)(
    'pbkdf2Sync $ref $digest c=$c dkLen=$dkLen',
    ({P, S, c, dkLen, digest, DK}) => {
      const key = impl.pbkdf2Sync(Buffer.from(P, 'binary'), Buffer.from(S, 'binary'), c, dkLen, digest);
      expect(key.toString('hex')).toBe(hex(DK));
    },
  );

  it.each(PBKDF2_CASES)(
    'pbkdf2 (async) $ref $digest c=$c dkLen=$dkLen',
    async ({P, S, c, dkLen, digest, DK}) => {
      const key = await pbkdf2Async(impl, Buffer.from(P, 'binary'), Buffer.from(S, 'binary'), c, dkLen, digest);
      expect(key.toString('hex')).toBe(hex(DK));
    },
  );

  it('accepts string password and salt like Buffers (RFC 6070, c=1)', () => {
    const {P, S, c, dkLen, DK} = RFC6070_SHA1[0];
    expect(impl.pbkdf2Sync(P, S, c, dkLen, 'sha1').toString('hex')).toBe(hex(DK));
  });
});

// pbkdf2/lib/sync is the JS fallback of the Node entry. It is not on an app
// path, but pbkdf2 3.1.7 changes it (long passwords are hashed once, per
// RFC 2104). Trezor mnemonics are longer than the SHA-512 block, so they reach
// that branch. The BIP39 seed is PBKDF2-HMAC-SHA512(mnemonic,
// "mnemonic" + passphrase, 2048, 64).
describe('pbkdf2/lib/sync (JS fallback) known answers', () => {
  const pbkdf2Sync = jest.requireActual('pbkdf2/lib/sync');

  it.each(PBKDF2_CASES)(
    'pbkdf2Sync $ref $digest c=$c dkLen=$dkLen',
    ({P, S, c, dkLen, digest, DK}) => {
      const key = pbkdf2Sync(Buffer.from(P, 'binary'), Buffer.from(S, 'binary'), c, dkLen, digest);
      expect(key.toString('hex')).toBe(hex(DK));
    },
  );

  it.each(trezor.vectors.map((v, i) => ({...v, i})))(
    'BIP39 seed (sha512, 2048) vector $i',
    ({mnemonic, seed}) => {
      const key = pbkdf2Sync(
        Buffer.from(mnemonic.normalize('NFKD'), 'utf8'),
        Buffer.from('mnemonic' + trezor.passphrase, 'utf8'),
        2048,
        64,
        'sha512',
      );
      expect(key.toString('hex')).toBe(seed);
    },
  );
});

// The app imports `bip39` (VerusCoin fork). Under Jest it loads the Node
// pbkdf2 entry. The second run gives it the JS build that Metro ships.
const BIP39_ENTRIES = [
  ['bip39 with pbkdf2 Node entry', () => jest.requireActual('bip39')],
  ['bip39 with pbkdf2 JS build (as Metro ships it)', () => {
    let bip39;
    let swapped = false;
    jest.isolateModules(() => {
      jest.doMock('pbkdf2', () => {
        swapped = true;
        return mockMetroPbkdf2();
      });
      bip39 = require('bip39');
    });
    jest.dontMock('pbkdf2');
    jest.dontMock(require.resolve('pbkdf2/lib/sync'));
    if (!swapped) throw new Error('bip39 did not load the pbkdf2 JS build');
    return bip39;
  }],
];

describe.each(BIP39_ENTRIES)('%s: Trezor BIP39 vectors', (_name, load) => {
  const bip39 = load();
  const cases = trezor.vectors.map((v, i) => ({...v, i}));

  it('uses all 24 published english vectors', () => {
    expect(cases).toHaveLength(24);
  });

  it.each(cases)('mnemonicToSeedSync vector $i', ({mnemonic, seed}) => {
    expect(bip39.mnemonicToSeedSync(mnemonic, trezor.passphrase).toString('hex')).toBe(seed);
  });

  it.each(cases)('mnemonicToSeed (async) vector $i', async ({mnemonic, seed}) => {
    const out = await bip39.mnemonicToSeed(mnemonic, trezor.passphrase);
    expect(out.toString('hex')).toBe(seed);
  });

  it.each(cases)('entropy <-> mnemonic vector $i', ({entropy, mnemonic}) => {
    expect(bip39.validateMnemonic(mnemonic)).toBe(true);
    expect(bip39.entropyToMnemonic(entropy)).toBe(mnemonic);
    expect(bip39.mnemonicToEntropy(mnemonic)).toBe(entropy);
  });
});
