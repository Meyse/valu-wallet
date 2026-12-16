// Risk 1 (account switcher brief): Change password changes ALL accounts that use the session
// password, or none. An app stopped at any write recovers to one password for them on the next
// start. The one Face ID entry follows the change, or Face ID is off.
// Real storage (AsyncStorage mock + SecureStorage); Face ID and the account closer are mocked.
jest.setTimeout(60000);

import {
  P1,
  P2,
  Q,
  fakeAccountLoader,
  hashOf,
  seedOf,
  passwordOfAccount,
  seedAccounts,
  signInAs,
  store,
  userNamed,
} from '../../../tests/helpers/accountFixtures';
import {accountPasswordMatches, recoverPasswordMigration, updateUsers} from '../../../utils/asyncStore/authDataStorage';
import {requestPassword, requestSeeds} from '../../../utils/auth/authBox';
import {
  loadAttestationData,
  storeAttestationDataForUser,
} from '../../../utils/nativeStore/attestationDataStorage';
import {decryptkey, encryptkey} from '../../../utils/seedCrypt';
import {SecureStorage as Storage} from '../../../utils/keychain/secureStore';
import {USER_DATA_STORAGE_INTERNAL_KEY} from '../../../../env/index';
import {PASSWORD_MIGRATION_STORAGE_INTERNAL_KEY, SecureStorage} from '../../../utils/keychain/secureStore';
import {SHARED_BIOMETRIC_KEY} from '../../../utils/keychain/biometrics';
import {
  accountForUnlock,
  accountsWithOwnPassword,
  changePasswordForAll,
  clearUnlockNotice,
  peekUnlockNotice,
  subscribeUnlockNotice,
} from '../accountActions';
import {addPasswordKeptNote, changePasswordCopy, securityCopy} from '../changePasswordCopy';

// Face ID and the account loader and closer (network, chains, native) are mocked.
const faceIdDeps = () => ({
  storeBiometricPassword: jest.fn(async () => {}),
  removeBiometricPassword: jest.fn(async () => {}),
  initializeAccountData: fakeAccountLoader(),
  clearActiveAccountLifecycles: jest.fn(async () => {}),
});

const ATTESTATION = name => JSON.stringify({claim: `attestation of ${name}`});
const attestationPassword = async name => {
  const value = (await loadAttestationData())[hashOf(name)].claim;
  for (const p of [P1, P2, Q]) if (decryptkey(p, value) === ATTESTATION(name)) return p;
  return null;
};
const seedAttestations = async names => {
  for (const [name, password] of names) {
    await storeAttestationDataForUser({claim: await encryptkey(password, ATTESTATION(name))}, hashOf(name));
  }
};

// Main wallet (open), Daily and Savings share P1; "Old" has its own password from the old UI.
const setup = async ({biometry = true} = {}) => {
  await seedAccounts([
    {name: 'Main wallet', password: P1, biometry},
    {name: 'Daily', password: P1, biometry},
    {name: 'Savings', password: P1, biometry},
    {name: 'Old', password: Q},
  ]);
  await signInAs('Main wallet', P1);
};

const SHARED = ['Main wallet', 'Daily', 'Savings'];

