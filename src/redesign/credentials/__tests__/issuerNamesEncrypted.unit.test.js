// The issuer names kept for display have the protection of the stored credentials: a second
// encrypted type in the account's entry of the attestation file. Real store, dispatcher, file layer
// and cipher; the file system, the Keychain and AsyncStorage are in-memory mocks at their boundary.
jest.setTimeout(60000);

import AsyncStorage from '@react-native-async-storage/async-storage';
import {P1, P2, hashOf, seedAccounts, signInAs, store} from '../../../tests/helpers/accountFixtures';
import {loadAttestationData, withAttestationLock} from '../../../utils/nativeStore/attestationDataStorage';
import {
  modifyAttestationDataForUser,
  rewriteAttestationTypeForUser,
} from '../../../actions/actions/attestations/dispatchers/attestations';
import {requestAttestationData} from '../../../utils/auth/authBox';
import {setAttestationData} from '../../../actions/actions/attestations/creators/attestations';
import * as seedCrypt from '../../../utils/seedCrypt';
import {ATTESTATIONS_PROVISIONED, REDESIGN_ISSUER_NAMES} from '../../../utils/constants/attestations';
import {ATTESTATION_DATA_STORAGE_INTERNAL_KEY} from '../../../../env/index';
import * as names from '../identityNames';
import {changeStoredNames, readStoredNames} from '../identityNameStore';

const SYS = 'iJhCezBExJHvtyH3fGhNnt2NhU4Ztkf2yq';
const ID = 'iQa13cLx5a4bB9nnd8EZPigrqLTsn75VrF';
const KEY = `${SYS}:${ID}`;
const NAME = 'issuer.VRSCTEST@';
const MAIN = 'Main wallet';
const DAILY = 'Daily';
const CREDENTIALS = {root1: {name: 'Passport', signer: 'fixture issuer', data: 'fixture data'}};
const settle = () => new Promise(r => setTimeout(r, 0));
const live = async () => ({name: NAME, revoked: false});

const RNFS = require('react-native-fs');
const liveFile = () => `${RNFS.DocumentDirectoryPath}/${ATTESTATION_DATA_STORAGE_INTERNAL_KEY}.txt`;
const entryOf = async name => (await loadAttestationData())[hashOf(name)] || {};
// The credentials as a credential screen reads them: from the file into the store, then decrypted.
const credentialsReadable = async name => {
  store.dispatch(setAttestationData(await entryOf(name)));
  return requestAttestationData(ATTESTATIONS_PROVISIONED);
};

async function twoAccountsWithCredentials() {
  await seedAccounts([
    {name: MAIN, password: P1},
    {name: DAILY, password: P2},
  ]);
  await signInAs(MAIN, P1);
  await modifyAttestationDataForUser(CREDENTIALS, ATTESTATIONS_PROVISIONED, hashOf(MAIN));
  names.__resetIdentityNamesForTests();
}

afterEach(() => jest.restoreAllMocks());

