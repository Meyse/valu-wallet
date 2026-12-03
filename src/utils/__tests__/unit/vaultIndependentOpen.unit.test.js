// Independent check of the vault v2 format against wallet storage that main
// wrote.
//
// fixtures/legacyWalletStorageFromMain.json holds the storage rows that the
// code on main (a0ea10a4) wrote: storeUser, storePersonalDataForUser,
// storeServiceStoredDataForUser and encryptkey (key = SHA-256(password),
// AES-256-GCM), plus one record from aes256.legacy_encrypt (AES-256-CTR, the
// format of app versions before GCM). The test runs the app's real unlock
// path (validateLogin), which migrates the account, and then opens the
// stored rows with the code in this file only. It does not import
// src/utils/crypto/kdf*.js, envelope.js, aes256.js or seedCrypt.js for the
// check: Argon2id comes from @noble/hashes, run in a plain Node child process
// (inside the Jest VM it takes minutes) and pinned by the RFC 9106 vector,
// and, where Node has it (24.7+), from Node's crypto.argon2Sync (OpenSSL);
// both must agree. On Node 22 the Jest KDF backend also uses @noble/hashes,
// so there the RFC vector is what pins the library. The format (AAD strings,
// byte layout) is written out here from the format notes in envelope.js, not
// imported.
jest.setTimeout(300000);

jest.mock('react-native-randombytes', () => ({
  randomBytes: (length, cb) => cb(null, require('crypto').randomBytes(length)),
}));

// The app's KDF backend is the native module; Jest maps it to Node. On Node
// 22 (no crypto.argon2) that is pure-JS Argon2id inside the Jest VM, which
// takes minutes per unlock, so there it runs in a plain Node child process.
jest.mock('react-native-quick-crypto', () => {
  const base = jest.requireActual('../../../../__mocks__/react-native-quick-crypto');
  if (typeof require('crypto').argon2 === 'function') return base;
  return {
    ...base,
    argon2: (algorithm, p, callback) => {
      try {
        if (algorithm !== 'argon2id' || p.tagLength !== 32 || p.secret || p.associatedData) {
          throw new Error('Unexpected Argon2 call');
        }
        callback(null, mockNobleArgon2idInChild(
          Buffer.from(p.message), Buffer.from(p.nonce), { m: p.memory, t: p.passes, p: p.parallelism }));
      } catch (error) {
        callback(error);
      }
    },
  };
});

let mockSessionCredential = null;
jest.mock('../../keychain/keychain', () => ({
  ...jest.requireActual('../../keychain/keychain'),
  getSessionCredential: jest.fn(async () => mockSessionCredential),
  setSessionCredential: jest.fn(async value => { mockSessionCredential = value; }),
  removeSessionCredential: jest.fn(async () => { mockSessionCredential = null; }),
}));

import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  PERSONAL_DATA_STORAGE_INTERNAL_KEY,
  SERVICE_STORAGE_INTERNAL_KEY,
  USER_DATA_STORAGE_INTERNAL_KEY,
} from '../../../../env/index';
import { SecureStorage } from '../../keychain/secureStore';
import { validateLogin } from '../../../actions/actions/UserData';
import { recoverPasswordMigration, resetUserPwd } from '../../asyncStore/authDataStorage';
import * as authBox from '../../auth/authBox';
import store from '../../../store';
import { authenticateUser, signIntoAuthenticatedAccount } from '../../../actions/actionCreators';
import { clearSessionVaultKey } from '../../vault/vaultSession';

const nodeCrypto = require('crypto');
const path = require('path');
const { execFileSync } = require('child_process');
const FIXTURE = require('../fixtures/legacyWalletStorageFromMain.json');

const { A, B } = FIXTURE.accounts;
const ROW_KEYS = [
  USER_DATA_STORAGE_INTERNAL_KEY,
  PERSONAL_DATA_STORAGE_INTERNAL_KEY,
  SERVICE_STORAGE_INTERNAL_KEY,
];