describe('Change password for all accounts', () => {
  afterEach(() => jest.restoreAllMocks());

  it('changes every account of the session password, keeps the other one, and moves Face ID', async () => {
    await setup();
    const deps = faceIdDeps();

    await expect(changePasswordForAll(P1, P2, {deps})).resolves.toEqual({faceId: 'on', opened: SHARED, kept: ['Old']});

    for (const name of SHARED) expect(await passwordOfAccount(name)).toBe(P2);
    expect(await passwordOfAccount('Old')).toBe(Q);
    expect(await requestPassword()).toBe(P2);
    expect(deps.storeBiometricPassword).toHaveBeenCalledTimes(1);
    expect(deps.storeBiometricPassword).toHaveBeenCalledWith(SHARED_BIOMETRIC_KEY, P2, {
      removeKeys: SHARED.map(hashOf),
    });
    for (const name of SHARED) expect((await userNamed(name)).biometry).toBe(true);
    expect(await SecureStorage.getItem(PASSWORD_MIGRATION_STORAGE_INTERNAL_KEY)).toBeNull();
  });

  it('opens the account again so its keys in the session use the new password', async () => {
    await setup();

    await changePasswordForAll(P1, P2, {deps: faceIdDeps()});

    expect(store.getState().authentication.activeAccount?.accountHash).toBe(hashOf('Main wallet'));
    expect((await requestSeeds()).electrum).toBe(seedOf('Main wallet'));
  });

  it('moves the attestations of the changed accounts to the new password', async () => {
    await setup();
    await seedAttestations([['Main wallet', P1], ['Daily', P1], ['Old', Q]]);

    await changePasswordForAll(P1, P2, {deps: faceIdDeps()});

    expect(await attestationPassword('Main wallet')).toBe(P2);
    expect(await attestationPassword('Daily')).toBe(P2);
    expect(await attestationPassword('Old')).toBe(Q);
  });

  it('changes nothing when an account opens only in part with the current password', async () => {
    await setup();
    const raw = JSON.parse(await Storage.getItem(USER_DATA_STORAGE_INTERNAL_KEY));
    const daily = raw.users.find(u => u.id === 'Daily');
    daily.encryptedKeys.dlight_private = await encryptkey(Q, 'a second fixture seed');
    await Storage.setItem(USER_DATA_STORAGE_INTERNAL_KEY, JSON.stringify(raw));

    await expect(changePasswordForAll(P1, P2, {deps: faceIdDeps()})).rejects.toThrow();

    for (const name of ['Main wallet', 'Savings']) expect(await passwordOfAccount(name)).toBe(P1);
    expect(await requestPassword()).toBe(P1);
  });

  it('changes nothing when the attestation file cannot be read', async () => {
    await setup();
    const RNFS = require('react-native-fs');
    RNFS.readFile.mockImplementationOnce(async () => {
      throw Object.assign(new Error('I/O error'), {code: 'EIO'});
    });

    await expect(changePasswordForAll(P1, P2, {deps: faceIdDeps()})).rejects.toThrow();

    for (const name of SHARED) expect(await passwordOfAccount(name)).toBe(P1);
    expect(await requestPassword()).toBe(P1);
  });

  it('refuses a wrong current password and changes nothing', async () => {
    await setup();
    const deps = faceIdDeps();

    await expect(changePasswordForAll('not the password', P2, {deps})).rejects.toMatchObject({
      code: 'INCORRECT_PASSWORD',
    });

    for (const name of SHARED) expect(await passwordOfAccount(name)).toBe(P1);
    expect(deps.storeBiometricPassword).not.toHaveBeenCalled();
  });

  it('turns Face ID off for all when the one entry cannot take the new password', async () => {
    await setup();
    const deps = {
      ...faceIdDeps(),
      storeBiometricPassword: jest.fn(async () => {
        throw new Error('User canceled the operation.');
      }),
    };

    await expect(changePasswordForAll(P1, P2, {deps})).resolves.toEqual({faceId: 'off', opened: SHARED, kept: ['Old']});

    for (const name of SHARED) {
      expect(await passwordOfAccount(name)).toBe(P2);
      expect((await userNamed(name)).biometry).toBe(false);
    }
  });

  // The run writes: 1 journal, 2 accounts, 3 personal data, 4 service data, 5 committed marker,
  // 6 journal removed. The app is killed at each one: that write and every later one never happen.
  // The attestation file is written between 4 and 5 (react-native-fs, not counted here).
  it.each([1, 2, 3, 4, 5, 6, 7])(
    'recovers one consistent password after the app stops at write %i',
    async killAt => {
      await setup();
      await seedAttestations([['Main wallet', P1], ['Daily', P1]]);
      const realSet = SecureStorage.setItem.bind(SecureStorage);
      const realRemove = SecureStorage.removeItem.bind(SecureStorage);
      let writes = 0;
      const killed = () => {
        writes += 1;
        return writes >= killAt;
      };
      jest.spyOn(SecureStorage, 'setItem').mockImplementation((key, value) =>
        killed() ? Promise.reject(new Error('app stopped')) : realSet(key, value),
      );
      jest.spyOn(SecureStorage, 'removeItem').mockImplementation(key =>
        killed() ? Promise.reject(new Error('app stopped')) : realRemove(key),
      );

      await changePasswordForAll(P1, P2, {deps: faceIdDeps()}).catch(() => {});

      // Next start.
      jest.restoreAllMocks();
      await recoverPasswordMigration();

      const passwords = [];
      for (const name of SHARED) passwords.push(await passwordOfAccount(name));
      expect(new Set(passwords).size).toBe(1);
      expect(passwords[0]).toBe(killAt <= 5 ? P1 : P2);
      expect(await attestationPassword('Main wallet')).toBe(passwords[0]);
      expect(await attestationPassword('Daily')).toBe(passwords[0]);
      expect(await passwordOfAccount('Old')).toBe(Q);
      expect(await SecureStorage.getItem(PASSWORD_MIGRATION_STORAGE_INTERNAL_KEY)).toBeNull();
    },
  );
});

