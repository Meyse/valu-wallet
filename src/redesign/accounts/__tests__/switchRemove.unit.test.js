// Risks 3, 4 and 5 (account switcher brief). Real storage (AsyncStorage mock + SecureStorage) and
// a real store; the account loader and closer (network, chains, native) and Face ID are mocked.
jest.setTimeout(60000);

import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  P1,
  Q,
  fakeAccountLoader,
  hashOf,
  passwordOfAccount,
  seedAccounts,
  signInAs,
  store,
  storedUsers,
} from '../../../tests/helpers/accountFixtures';
import {
  accountPasswordMatches,
  deleteUser,
  readStoredAccounts,
  reencryptAccountPassword,
  resetPasswordForAllAccounts,
  setAccountOrder,
  setAccountPublicId,
  setBiometryForAccounts,
  storeUser,
} from '../../../utils/asyncStore/authDataStorage';
import {requestPassword} from '../../../utils/auth/authBox';
import {SecureStorage} from '../../../utils/keychain/secureStore';
import {SHARED_BIOMETRIC_KEY} from '../../../utils/keychain/biometrics';
import {USER_DATA_STORAGE_INTERNAL_KEY} from '../../../../env/index';
import {readBackup, recordNeedsBackup} from '../../state/backupState';
import {readWelcome, recordWalletMade} from '../../state/welcomeState';
import {removeOpenAccount, switchAccount} from '../accountActions';

const makeDeps = (extra = {}) => ({
  initializeAccountData: fakeAccountLoader(),
  clearActiveAccountLifecycles: jest.fn(async () => {}),
  deleteProfile: jest.fn((account, dispatch, options) => deleteUser(account.accountHash, options)),
  storeBiometricPassword: jest.fn(async () => {}),
  removeBiometricPassword: jest.fn(async () => {}),
  ...extra,
});

const openHash = () => store.getState().authentication.activeAccount?.accountHash;
const isLocked = async () => {
  const auth = store.getState().authentication;
  const noSession = await requestPassword().then(
    () => false,
    () => true,
  );
  return auth.signedIn === false && noSession;
};

const three = async (open = 'Main wallet') => {
  await seedAccounts([
    {name: 'Main wallet', password: P1, biometry: true},
    {name: 'Daily', password: P1, biometry: true},
    {name: 'Savings', password: P1, biometry: true},
  ]);
  await signInAs(open, P1);
};

describe('Switch (risk 4)', () => {
  it('runs one switch for two fast taps and ends with one open account', async () => {
    await three();
    const deps = makeDeps();

    const first = switchAccount(hashOf('Daily'), {deps});
    const second = switchAccount(hashOf('Savings'), {deps});

    await expect(second).rejects.toMatchObject({code: 'SWITCH_RUNNING'});
    await expect(first).resolves.toBe('switched');
    expect(deps.initializeAccountData).toHaveBeenCalledTimes(1);
    expect(openHash()).toBe(hashOf('Daily'));
    expect(await requestPassword()).toBe(P1);
  });

  it('locks the wallet when the new account fails in the middle of its load', async () => {
    await three();
    const loader = fakeAccountLoader();
    const deps = makeDeps({
      initializeAccountData: jest.fn(async (account, password) => {
        await loader(account, password);
        throw new Error('Failed to initialize 1 wallet channel(s) for VRSC.');
      }),
    });

    await expect(switchAccount(hashOf('Daily'), {deps})).rejects.toThrow();

    expect(await isLocked()).toBe(true);
    expect(store.getState().authentication.sessionKey).toBeNull();
  });

  it('stops before it closes anything when the wallet is locked during the switch', async () => {
    await seedAccounts([
      {name: 'Main wallet', password: P1},
      {name: 'Old', password: Q},
    ]);
    await signInAs('Main wallet', P1);
    const deps = makeDeps();
    const askPassword = jest.fn(async () => {
      // The user locks the wallet while the password sheet is open.
      store.dispatch({type: 'SIGN_OUT'});
      return Q;
    });

    await expect(switchAccount(hashOf('Old'), {askPassword, deps})).rejects.toMatchObject({
      code: 'SESSION_CHANGED',
    });
    expect(deps.clearActiveAccountLifecycles).not.toHaveBeenCalled();
    expect(deps.initializeAccountData).not.toHaveBeenCalled();
  });

  it('opens an account with another password only after that password, under the one password', async () => {
    await seedAccounts([
      {name: 'Main wallet', password: P1},
      {name: 'Old', password: Q},
    ]);
    await signInAs('Main wallet', P1);
    const deps = makeDeps();
    const tried = [];
    const askPassword = jest.fn(async (account, check) => {
      for (const candidate of ['wrong one', Q]) {
        tried.push(await check(candidate));
        if (tried[tried.length - 1]) return candidate;
      }
      return null;
    });

    await expect(switchAccount(hashOf('Old'), {askPassword, deps})).resolves.toBe('switched');

    expect(tried).toEqual([false, true]);
    expect(await passwordOfAccount('Old')).toBe(P1);
    expect(openHash()).toBe(hashOf('Old'));
  });

  it('leaves everything as it was when the other password is not given', async () => {
    await seedAccounts([
      {name: 'Main wallet', password: P1},
      {name: 'Old', password: Q},
    ]);
    await signInAs('Main wallet', P1);
    const deps = makeDeps();
    const before = await SecureStorage.getItem(USER_DATA_STORAGE_INTERNAL_KEY);

    await expect(
      switchAccount(hashOf('Old'), {askPassword: async () => null, deps}),
    ).resolves.toBe('cancelled');
    await expect(reencryptAccountPassword(hashOf('Old'), 'wrong one', P1)).rejects.toMatchObject({
      code: 'INCORRECT_PASSWORD',
    });

    expect(await SecureStorage.getItem(USER_DATA_STORAGE_INTERNAL_KEY)).toBe(before);
    expect(openHash()).toBe(hashOf('Main wallet'));
    expect(deps.clearActiveAccountLifecycles).not.toHaveBeenCalled();
  });
});

