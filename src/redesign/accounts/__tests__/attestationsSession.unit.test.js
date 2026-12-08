// Third review, findings 4, 5, 6, 9 and 10: the attestation file and the address book under
// account switches, password changes and app stops. Real storage and store; the file system,
// the Keychain and AsyncStorage are in-memory mocks at their boundary.
jest.setTimeout(60000);

import Keychain from 'react-native-keychain';
import {
  P1,
  P2,
  hashOf,
  installMemoryFiles,
  seedAccounts,
  signInAs,
  store,
} from '../../../tests/helpers/accountFixtures';
import {
  recoverPasswordMigration,
  resetPasswordForAllAccounts,
} from '../../../utils/asyncStore/authDataStorage';
import {
  loadAttestationData,
  storeAttestationDataForUser,
} from '../../../utils/nativeStore/attestationDataStorage';
import {modifyAttestationDataForUser} from '../../../actions/actions/attestations/dispatchers/attestations';
import {saveAddressToBook} from '../../../actions/actions/addressBook/dispatchers/addressBook';
import {loadAddressBookForUser} from '../../../utils/asyncStore/addressBookStorage';
import {requestAttestationData} from '../../../utils/auth/authBox';
import {setAttestationData} from '../../../actions/actions/attestations/creators/attestations';
import {decryptkey, encryptkey} from '../../../utils/seedCrypt';
import {PASSWORD_MIGRATION_STORAGE_INTERNAL_KEY, SecureStorage} from '../../../utils/keychain/secureStore';

const TYPE = 'fixture_attestations';

const twoAccounts = async () => {
  await seedAccounts([
    {name: 'Main wallet', password: P1},
    {name: 'Daily', password: P1},
  ]);
  await signInAs('Main wallet', P1);
};

const livePath = files => [...files.keys()].find(path => path.endsWith('.txt'));

describe('Attestation file after an app stop (finding 4)', () => {
  afterEach(() => jest.restoreAllMocks());

  it('keeps every account when the app stopped between the removal of the live file and the move', async () => {
    await twoAccounts();
    const files = installMemoryFiles();
    await storeAttestationDataForUser({claim: 'of Main wallet'}, hashOf('Main wallet'));
    await storeAttestationDataForUser({claim: 'of Daily'}, hashOf('Daily'));
    // The stop: the new file is complete under its temporary name, the live file is gone.
    const live = livePath(files);
    const temporary = live.replace(/\.txt$/, '.tmp');
    files.set(temporary, files.get(live));
    files.delete(live);

    // Next start: the first read and a later save of another account.
    expect(await loadAttestationData()).toEqual({
      [hashOf('Main wallet')]: {claim: 'of Main wallet'},
      [hashOf('Daily')]: {claim: 'of Daily'},
    });
    await storeAttestationDataForUser({claim: 'new of Daily'}, hashOf('Daily'));

    expect(await loadAttestationData()).toEqual({
      [hashOf('Main wallet')]: {claim: 'of Main wallet'},
      [hashOf('Daily')]: {claim: 'new of Daily'},
    });
  });

  it('keeps the new file when the move fails after the live file was removed', async () => {
    await twoAccounts();
    installMemoryFiles();
    await storeAttestationDataForUser({claim: 'of Main wallet'}, hashOf('Main wallet'));
    const RNFS = require('react-native-fs');
    RNFS.moveFile.mockImplementationOnce(async () => {
      throw Object.assign(new Error('I/O error'), {code: 'EIO'});
    });

    await expect(storeAttestationDataForUser({claim: 'of Daily'}, hashOf('Daily'))).rejects.toThrow();

    expect((await loadAttestationData())[hashOf('Main wallet')]).toEqual({claim: 'of Main wallet'});
  });
});

describe('Attestation save during a password change (finding 5)', () => {
  afterEach(() => jest.restoreAllMocks());

  it('never leaves an entry under the old password after the change', async () => {
    await twoAccounts();
    await modifyAttestationDataForUser({first: 'value one'}, TYPE, hashOf('Main wallet'));
    // The save reads the session password; the password change runs right then.
    const read = Keychain.getInternetCredentials.getMockImplementation();
    let change = null;
    Keychain.getInternetCredentials.mockImplementation(async key => {
      const value = await read(key);
      if (change == null) {
        change = resetPasswordForAllAccounts(hashOf('Main wallet'), P2, P1);
        // The change finishes first, unless the save holds the file (then it waits for the save).
        await Promise.race([change, new Promise(resolve => setTimeout(resolve, 1500))]);
      }
      return value;
    });

    const save = modifyAttestationDataForUser({second: 'value two'}, TYPE, hashOf('Main wallet'));
    await Promise.allSettled([save]);
    await change;

    const entry = (await loadAttestationData())[hashOf('Main wallet')][TYPE];
    expect(decryptkey(P1, entry)).toBe(false);
    expect(JSON.parse(decryptkey(P2, entry))).toEqual({first: 'value one', second: 'value two'});
  });
});