// Third review, findings 7, 8 and 12.
describe('Change password: what the user is told, and Face ID entries (review 3)', () => {
  afterEach(() => jest.restoreAllMocks());

  it('finding 7: a change that committed but could not start the new session locks and says the new password is active', async () => {
    await setup();
    const Keychain = require('react-native-keychain');
    const write = Keychain.setInternetCredentials.getMockImplementation();
    // The new session credential (initSession) is the first Keychain write of the change.
    Keychain.setInternetCredentials.mockImplementationOnce(async () => {
      throw new Error('Keychain write failed');
    });

    const error = await changePasswordForAll(P1, P2, {deps: faceIdDeps()}).catch(e => e);
    Keychain.setInternetCredentials.mockImplementation(write);

    expect(error.code).toBe('REOPEN_FAILED');
    for (const name of SHARED) expect(await passwordOfAccount(name)).toBe(P2);
    expect(store.getState().authentication.signedIn).toBe(false);
    await expect(requestPassword()).rejects.toThrow();
    expect(peekUnlockNotice()).toBe('Your password was changed. Unlock with the new password.');
    // The next unlock is not blocked by a journal that needs an app restart.
    expect(await SecureStorage.getItem(PASSWORD_MIGRATION_STORAGE_INTERNAL_KEY)).toBeNull();
    expect(await accountPasswordMatches(hashOf('Main wallet'), P2)).toBe(true);
    // C7: the account list in the store is the stored one, so the next unlock opens with P2.
    const listed = store.getState().authentication.accounts.find(a => a.accountHash === hashOf('Main wallet'));
    expect(decryptkey(P2, listed.encryptedKeys.electrum)).toBe(seedOf('Main wallet'));
  });

  it('C7: a screen that is already shown hears the unlock notice', async () => {
    const heard = [];
    const stop = subscribeUnlockNotice(notice => heard.push(notice));
    clearUnlockNotice();
    await setup();
    const Keychain = require('react-native-keychain');
    const write = Keychain.setInternetCredentials.getMockImplementation();
    Keychain.setInternetCredentials.mockImplementationOnce(async () => {
      throw new Error('Keychain write failed');
    });

    await changePasswordForAll(P1, P2, {deps: faceIdDeps()}).catch(() => {});
    Keychain.setInternetCredentials.mockImplementation(write);
    stop();

    expect(heard).toContain('Your password was changed. Unlock with the new password.');
  });

  it('finding 8: names the accounts that keep their own password, before and after the change', async () => {
    await setup();

    expect(await accountsWithOwnPassword({deps: faceIdDeps()})).toEqual(['Old']);
    const result = await changePasswordForAll(P1, P2, {deps: faceIdDeps()});

    expect(result).toMatchObject({opened: SHARED, kept: ['Old']});
    const copy = changePasswordCopy({kept: result.kept, opened: result.opened, faceId: result.faceId});
    expect(copy.done).not.toMatch(/all accounts/);
    expect(copy.done).toBe(
      'The new password opens Main wallet, Daily and Savings. Old keeps its own password until you switch to it once.',
    );
    expect(changePasswordCopy({kept: ['Old']}).before).toBe(
      'The new password opens every profile that uses your current password. Old keeps its own password until you switch to it once.',
    );
    expect(changePasswordCopy({kept: []}).before).toBe('The new password opens all profiles on this phone.');
    expect(changePasswordCopy({kept: [], opened: SHARED, faceId: 'on'}).done).toBe(
      'The new password opens all profiles on this phone.',
    );
    expect(changePasswordCopy({kept: null})).toEqual({
      before: 'The new password opens every profile that uses your current password.',
      done: 'Your password was changed.',
    });
    expect(changePasswordCopy({kept: ['Old', 'Legacy'], opened: ['Main wallet'], faceId: 'off'}).done).toBe(
      'The new password opens Main wallet. Old and Legacy keep their own password until you switch to each of them once. Face ID is off now. You can turn it on in Security.',
    );
  });

  it('a phone lock profile is named apart: it keeps its phone lock, not a password it gives up at a switch', async () => {
    await setup();
    // "Old" is a phone lock profile (option B): a switch to it keeps the phone lock (runSwitch).
    await updateUsers(users => users.map(user => (user.id === 'Old' ? {...user, deviceLock: true} : user)));

    const before = await accountsWithOwnPassword({deps: faceIdDeps()});
    expect(before).toEqual([{name: 'Old', phoneLock: true}]);
    expect(changePasswordCopy({kept: before}).before).toBe(
      'The new password opens every profile that uses your current password. Old keeps its phone lock.',
    );
    const result = await changePasswordForAll(P1, P2, {deps: faceIdDeps()});
    expect(result.kept).toEqual([{name: 'Old', phoneLock: true}]);
    expect(changePasswordCopy({kept: result.kept, opened: result.opened, faceId: result.faceId}).done).toBe(
      'The new password opens Main wallet, Daily and Savings. Old keeps its phone lock.',
    );

    // Both kinds: each in its own sentence.
    const both = ['Legacy', {name: 'Old', phoneLock: true}, {name: 'Travel', phoneLock: true}];
    expect(changePasswordCopy({kept: both, opened: ['Main wallet']}).done).toBe(
      'The new password opens Main wallet. Legacy keeps its own password until you switch to it once. Old and Travel keep their phone lock.',
    );
    expect(securityCopy({kept: [{name: 'Old', phoneLock: true}]}).password).toBe('Old keeps its phone lock.');
    expect(addPasswordKeptNote([{name: 'Old', phoneLock: true}])).toBe(' Old keeps its phone lock.');
    // An entry with no name counts as none.
    expect(changePasswordCopy({kept: [{name: '', phoneLock: true}, null]}).before).toBe(
      'The new password opens all profiles on this phone.',
    );
  });

  it('finding 12: no Face ID entry keeps the old password of a changed account', async () => {
    await setup();
    const Keychain = require('react-native-keychain');
    const services = new Map();
    const key = options => options?.service ?? 'default';
    Keychain.getGenericPassword.mockImplementation(async options =>
      services.has(key(options)) ? {username: 'app', password: services.get(key(options))} : false,
    );
    Keychain.setGenericPassword.mockImplementation(async (user, password, options) => {
      services.set(key(options), password);
      return true;
    });
    Keychain.resetGenericPassword.mockImplementation(async options => {
      services.delete(key(options));
      return true;
    });
    // Entries from before the one entry: each account its own, and the one entry.
    const {storeBiometricPassword} = require('../../../utils/keychain/biometrics');
    for (const name of SHARED) await storeBiometricPassword(hashOf(name), P1);
    await storeBiometricPassword(hashOf('Old'), Q);
    await storeBiometricPassword(SHARED_BIOMETRIC_KEY, P1);
    const deps = faceIdDeps();
    delete deps.storeBiometricPassword;
    delete deps.removeBiometricPassword;

    await expect(changePasswordForAll(P1, P2, {deps})).resolves.toMatchObject({faceId: 'on'});

    const stored = JSON.parse([...services.values()].find(value => value.includes(SHARED_BIOMETRIC_KEY)));
    expect(stored[SHARED_BIOMETRIC_KEY]).toBe(P2);
    // Booleans only: a failure must not print the stored passwords.
    expect(Object.values(stored).includes(P1)).toBe(false);
    expect(stored[hashOf('Old')]).toBe(Q);
  });
});

