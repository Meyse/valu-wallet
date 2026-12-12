// The issuer names kept for display have the protection of the stored credentials: a second
// encrypted type in the account's entry of the attestation file. Real store, dispatcher, file layer
// and cipher; the file system, the Keychain and AsyncStorage are in-memory mocks at their boundary.
jest.setTimeout(60000);

import AsyncStorage from '@react-native-async-storage/async-storage';
import {P1, P2, hashOf, seedAccounts, signInAs, store} from '../../../tests/helpers/accountFixtures';
import {loadAttestationData} from '../../../utils/nativeStore/attestationDataStorage';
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

  it('the name rewrite never writes the credentials type', async () => {
    await twoAccountsWithCredentials();
    const before = await entryOf(MAIN);
    await expect(rewriteAttestationTypeForUser(ATTESTATIONS_PROVISIONED, hashOf(MAIN), () => ({}))).rejects.toThrow();
    expect(await entryOf(MAIN)).toEqual(before);
    expect(await credentialsReadable(MAIN)).toEqual(CREDENTIALS);
  });
});