describe('stored issuer names: encrypted next to the credentials', () => {
  it('keeps the name only encrypted in the account entry; no AsyncStorage key or value holds it', async () => {
    await twoAccountsWithCredentials();
    const credentialsBefore = (await entryOf(MAIN))[ATTESTATIONS_PROVISIONED];
    await names.loadStoredIdentityNames(hashOf(MAIN));
    await names.lookupIdentityName(SYS, ID, live, {persist: true});
    await settle();

    const sealed = (await entryOf(MAIN))[REDESIGN_ISSUER_NAMES];
    expect(typeof sealed).toBe('string');
    expect(JSON.parse(seedCrypt.decryptkey(P1, sealed))).toEqual({[KEY]: {name: NAME, at: expect.any(Number)}});
    // The credentials are the same text as before, and still read.
    expect((await entryOf(MAIN))[ATTESTATIONS_PROVISIONED]).toBe(credentialsBefore);
    expect(await credentialsReadable(MAIN)).toEqual(CREDENTIALS);
    // Nothing in clear: not in the file, not in AsyncStorage.
    const file = await RNFS.readFile(liveFile(), 'utf8');
    expect(file).toContain(REDESIGN_ISSUER_NAMES);
    for (const secret of [NAME, ID, SYS]) expect(file).not.toContain(secret);
    const keys = await AsyncStorage.getAllKeys();
    const pairs = await AsyncStorage.multiGet(keys);
    for (const [key, value] of pairs) {
      for (const secret of [NAME, ID, SYS]) {
        expect(key).not.toContain(secret);
        expect(String(value)).not.toContain(secret);
      }
    }
  });

  it('shows the name in the first frame after a restart, and not to another account', async () => {
    await twoAccountsWithCredentials();
    await names.loadStoredIdentityNames(hashOf(MAIN));
    await names.lookupIdentityName(SYS, ID, live, {persist: true});
    await settle();
    // Restart: memory is empty, the account unlocks again.
    names.__resetIdentityNamesForTests();
    await signInAs(MAIN, P1);
    await names.loadStoredIdentityNames(hashOf(MAIN));
    expect(names.knownIdentityName(SYS, ID)).toBe(NAME);
    // Another account (another password) opens nothing of it.
    await signInAs(DAILY, P2);
    await names.loadStoredIdentityNames(hashOf(DAILY));
    expect(names.knownIdentityName(SYS, ID)).toBeNull();
    expect(await readStoredNames(hashOf(MAIN))).toEqual({});
  });

  it('a lookup that ends after an account switch writes into neither account', async () => {
    await twoAccountsWithCredentials();
    await names.loadStoredIdentityNames(hashOf(MAIN));
    let answer;
    const slow = names.lookupIdentityName(SYS, ID, () => new Promise(r => (answer = r)), {persist: true});
    await settle();
    await signInAs(DAILY, P2);
    await names.loadStoredIdentityNames(hashOf(DAILY));
    answer({name: NAME, revoked: false});
    await slow;
    await settle();
    expect((await entryOf(MAIN))[REDESIGN_ISSUER_NAMES]).toBeUndefined();
    expect((await entryOf(DAILY))[REDESIGN_ISSUER_NAMES]).toBeUndefined();
    // And the store write itself refuses an account that is not the open one.
    await changeStoredNames(hashOf(MAIN), {[KEY]: {name: NAME, at: 1}});
    expect((await entryOf(MAIN))[REDESIGN_ISSUER_NAMES]).toBeUndefined();
  });

  it('keeps only the public pair: anything else in a record is dropped on read', async () => {
    await twoAccountsWithCredentials();
    await rewriteAttestationTypeForUser(REDESIGN_ISSUER_NAMES, hashOf(MAIN), () => ({
      [KEY]: {name: 'a@', at: 1, extra: 'x'},
      notAKey: {name: 'b@', at: 1},
      [`${SYS}:${SYS}`]: {name: SYS, at: 1},
    }));
    expect(await readStoredNames(hashOf(MAIN))).toEqual({[KEY]: {name: 'a@', at: 1}});
  });

  it('a name write still queued after a lock and unlock of the same account writes nothing', async () => {
    await twoAccountsWithCredentials();
    let release;
    const held = withAttestationLock(() => new Promise(r => (release = r)));
    const write = changeStoredNames(hashOf(MAIN), {[KEY]: {name: NAME, at: 1}});
    const epoch = store.getState().authentication.sessionEpoch;
    await signInAs(MAIN, P1);
    expect(store.getState().authentication.sessionEpoch).not.toBe(epoch);
    release();
    await held;
    await write;
    expect((await entryOf(MAIN))[REDESIGN_ISSUER_NAMES]).toBeUndefined();
    expect(await credentialsReadable(MAIN)).toEqual(CREDENTIALS);
  });

  it('removes the plain record of the earlier test build at the first load', async () => {
    await twoAccountsWithCredentials();
    const plain = `valu.redesign.issuerNames.${hashOf(MAIN)}`;
    await AsyncStorage.setItem(plain, JSON.stringify({[KEY]: {name: NAME, at: 1}}));
    await names.loadStoredIdentityNames(hashOf(MAIN));
    await settle();
    expect(await AsyncStorage.getItem(plain)).toBeNull();
    expect(names.knownIdentityName(SYS, ID)).toBeNull();
  });

  it('goes with the account entry (removal) and follows a password change', async () => {
    await twoAccountsWithCredentials();
    await names.loadStoredIdentityNames(hashOf(MAIN));
    await names.lookupIdentityName(SYS, ID, live, {persist: true});
    await settle();
    const {resetPasswordForAllAccounts} = require('../../../utils/asyncStore/authDataStorage');
    await resetPasswordForAllAccounts(hashOf(MAIN), P2, P1);
    const sealed = (await entryOf(MAIN))[REDESIGN_ISSUER_NAMES];
    expect(seedCrypt.decryptkey(P1, sealed)).toBe(false);
    expect(JSON.parse(seedCrypt.decryptkey(P2, sealed))[KEY].name).toBe(NAME);
    const {clearAccountLeftovers} = require('../../accounts/accountActions');
    await clearAccountLeftovers(hashOf(MAIN));
    expect((await loadAttestationData())[hashOf(MAIN)]).toBeUndefined();
  });
});