// Review of ce267d60.
describe('Unlock after a committed change that could not reopen (review 4)', () => {
  afterEach(() => jest.restoreAllMocks());

  // The change commits, the new session cannot start (Keychain write fails), and every read of the
  // account list fails while `failReads.on` is set and the wallet is locked.
  const commitWithoutReload = async () => {
    await setup();
    const Keychain = require('react-native-keychain');
    const write = Keychain.setInternetCredentials.getMockImplementation();
    Keychain.setInternetCredentials.mockImplementationOnce(async () => {
      throw new Error('Keychain write failed');
    });
    const failReads = {on: true};
    const read = Storage.getItem.bind(Storage);
    jest.spyOn(Storage, 'getItem').mockImplementation(async key => {
      if (key === USER_DATA_STORAGE_INTERNAL_KEY && failReads.on && !store.getState().authentication.signedIn) {
        throw new Error('Storage read failed');
      }
      return read(key);
    });
    const error = await changePasswordForAll(P1, P2, {deps: faceIdDeps()}).catch(e => e);
    Keychain.setInternetCredentials.mockImplementation(write);
    return {error, failReads};
  };

  it('point 2: refuses the unlock while the account list from before the change is all it has', async () => {
    const {error} = await commitWithoutReload();

    expect(error.code).toBe('REOPEN_FAILED');
    expect(store.getState().authentication.signedIn).toBe(false);
    // The store still holds the record from before the change.
    const listed = store.getState().authentication.accounts.find(a => a.accountHash === hashOf('Main wallet'));
    expect(decryptkey(P2, listed.encryptedKeys.electrum)).toBe(false);

    await expect(accountForUnlock(hashOf('Main wallet'))).rejects.toMatchObject({
      code: 'ACCOUNTS_NOT_LOADED',
      message: 'Could not load your profiles. Try again.',
    });
  });

  it('point 2: a retry after the list loads unlocks with the record of the new password', async () => {
    const {failReads} = await commitWithoutReload();
    await expect(accountForUnlock(hashOf('Main wallet'))).rejects.toMatchObject({code: 'ACCOUNTS_NOT_LOADED'});
    failReads.on = false;

    const account = await accountForUnlock(hashOf('Main wallet'));

    expect(decryptkey(P2, account.encryptedKeys.electrum)).toBe(seedOf('Main wallet'));
    const listed = store.getState().authentication.accounts.find(a => a.accountHash === hashOf('Main wallet'));
    expect(decryptkey(P2, listed.encryptedKeys.electrum)).toBe(seedOf('Main wallet'));
  });
});