// ---------------------------------------------------------------------------
// Independent readers

const sha256 = text => nodeCrypto.createHash('sha256').update(Buffer.from(text, 'utf8')).digest();

// main: base64(iv16 || ct || tag16), key SHA-256(password), AES-256-GCM.
const openLegacyGcm = (password, value) => {
  const raw = Buffer.from(value, 'base64');
  const d = nodeCrypto.createDecipheriv('aes-256-gcm', sha256(password), raw.subarray(0, 16));
  d.setAuthTag(raw.subarray(raw.length - 16));
  return Buffer.concat([d.update(raw.subarray(16, raw.length - 16)), d.final()]).toString('utf8');
};

// Pre-GCM: base64(iv16 || ct), key SHA-256(password), AES-256-CTR.
const openLegacyCtr = (password, value) => {
  const raw = Buffer.from(value, 'base64');
  const d = nodeCrypto.createDecipheriv('aes-256-ctr', sha256(password), raw.subarray(0, 16));
  return Buffer.concat([d.update(raw.subarray(16)), d.final()]).toString('utf8');
};

// RFC 9106 section 5.3 (https://www.rfc-editor.org/rfc/rfc9106.txt).
const RFC9106_ARGON2ID_TAG = '0d640df58d78766c08c037a34a8b53c9d01ef0452d75b65eb52520e96b01e659';
const NOBLE_CHILD = `
const { argon2id } = require('@noble/hashes/argon2');
const h = x => Buffer.from(x, 'hex');
const rfc = argon2id(Buffer.alloc(32, 1), Buffer.alloc(16, 2),
  { t: 3, m: 32, p: 4, dkLen: 32, key: Buffer.alloc(8, 3), personalization: Buffer.alloc(12, 4) });
const [pw, salt, m, t, p] = process.argv.slice(1);
const out = argon2id(h(pw), h(salt), { t: +t, m: +m, p: +p, dkLen: 32 });
process.stdout.write(Buffer.from(rfc).toString('hex') + ' ' + Buffer.from(out).toString('hex'));
`;
const REPO_ROOT = path.resolve(__dirname, '../../../..');

const mockNobleArgon2idInChild = (message, salt, kdf) => {
  const [rfc, out] = execFileSync(
    process.execPath,
    ['-e', NOBLE_CHILD, message.toString('hex'), salt.toString('hex'), String(kdf.m), String(kdf.t), String(kdf.p)],
    { cwd: REPO_ROOT, encoding: 'utf8', timeout: 300000 },
  ).split(' ');
  expect(rfc).toBe(RFC9106_ARGON2ID_TAG);
  return Buffer.from(out, 'hex');
};

const independentArgon2id = (password, kdf) => {
  const message = Buffer.from(password, 'utf8');
  const salt = Buffer.from(kdf.salt, 'base64');
  const noble = mockNobleArgon2idInChild(message, salt, kdf);
  expect(noble).toHaveLength(32);
  if (typeof nodeCrypto.argon2Sync === 'function') {
    const openssl = nodeCrypto.argon2Sync('argon2id', {
      message, nonce: salt, parallelism: kdf.p, tagLength: 32, memory: kdf.m, passes: kdf.t,
    });
    expect(Buffer.from(openssl).equals(noble)).toBe(true);
  }
  return noble;
};

// vault = { v: 2, kdf: { id, ver, m, t, p, salt }, wrap: { id, nonce, ct } }
// wrap AAD = "valu-vault-v2|<accountHash>|argon2id|19|<m>|<t>|<p>|<salt>"
const openVaultKey = (password, accountHash, vault) => {
  const { kdf, wrap } = vault;
  const kek = independentArgon2id(password, kdf);
  const aad = ['valu-vault-v2', accountHash, kdf.id, kdf.ver, kdf.m, kdf.t, kdf.p, kdf.salt].join('|');
  const ct = Buffer.from(wrap.ct, 'base64');
  const nonce = Buffer.from(wrap.nonce, 'base64');
  expect(nonce).toHaveLength(12);
  expect(ct).toHaveLength(32 + 16);
  const d = nodeCrypto.createDecipheriv('aes-256-gcm', kek, nonce);
  d.setAAD(Buffer.from(aad, 'utf8'));
  d.setAuthTag(ct.subarray(ct.length - 16));
  return Buffer.concat([d.update(ct.subarray(0, ct.length - 16)), d.final()]);
};