describe('Remove account (risk 3)', () => {
  it('never removes the last account, also not in storage', async () => {
    await seedAccounts([{name: 'Main wallet', password: P1}]);
    await signInAs('Main wallet', P1);
    const deps = makeDeps();

    await expect(removeOpenAccount({deps})).rejects.toMatchObject({code: 'LAST_ACCOUNT'});
    await expect(deleteUser(hashOf('Main wallet'), {refuseLast: true})).rejects.toMatchObject({
      code: 'LAST_ACCOUNT',
    });

    expect(deps.deleteProfile).not.toHaveBeenCalled();
    expect((await storedUsers()).map(u => u.id)).toEqual(['Main wallet']);
    expect(openHash()).toBe(hashOf('Main wallet'));
  });

  it('removes only the open account and its records, keeps the one Face ID entry, opens the one used before', async () => {
    await three('Daily');
    for (const name of ['Main wallet', 'Daily', 'Savings']) {
      await recordNeedsBackup(hashOf(name));
      await recordWalletMade(hashOf(name), 'created');
    }
    await AsyncStorage.setItem('valu.redesign.accounts.previous', hashOf('Savings'));
    const others = (await storedUsers()).filter(u => u.id !== 'Daily');
    const deps = makeDeps();

    await expect(removeOpenAccount({deps})).resolves.toBe(hashOf('Savings'));

    expect(await storedUsers()).toEqual(others);
    expect(await readBackup(hashOf('Daily'))).toBeNull();
    expect(await readWelcome(hashOf('Daily'))).toBeNull();
    for (const name of ['Main wallet', 'Savings']) {
      expect(await readBackup(hashOf(name))).toMatchObject({needsBackup: true});
      expect(await readWelcome(hashOf(name))).not.toBeNull();
      expect(await passwordOfAccount(name)).toBe(P1);
    }
    expect(deps.removeBiometricPassword).toHaveBeenCalledWith(hashOf('Daily'));
    expect(deps.removeBiometricPassword).not.toHaveBeenCalledWith(SHARED_BIOMETRIC_KEY);
    expect(openHash()).toBe(hashOf('Savings'));
  });

  it('opens the first account when there is no account used before', async () => {
    await three('Savings');
    await expect(removeOpenAccount({deps: makeDeps()})).resolves.toBe(hashOf('Main wallet'));
    expect(openHash()).toBe(hashOf('Main wallet'));
  });

  it('locks the wallet when the next account does not open', async () => {
    await three('Daily');
    const deps = makeDeps({
      initializeAccountData: jest.fn(async () => {
        throw new Error('Failed to validate and initialize account');
      }),
    });

    await expect(removeOpenAccount({deps})).rejects.toThrow();

    expect((await storedUsers()).map(u => u.id)).toEqual(['Main wallet', 'Savings']);
    expect(await isLocked()).toBe(true);
  });
});

describe('Damaged stored account list (risk 5)', () => {
  const DAMAGED = JSON.stringify({users: {0: {id: 'Main wallet', encryptedKeys: {electrum: 'x'}}}});

  beforeEach(async () => {
    await seedAccounts([{name: 'Main wallet', password: P1}]);
    await signInAs('Main wallet', P1);
    await SecureStorage.setItem(USER_DATA_STORAGE_INTERNAL_KEY, DAMAGED);
  });

  it.each([
    ['read the list', () => readStoredAccounts()],
    ['reorder', () => setAccountOrder([])],
    ['store a public id', () => setAccountPublicId(hashOf('Main wallet'), 'RFixtureAddress')],
    ['set Face ID', () => setBiometryForAccounts(null, true)],
    ['check a password', () => accountPasswordMatches(hashOf('Main wallet'), P1)],
    ['re-encrypt one account', () => reencryptAccountPassword(hashOf('Main wallet'), P1, Q)],
    ['change the password of all', () => resetPasswordForAllAccounts(hashOf('Main wallet'), Q, P1)],
    ['remove an account', () => deleteUser(hashOf('Main wallet'), {refuseLast: true})],
    ['add an account', () => storeUser({userName: 'Trading', password: P1, seeds: {electrum: 's'}}, [])],
  ])('stops "%s" and never writes over it', async (_, action) => {
    await expect(action()).rejects.toThrow();
    expect(await SecureStorage.getItem(USER_DATA_STORAGE_INTERNAL_KEY)).toBe(DAMAGED);
  });
});