describe('The unlock screen hears a notice set before it subscribes (review 4)', () => {
  afterEach(() => jest.restoreAllMocks());

  it('point 4: a notice published after the first read and before the subscribe reaches the screen', async () => {
    clearUnlockNotice();
    // The screen reads the notice when it first renders: none yet.
    const firstRead = peekUnlockNotice();
    await setup();
    const Keychain = require('react-native-keychain');
    const write = Keychain.setInternetCredentials.getMockImplementation();
    Keychain.setInternetCredentials.mockImplementationOnce(async () => {
      throw new Error('Keychain write failed');
    });
    await changePasswordForAll(P1, P2, {deps: faceIdDeps()}).catch(() => {});
    Keychain.setInternetCredentials.mockImplementation(write);

    // Then its effect subscribes.
    let shown = firstRead;
    const stop = subscribeUnlockNotice(notice => {
      shown = notice;
    });
    stop();

    expect(firstRead).toBeNull();
    expect(shown).toBe('Your password was changed. Unlock with the new password.');
  });
});

describe('Security copy (review 4)', () => {
  it('point 6: says "all accounts" only when no account keeps its own password', async () => {
    await setup();
    const kept = await accountsWithOwnPassword({deps: faceIdDeps()});
    expect(kept).toEqual(['Old']);

    const withKept = securityCopy({kept, biometryName: 'Face ID'});
    expect(JSON.stringify(withKept)).not.toMatch(/all accounts/);
    expect(withKept).toEqual({
      password: 'Old keeps its own password until you switch to it once.',
      biometry: 'One Face ID unlock opens every profile that uses your password.',
    });
    expect(securityCopy({kept: ['Old', 'Legacy'], biometryName: 'Face ID'}).password).toBe(
      'Old and Legacy keep their own password until you switch to each of them once.',
    );
    expect(securityCopy({kept: [], biometryName: 'Face ID'})).toEqual({
      password: 'One password opens all profiles on this phone.',
      biometry: 'One Face ID unlock opens all profiles on this phone.',
    });
    // Not known yet (loading, or a read failed): no claim about all accounts.
    const unknown = securityCopy({kept: null, biometryName: 'Face ID'});
    expect(JSON.stringify(unknown)).not.toMatch(/all accounts/);
  });
});

