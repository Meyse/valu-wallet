// Risk 1 (account switcher brief): Change password changes ALL accounts that use the session
// password, or none. An app stopped at any write recovers to one password for them on the next
// start. The one Face ID entry follows the change, or Face ID is off.
// Real storage (AsyncStorage mock + SecureStorage); Face ID and the account closer are mocked.
jest.setTimeout(60000);

import {
  P1,
  P2,
  Q,
  hashOf,
  passwordOfAccount,
  seedAccounts,
  signInAs,
  store,
  userNamed,
} from '../../../tests/helpers/accountFixtures';
import {recoverPasswordMigration} from '../../../utils/asyncStore/authDataStorage';
import {requestPassword} from '../../../utils/auth/authBox';
import {PASSWORD_MIGRATION_STORAGE_INTERNAL_KEY, SecureStorage} from '../../../utils/keychain/secureStore';
import {SHARED_BIOMETRIC_KEY} from '../../../utils/keychain/biometrics';
import {changePasswordForAll} from '../accountActions';

const faceIdDeps = () => ({
  storeBiometricPassword: jest.fn(async () => {}),
  removeBiometricPassword: jest.fn(async () => {}),
});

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
  it.each([1, 2, 3, 4, 5, 6, 7])(
    'recovers one consistent password after the app stops at write %i',
    async killAt => {
      await setup();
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
      expect(await passwordOfAccount('Old')).toBe(Q);
      expect(await SecureStorage.getItem(PASSWORD_MIGRATION_STORAGE_INTERNAL_KEY)).toBeNull();
      expect(store.getState().authentication.activeAccount?.accountHash).toBe(hashOf('Main wallet'));
    },
  );
});
