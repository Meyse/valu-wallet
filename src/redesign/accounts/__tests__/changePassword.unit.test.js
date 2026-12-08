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
import {recoverPasswordMigration} from '../../../utils/asyncStore/authDataStorage';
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
import {changePasswordForAll} from '../accountActions';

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

    await expect(changePasswordForAll(P1, P2, {deps})).resolves.toEqual({faceId: 'on'});

    for (const name of SHARED) expect(await passwordOfAccount(name)).toBe(P2);
    expect(await passwordOfAccount('Old')).toBe(Q);
    expect(await requestPassword()).toBe(P2);
    expect(deps.storeBiometricPassword).toHaveBeenCalledTimes(1);
    expect(deps.storeBiometricPassword).toHaveBeenCalledWith(SHARED_BIOMETRIC_KEY, P2);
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

    await expect(changePasswordForAll(P1, P2, {deps})).resolves.toEqual({faceId: 'off'});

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