// record = "v2." + base64(nonce12 || ct || tag16)
// AAD = JSON ["valu-vault-record", 2, accountHash, area, field]
const openRecord = (dek, value, accountHash, area, field) => {
  expect(value.startsWith('v2.')).toBe(true);
  const raw = Buffer.from(value.slice(3), 'base64');
  const d = nodeCrypto.createDecipheriv('aes-256-gcm', dek, raw.subarray(0, 12));
  d.setAAD(Buffer.from(JSON.stringify(['valu-vault-record', 2, accountHash, area, field]), 'utf8'));
  d.setAuthTag(raw.subarray(raw.length - 16));
  return Buffer.concat([d.update(raw.subarray(12, raw.length - 16)), d.final()]).toString('utf8');
};

// ---------------------------------------------------------------------------

const parse = value => (value == null ? null : JSON.parse(value));

const readRows = async () => {
  const rows = {};
  for (const key of ROW_KEYS) rows[key] = await SecureStorage.getItem(key);
  return rows;
};

const userOf = (rows, account) =>
  parse(rows[USER_DATA_STORAGE_INTERNAL_KEY]).users.find(u => u.accountHash === account.accountHash);

const loadFixture = async () => {
  await AsyncStorage.clear();
  for (const key of ROW_KEYS) await SecureStorage.setItem(key, FIXTURE.rows[key]);
};

// Account B as main wrote it, opened with the legacy readers.
const expectAccountBUnchanged = rows => {
  const user = userOf(rows, B);
  expect(user.vault).toBeUndefined();
  expect(openLegacyGcm(B.password, user.encryptedKeys.electrum)).toBe(B.electrum);
  expect(openLegacyGcm(B.password, parse(rows[PERSONAL_DATA_STORAGE_INTERNAL_KEY])[B.accountHash].contact))
    .toBe(B.personal);
  expect(JSON.stringify(user)).toBe(JSON.stringify(userOf(FIXTURE.rows, B)));
};

// Account A after migration, opened only with the readers in this file.
// `changed`: user fields the caller expects to differ from the fixture.
const expectAccountAOpensIndependently = (rows, password, changed = {}) => {
  const user = userOf(rows, A);
  expect(user.vault.v).toBe(2);
  expect(user.vault.kdf).toEqual({
    id: 'argon2id', ver: 19, m: 65536, t: 3, p: 1, salt: expect.any(String),
  });
  expect(Buffer.from(user.vault.kdf.salt, 'base64')).toHaveLength(16);
  expect(user.vault.wrap.id).toBe('aes-256-gcm');

  // Every other field is as main wrote it: keyDerivationVersion picks how
  // addresses come from the seed, so a change there loses the wallet too.
  const fixtureUser = userOf(FIXTURE.rows, A);
  const { encryptedKeys, vault, ...rest } = user;
  const { encryptedKeys: fixtureKeys, ...fixtureRest } = fixtureUser;
  expect(rest).toEqual({ ...fixtureRest, ...changed });
  expect(user.keyDerivationVersion).toBe(0);
  expect(Object.keys(encryptedKeys).sort()).toEqual(Object.keys(fixtureKeys).sort());

  const dek = openVaultKey(password, A.accountHash, user.vault);
  expect(dek).toHaveLength(32);
  expect(openRecord(dek, user.encryptedKeys.electrum, A.accountHash, 'seed', 'electrum')).toBe(A.electrum);
  expect(openRecord(dek, user.encryptedKeys[A.ctrChannel], A.accountHash, 'seed', A.ctrChannel)).toBe(A.ctrSeed);
  const personal = parse(rows[PERSONAL_DATA_STORAGE_INTERNAL_KEY])[A.accountHash];
  expect(openRecord(dek, personal.contact, A.accountHash, 'personal', 'contact')).toBe(A.personal);
  const service = parse(rows[SERVICE_STORAGE_INTERNAL_KEY])[A.accountHash];
  expect(openRecord(dek, service.wyre_service, A.accountHash, 'service', 'wyre_service')).toBe(A.service);

  // No record of A is left in a format the old password key can read.
  const values = [
    ...Object.values(user.encryptedKeys).filter(v => v != null),
    ...Object.values(personal),
    ...Object.values(service),
  ];
  expect(values.length).toBe(4);
  values.forEach(v => expect(v.startsWith('v2.')).toBe(true));
  return dek;
};

