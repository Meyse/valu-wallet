import { Buffer } from 'buffer';
import {
  gcmDecrypt,
  gcmEncrypt,
  openBackupFile,
  parseBackupFile,
  sealBackupFile,
} from '../../crypto/envelope';
import { setKdfBackend } from '../../crypto/kdf';
import { KDF_KNOWN_ANSWERS } from '../../crypto/kdfKnownAnswers';
import { CRYPTO_ERROR } from '../../crypto/cryptoErrors';

// Real randomness: the global Jest setup returns zero bytes.
jest.mock('react-native-randombytes', () => ({
  randomBytes: (length, cb) => cb(null, require('crypto').randomBytes(length)),
}));

const nodeBackend = require('../../../tests/helpers/nodeKdfBackend');
const golden = require('../../../tests/helpers/backupGolden.json');

const flipBase64Byte = (b64, index) => {
  const buf = Buffer.from(b64, 'base64');
  buf[index < 0 ? buf.length + index : index] ^= 0x01;
  return buf.toString('base64');
};

const base64Url = buf => buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const editHeader = (header, change) => {
  const json = JSON.parse(Buffer.from(header.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8'));
  return base64Url(Buffer.from(JSON.stringify(change(json)), 'utf8'));
};

let kdfCalls = 0;
const countingBackend = {
  argon2id: args => { kdfCalls += 1; return nodeBackend.argon2id(args); },
  pbkdf2Sha256: args => { kdfCalls += 1; return nodeBackend.pbkdf2Sha256(args); },
};

beforeAll(() => setKdfBackend(countingBackend));
afterAll(() => setKdfBackend(null));
beforeEach(() => { kdfCalls = 0; });

describe('AES-256-GCM', () => {
  const v = KDF_KNOWN_ANSWERS.aes256gcm[0];
  const h = x => Buffer.from(x, 'hex');

  it('matches the NIST CAVP vector', () => {
    const out = gcmEncrypt(h(v.key), h(v.iv), h(v.pt), h(v.aad));
    expect(out.toString('hex')).toBe(v.ct + v.tag);
    expect(gcmDecrypt(h(v.key), h(v.iv), out, h(v.aad)).toString('hex')).toBe(v.pt);
  });

  it('returns null for a changed tag, ciphertext or associated data', () => {
    const good = h(v.ct + v.tag);
    const badTag = Buffer.from(good); badTag[badTag.length - 1] ^= 1;
    const badCt = Buffer.from(good); badCt[0] ^= 1;
    const badAad = h(v.aad); badAad[0] ^= 1;
    expect(gcmDecrypt(h(v.key), h(v.iv), badTag, h(v.aad))).toBeNull();
    expect(gcmDecrypt(h(v.key), h(v.iv), badCt, h(v.aad))).toBeNull();
    expect(gcmDecrypt(h(v.key), h(v.iv), good, badAad)).toBeNull();
  });
});

describe('backup golden files', () => {
  // The golden file uses the real parameters, so these tests need the exact
  // backend (a plain Node child process on Node 22).
  beforeAll(() => setKdfBackend({ ...countingBackend, argon2id: args => nodeBackend.argon2idExact(args) }));
  afterAll(() => setKdfBackend(countingBackend));

  // Built by scripts/make-backup-golden.js with Node crypto only.
  it('opens an Argon2id (m=64 MiB, t=3, p=1) backup file written to the documented format', async () => {
    const { header, plaintext } = await openBackupFile(golden.backupArgon2id, golden.password);
    expect(plaintext).toBe(golden.backupPlaintext);
    expect(header.kdf).toEqual({ id: 'argon2id', ver: 19, m: 65536, t: 3, p: 1, salt: Buffer.alloc(16, 0x11).toString('base64') });
    expect(header.backupId).toBe('ffeeddccbbaa99887766554433221100');
  }, 30000);

  it('opens a PBKDF2 backup file written to the documented format', async () => {
    const { header, plaintext } = await openBackupFile(golden.backup, golden.password);
    expect(plaintext).toBe(golden.backupPlaintext);
    expect(header.backupId).toBe('00112233445566778899aabbccddeeff');
  }, 30000);

  it('rejects the wrong password', async () => {
    await expect(openBackupFile(golden.backupArgon2id, 'golden test passworD'))
      .rejects.toMatchObject({ code: CRYPTO_ERROR.WRONG_PASSWORD });
  }, 30000);

  // The header is the associated data and the KDF input: one changed byte anywhere fails the tag.
  it.each([
    ['ciphertext byte', f => ({ ...f, ct: flipBase64Byte(f.ct, 0) })],
    ['tag byte', f => ({ ...f, ct: flipBase64Byte(f.ct, -1) })],
    ['salt byte', f => ({ ...f, header: editHeader(f.header, h => ({ ...h, kdf: { ...h.kdf, salt: flipBase64Byte(h.kdf.salt, 0) } })) })],
    ['nonce byte', f => ({ ...f, header: editHeader(f.header, h => ({ ...h, cipher: { ...h.cipher, nonce: flipBase64Byte(h.cipher.nonce, 0) } })) })],
    ['passes value', f => ({ ...f, header: editHeader(f.header, h => ({ ...h, kdf: { ...h.kdf, t: 2 } })) })],
  ])('fails when one %s changes', async (_label, tamper) => {
    await expect(openBackupFile(tamper(golden.backupArgon2id), golden.password))
      .rejects.toMatchObject({ code: CRYPTO_ERROR.WRONG_PASSWORD });
  }, 30000);
});

describe('cloud backup file', () => {
  const sealed = () => sealBackupFile({
    password: 'backup pass', plaintext: '{"seed":"s","channel":"electrum"}',
    backupId: 'ffeeddccbbaa99887766554433221100', createdAt: '2026-11-26T12:00:00Z',
  });

  it('round-trips and keeps no secret in the header', async () => {
    const file = await sealed();
    const { header } = parseBackupFile(file);
    expect(Object.keys(header).sort()).toEqual(['backupId', 'cipher', 'createdAt', 'kdf', 'v']);
    expect((await openBackupFile(file, 'backup pass')).plaintext).toBe('{"seed":"s","channel":"electrum"}');
    await expect(openBackupFile(file, 'backup pasS')).rejects.toMatchObject({ code: CRYPTO_ERROR.WRONG_PASSWORD });
  }, 30000);

  it('refuses to write a file that the reader would reject', async () => {
    await expect(sealBackupFile({
      password: 'backup pass', plaintext: 'x'.repeat(64 * 1024),
      backupId: 'ffeeddccbbaa99887766554433221100', createdAt: '2026-11-26T12:00:00Z',
    })).rejects.toMatchObject({ code: CRYPTO_ERROR.FORMAT });
    expect(kdfCalls).toBe(0);
  });

  it('fails the tag check when one header byte changes', async () => {
    const file = await sealed();
    const headerJson = Buffer.from(file.header.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8');
    const edited = headerJson.replace('2026-11-26', '2026-11-27');
    const header = Buffer.from(edited).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    await expect(openBackupFile({ ...file, header }, 'backup pass'))
      .rejects.toMatchObject({ code: CRYPTO_ERROR.WRONG_PASSWORD });
  }, 30000);

  it('rejects damaged files and out-of-bound parameters before the KDF runs', async () => {
    const file = await sealed();
    kdfCalls = 0;
    const headerOf = obj => Buffer.from(JSON.stringify(obj)).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    const { header } = parseBackupFile(file);
    const cases = [
      [{ ...file, format: 'other' }, CRYPTO_ERROR.FORMAT],
      [{ ...file, header: 'not*base64url' }, CRYPTO_ERROR.FORMAT],
      [{ ...file, header: headerOf({ ...header, v: 2 }) }, CRYPTO_ERROR.UNSUPPORTED],
      [{ ...file, header: headerOf({ ...header, kdf: { ...header.kdf, m: 1 << 30 } }) }, CRYPTO_ERROR.PARAMS],
      [{ ...file, header: headerOf({ ...header, kdf: { id: 'pbkdf2-sha256', iter: 10, salt: header.kdf.salt } }) }, CRYPTO_ERROR.PARAMS],
      [{ ...file, ct: 'AAAA' }, CRYPTO_ERROR.FORMAT],
      [{ ...file, ct: 'A'.repeat(100000) }, CRYPTO_ERROR.FORMAT],
      [{ ...file, header: 'A'.repeat(6000) }, CRYPTO_ERROR.FORMAT],
    ];
    for (const [bad, code] of cases) {
      await expect(openBackupFile(bad, 'backup pass')).rejects.toMatchObject({ code });
    }
    expect(kdfCalls).toBe(0);
  }, 30000);
});