describe('Add a password: profiles that keep their own password (review 5)', () => {
  it('names them only when there are some; no sentence when none or not known', () => {
    expect(addPasswordKeptNote(['Old'])).toBe(' Old keeps its own password until you switch to it once.');
    expect(addPasswordKeptNote(['Old', 'Legacy'])).toBe(' Old and Legacy keep their own password until you switch to each of them once.');
    expect(addPasswordKeptNote([])).toBe('');
    expect(addPasswordKeptNote(null)).toBe('');
  });
});

describe('Password changed: the Face ID sentence (QA D7)', () => {
  const OFF = 'Face ID is off now. You can turn it on in Security.';
  it('says Face ID is off only when it was on before the change and is off after it', () => {
    expect(changePasswordCopy({kept: [], opened: SHARED, faceId: 'off', faceIdBefore: false}).done).toBe(
      'The new password opens all profiles on this phone.',
    );
    expect(changePasswordCopy({kept: [], opened: SHARED, faceId: 'off', faceIdBefore: true}).done).toBe(
      `The new password opens all profiles on this phone. ${OFF}`,
    );
    expect(changePasswordCopy({kept: [], opened: SHARED, faceId: 'on', faceIdBefore: true}).done).not.toMatch(/Face ID/);
  });

  it('Face ID never on: the change itself reports "off", and the sheet copy says nothing of Face ID', async () => {
    await setup({biometry: false});
    const result = await changePasswordForAll(P1, P2, {deps: faceIdDeps()});
    expect(result.faceId).toBe('off');
    const copy = changePasswordCopy({kept: result.kept, opened: result.opened, faceId: result.faceId, faceIdBefore: false});
    expect(copy.done).not.toMatch(/Face ID/);
  });
});

describe('Biometric wording follows the phone (round 2, point 5)', () => {
  it('Password changed and Security name the Android biometry, never "Face ID"', () => {
    const done = name =>
      changePasswordCopy({kept: [], opened: SHARED, faceId: 'off', faceIdBefore: true, biometryName: name}).done;
    expect(done('Face ID')).toMatch(/ Face ID is off now\. You can turn it on in Security\.$/);
    expect(done('fingerprint unlock')).toMatch(/ Fingerprint unlock is off now\. You can turn it on in Security\.$/);
    expect(done('biometric unlock')).toMatch(/ Biometric unlock is off now\./);
    expect(done('face unlock')).not.toMatch(/Face ID/);
    expect(securityCopy({kept: [], biometryName: 'biometric unlock'}).biometry).toBe(
      'One biometric unlock opens all profiles on this phone.',
    );
    expect(securityCopy({kept: ['Old'], biometryName: 'fingerprint unlock'}).biometry).toBe(
      'One fingerprint unlock opens every profile that uses your password.',
    );
    expect(securityCopy({kept: [], biometryName: 'Touch ID'}).biometry).toBe('One Touch ID unlock opens all profiles on this phone.');
  });
});