beforeEach(async () => {
  jest.restoreAllMocks();
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  clearSessionVaultKey();
  mockSessionCredential = null;
  await loadFixture();
});

it('reads the fixture with the legacy readers (it is the format main writes)', async () => {
  const rows = await readRows();
  const user = userOf(rows, A);
  expect(user.vault).toBeUndefined();
  expect(openLegacyGcm(A.password, user.encryptedKeys.electrum)).toBe(A.electrum);
  expect(openLegacyCtr(A.password, user.encryptedKeys[A.ctrChannel])).toBe(A.ctrSeed);
  expect(() => openLegacyGcm(A.password, user.encryptedKeys[A.ctrChannel])).toThrow();
  expect(openLegacyGcm(A.password, parse(rows[PERSONAL_DATA_STORAGE_INTERNAL_KEY])[A.accountHash].contact))
    .toBe(A.personal);
  expect(openLegacyGcm(A.password, parse(rows[SERVICE_STORAGE_INTERNAL_KEY])[A.accountHash].wyre_service))
    .toBe(A.service);
  expectAccountBUnchanged(rows);
  // The password covers spaces, non-ASCII letters and an emoji.
  expect(A.password).toMatch(/ /);
  expect(A.password).toMatch(/[^\x00-\x7f]/);
  expect(A.password).toMatch(/\p{Extended_Pictographic}/u);
});

it('migrates on unlock to a vault that an independent Argon2id + AES-GCM reader opens with the same values', async () => {
  const account = userOf(await readRows(), A);
  const result = await validateLogin(account, A.password, true, false);
  expect(result.activeAccount.vaultVersion).toBe(2);

  const rows = await readRows();
  const dek = expectAccountAOpensIndependently(rows, A.password);
  expect(Buffer.from(result.vaultKey).equals(dek)).toBe(true);
  expectAccountBUnchanged(rows);

  // A restart (startup recovery) and a second unlock change nothing.
  await recoverPasswordMigration();
  await validateLogin(userOf(rows, A), A.password, true, false);
  expect(await readRows()).toEqual(rows);
});

it('keeps the same values after a password change (independent reader, new password)', async () => {
  const account = userOf(await readRows(), A);
  const { vaultKey } = await validateLogin(account, A.password, true, false);
  const migrated = await readRows();

  const NEW_PW = 'new pässwörd 🔑 two';
  const sessionKey = await authBox.initSession(A.password);
  store.dispatch(authenticateUser({ ...userOf(migrated, A), vaultVersion: 2 }, sessionKey));
  store.dispatch(signIntoAuthenticatedAccount());
  await expect(resetUserPwd(A.accountHash, NEW_PW, A.password)).resolves.not.toBe(false);

  const rows = await readRows();
  // A password change turns biometric unlock off, as it does on main.
  const dek = expectAccountAOpensIndependently(rows, NEW_PW, { biometry: false });
  expect(dek.equals(Buffer.from(vaultKey))).toBe(true);
  expect(() => openVaultKey(A.password, A.accountHash, userOf(rows, A).vault))
    .toThrow('Unsupported state or unable to authenticate data');
  expectAccountBUnchanged(rows);
});