describe('Late saves after a switch (finding 6)', () => {
  afterEach(() => jest.restoreAllMocks());

  it('drops an attestation save of the closed account from the store', async () => {
    await twoAccounts();
    const RNFS = require('react-native-fs');
    const write = RNFS.writeFile.getMockImplementation();
    let switched = false;
    RNFS.writeFile.mockImplementation(async (path, data) => {
      await write(path, data);
      if (!switched) {
        switched = true;
        await signInAs('Daily', P1);
      }
    });

    // C6/13: the caller is told, so it does not go on (for example into the deeplink state).
    await expect(
      modifyAttestationDataForUser({claim: 'of Main wallet'}, TYPE, hashOf('Main wallet')),
    ).rejects.toThrow('The account changed');

    expect(switched).toBe(true);
    expect(store.getState().attestation[TYPE]).toBeUndefined();
    expect((await loadAttestationData())[hashOf('Main wallet')][TYPE]).toEqual(expect.any(String));
  });

  it('drops an address book save of the closed account from the store', async () => {
    await twoAccounts();
    const set = SecureStorage.setItem.bind(SecureStorage);
    let switched = false;
    jest.spyOn(SecureStorage, 'setItem').mockImplementation(async (key, value) => {
      await set(key, value);
      if (!switched && /address/i.test(key)) {
        switched = true;
        await signInAs('Daily', P1);
      }
    });

    await saveAddressToBook({address: 'RFixtureAddressOne', label: 'Fixture'}, hashOf('Main wallet'));

    expect(switched).toBe(true);
    expect(store.getState().addressBook.addresses).toEqual([]);
    expect((await loadAddressBookForUser(hashOf('Main wallet'))).addresses).toHaveLength(1);
  });
});

describe('Attestation read errors (finding 9)', () => {
  afterEach(() => jest.restoreAllMocks());

  it('logs no decrypted text and puts none into the error', async () => {
    await twoAccounts();
    const MARKER = 'fixture-identity-marker';
    store.dispatch(setAttestationData({[TYPE]: await encryptkey(P1, `{"name": "${MARKER}"`)}));
    const logged = [];
    for (const level of ['log', 'warn', 'error', 'info', 'debug']) {
      jest.spyOn(console, level).mockImplementation((...args) => logged.push(args));
    }

    const error = await requestAttestationData(TYPE).catch(e => e);

    expect(error).toBeInstanceOf(Error);
    const text = JSON.stringify(logged) + `${error.message} ${error.stack}`;
    // Booleans only: a failure must not print the captured text.
    expect(text.includes(MARKER)).toBe(false);
    expect(text.includes('"name"')).toBe(false);
  });
});

describe('Password journal with attestations (finding 10)', () => {
  afterEach(() => jest.restoreAllMocks());

  it('is of a kind the previous version refuses, and this version rolls it back', async () => {
    await twoAccounts();
    await modifyAttestationDataForUser({claim: 'value one'}, TYPE, hashOf('Main wallet'));
    const before = await loadAttestationData();
    const set = SecureStorage.setItem.bind(SecureStorage);
    let prepared = null;
    jest.spyOn(SecureStorage, 'setItem').mockImplementation(async (key, value) => {
      if (key === PASSWORD_MIGRATION_STORAGE_INTERNAL_KEY && prepared == null) prepared = value;
      return set(key, value);
    });

    await resetPasswordForAllAccounts(hashOf('Main wallet'), P2, P1);
    jest.restoreAllMocks();

    const journal = JSON.parse(prepared);
    expect(typeof journal.attestationsBefore).toBe('string');
    // The previous version (ea4ca0d0) accepts version 1 only and would restore the three roots
    // without the attestation file.
    expect(journal.version).not.toBe(1);

    // The app stopped after the attestation file was written, before the committed marker.
    await SecureStorage.setItem(PASSWORD_MIGRATION_STORAGE_INTERNAL_KEY, prepared);
    await recoverPasswordMigration();

    expect(await loadAttestationData()).toEqual(before);
    expect(await SecureStorage.getItem(PASSWORD_MIGRATION_STORAGE_INTERNAL_KEY)).toBeNull();
  });
});

describe('Attestation file after the fix review (C4)', () => {
  afterEach(() => jest.restoreAllMocks());

  it('keeps every account when the save after a stop also stops while it writes', async () => {
    await twoAccounts();
    const files = installMemoryFiles();
    await storeAttestationDataForUser({claim: 'of Main wallet'}, hashOf('Main wallet'));
    await storeAttestationDataForUser({claim: 'of Daily'}, hashOf('Daily'));
    const live = livePath(files);
    const temporary = live.replace(/\.txt$/, '.tmp');
    files.set(temporary, files.get(live));
    files.delete(live);
    // The next save stops half way through its write of the temporary file.
    const RNFS = require('react-native-fs');
    const write = RNFS.writeFile.getMockImplementation();
    RNFS.writeFile.mockImplementation(async (path, data) => {
      if (path === temporary) {
        files.set(path, data.slice(0, 5));
        throw new Error('app stopped');
      }
      return write(path, data);
    });

    await expect(storeAttestationDataForUser({claim: 'new of Daily'}, hashOf('Daily'))).rejects.toThrow();
    RNFS.writeFile.mockImplementation(write);

    expect(await loadAttestationData()).toEqual({
      [hashOf('Main wallet')]: {claim: 'of Main wallet'},
      [hashOf('Daily')]: {claim: 'of Daily'},
    });
  });
});