// Data-loss path: a name write rewrites the account entry that holds the credentials.
describe('a failed or interrupted name update leaves the credentials readable', () => {
  const nameWrite = () => changeStoredNames(hashOf(MAIN), {[KEY]: {name: NAME, at: 1}});

  it('the file write stops after the live file was removed (app stop / failed move)', async () => {
    await twoAccountsWithCredentials();
    RNFS.moveFile.mockImplementationOnce(async () => {
      throw Object.assign(new Error('I/O error'), {code: 'EIO'});
    });
    await nameWrite();
    expect(await credentialsReadable(MAIN)).toEqual(CREDENTIALS);
    // The next write of the credentials still keeps them (and the temporary copy is put in place).
    await modifyAttestationDataForUser({root2: {name: 'Pass'}}, ATTESTATIONS_PROVISIONED, hashOf(MAIN));
    expect(await credentialsReadable(MAIN)).toEqual({...CREDENTIALS, root2: {name: 'Pass'}});
  });

  it('the move stops while it copies (Android): an empty live file next to the complete temporary one', async () => {
    await twoAccountsWithCredentials();
    RNFS.moveFile.mockImplementationOnce(async (from, to) => {
      // The rename failed; the copy created the destination and stopped before any byte.
      await RNFS.writeFile(to, '', 'utf8');
      throw Object.assign(new Error('copy stopped'), {code: 'EIO'});
    });
    await nameWrite();
    expect(await credentialsReadable(MAIN)).toEqual(CREDENTIALS);
    // The next write puts the complete copy in place first: a stop while it writes its own
    // temporary file leaves a complete live file.
    RNFS.writeFile.mockImplementationOnce(async () => {
      throw Object.assign(new Error('disk full'), {code: 'ENOSPC'});
    });
    await changeStoredNames(hashOf(MAIN), {[`${SYS}:${SYS}`]: {name: 'other@', at: 2}});
    expect(JSON.parse(await RNFS.readFile(liveFile(), 'utf8'))[hashOf(MAIN)][ATTESTATIONS_PROVISIONED]).toEqual(expect.any(String));
    expect(await credentialsReadable(MAIN)).toEqual(CREDENTIALS);
    // The next write starts from the complete copy and keeps the credentials and the name.
    await changeStoredNames(hashOf(MAIN), {[`${SYS}:${SYS}`]: {name: 'other@', at: 2}});
    expect(await RNFS.readFile(liveFile(), 'utf8')).not.toBe('');
    expect(await credentialsReadable(MAIN)).toEqual(CREDENTIALS);
    expect(Object.keys(await readStoredNames(hashOf(MAIN))).sort()).toEqual([KEY, `${SYS}:${SYS}`].sort());
  });

  it('a cut-off live file next to the complete temporary one', async () => {
    await twoAccountsWithCredentials();
    RNFS.moveFile.mockImplementationOnce(async (from, to) => {
      await RNFS.writeFile(to, (await RNFS.readFile(from, 'utf8')).slice(0, 20), 'utf8');
      throw Object.assign(new Error('copy stopped'), {code: 'EIO'});
    });
    await nameWrite();
    expect(await credentialsReadable(MAIN)).toEqual(CREDENTIALS);
    await modifyAttestationDataForUser({root2: {name: 'Pass'}}, ATTESTATIONS_PROVISIONED, hashOf(MAIN));
    expect(await credentialsReadable(MAIN)).toEqual({...CREDENTIALS, root2: {name: 'Pass'}});
  });

  it('a damaged live file that is not the start of the temporary one is never replaced by it', async () => {
    await twoAccountsWithCredentials();
    // An older complete temporary file, and a live file with newer data that is cut off.
    const older = await RNFS.readFile(liveFile(), 'utf8');
    await modifyAttestationDataForUser({root2: {name: 'Pass'}}, ATTESTATIONS_PROVISIONED, hashOf(MAIN));
    const newer = await RNFS.readFile(liveFile(), 'utf8');
    await RNFS.writeFile(liveFile().replace(/\.txt$/, '.tmp'), older, 'utf8');
    await RNFS.writeFile(liveFile(), newer.slice(0, newer.length - 5), 'utf8');
    await nameWrite();
    // Nothing written: both files are as they were (the newer data can still be recovered by hand).
    expect(await RNFS.readFile(liveFile(), 'utf8')).toBe(newer.slice(0, newer.length - 5));
    expect(await RNFS.readFile(liveFile().replace(/\.txt$/, '.tmp'), 'utf8')).toBe(older);
    await expect(loadAttestationData()).rejects.toMatchObject({code: 'ATTESTATION_PARSE_ERROR'});
  });

  it('the temporary file write fails', async () => {
    await twoAccountsWithCredentials();
    const before = await entryOf(MAIN);
    RNFS.writeFile.mockImplementationOnce(async () => {
      throw Object.assign(new Error('disk full'), {code: 'ENOSPC'});
    });
    await nameWrite();
    expect(await entryOf(MAIN)).toEqual(before);
    expect(await credentialsReadable(MAIN)).toEqual(CREDENTIALS);
  });

  it('the encryption fails', async () => {
    await twoAccountsWithCredentials();
    const before = await entryOf(MAIN);
    jest.spyOn(seedCrypt, 'encryptkey').mockRejectedValueOnce(new Error('no random bytes'));
    await nameWrite();
    expect(await entryOf(MAIN)).toEqual(before);
    expect(await credentialsReadable(MAIN)).toEqual(CREDENTIALS);
  });

  it('a names record that does not open is replaced; the credentials are not touched', async () => {
    await twoAccountsWithCredentials();
    // The file as it was, with a names record that does not open added.
    const all = await loadAttestationData();
    all[hashOf(MAIN)] = {...all[hashOf(MAIN)], [REDESIGN_ISSUER_NAMES]: 'not a cipher text'};
    await RNFS.writeFile(liveFile(), JSON.stringify(all), 'utf8');
    const credentialsBefore = (await entryOf(MAIN))[ATTESTATIONS_PROVISIONED];
    await nameWrite();
    const after = await entryOf(MAIN);
    expect(after[ATTESTATIONS_PROVISIONED]).toBe(credentialsBefore);
    expect(JSON.parse(seedCrypt.decryptkey(P1, after[REDESIGN_ISSUER_NAMES]))).toEqual({[KEY]: {name: NAME, at: 1}});
    expect(await credentialsReadable(MAIN)).toEqual(CREDENTIALS);
  });

  it('two name writes over a names record that does not open both keep their name', async () => {
    await twoAccountsWithCredentials();
    const all = await loadAttestationData();
    all[hashOf(MAIN)] = {...all[hashOf(MAIN)], [REDESIGN_ISSUER_NAMES]: 'not a cipher text'};
    await RNFS.writeFile(liveFile(), JSON.stringify(all), 'utf8');
    await Promise.all([
      changeStoredNames(hashOf(MAIN), {[KEY]: {name: NAME, at: 1}}),
      changeStoredNames(hashOf(MAIN), {[`${SYS}:${SYS}`]: {name: 'other@', at: 2}}),
    ]);
    expect(Object.keys(await readStoredNames(hashOf(MAIN))).sort()).toEqual([KEY, `${SYS}:${SYS}`].sort());
    expect(await credentialsReadable(MAIN)).toEqual(CREDENTIALS);
  });

  it('the name rewrite never writes the credentials type', async () => {
    await twoAccountsWithCredentials();
    const before = await entryOf(MAIN);
    await expect(rewriteAttestationTypeForUser(ATTESTATIONS_PROVISIONED, hashOf(MAIN), () => ({}))).rejects.toThrow();
    expect(await entryOf(MAIN)).toEqual(before);
    expect(await credentialsReadable(MAIN)).toEqual(CREDENTIALS);
  });
});
