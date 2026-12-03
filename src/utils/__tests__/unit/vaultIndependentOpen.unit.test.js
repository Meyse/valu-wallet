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
// check: Argon2id comes from @noble/hashes and, where Node has it, from
// Node's own crypto.argon2Sync (OpenSSL); both must agree. The format
// (AAD strings, byte layout) is written out here from the format notes in
// envelope.js, not imported.
// Pure-JS Argon2id at 64 MiB takes tens of seconds per run.
jest.setTimeout(300000);

jest.mock('react-native-randombytes', () => ({
  randomBytes: (length, cb) => cb(null, require('crypto').randomBytes(length)),
}));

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
const { argon2id: nobleArgon2id } = require('@noble/hashes/argon2');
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

const independentArgon2id = (password, kdf) => {
  const message = Buffer.from(password, 'utf8');
  const salt = Buffer.from(kdf.salt, 'base64');
  const noble = Buffer.from(nobleArgon2id(message, salt, { t: kdf.t, m: kdf.m, p: kdf.p, dkLen: 32 }));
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
  const d = nodeCrypto.createDecipheriv('aes-256-gcm', kek, Buffer.from(wrap.nonce, 'base64'));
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
const expectAccountAOpensIndependently = (rows, password) => {
  const user = userOf(rows, A);
  expect(user.vault.v).toBe(2);
  expect(user.vault.kdf).toEqual({
    id: 'argon2id', ver: 19, m: 65536, t: 3, p: 1, salt: expect.any(String),
  });
  expect(Buffer.from(user.vault.kdf.salt, 'base64')).toHaveLength(16);
  expect(user.vault.wrap.id).toBe('aes-256-gcm');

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
  const dek = expectAccountAOpensIndependently(rows, NEW_PW);
  expect(dek.equals(Buffer.from(vaultKey))).toBe(true);
  expect(() => openVaultKey(A.password, A.accountHash, userOf(rows, A).vault)).toThrow();
  expectAccountBUnchanged(rows);
});
