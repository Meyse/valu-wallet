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
import {PERSONAL_DATA_STORAGE_INTERNAL_KEY, USER_DATA_STORAGE_INTERNAL_KEY} from '../../../../env/index';
import {readBackup, recordNeedsBackup} from '../../state/backupState';
import {readWelcome, recordWalletMade} from '../../state/welcomeState';
import {removeOpenAccount, switchAccount} from '../accountActions';
import {
  loadAttestationData,
  storeAttestationDataForUser,
} from '../../../utils/nativeStore/attestationDataStorage';
import {
  loadAddressBookForUser,
  storeAddressBookForUser,
} from '../../../utils/asyncStore/addressBookStorage';
import {resetPasswordForAllAccounts as changeAll} from '../../../utils/asyncStore/authDataStorage';
import {P2} from '../../../tests/helpers/accountFixtures';
import {setPersonalData} from '../../../actions/actions/personal/creators/personal';
import {setDeeplinkData, setDeeplinkUrl} from '../../../actions/actions/deeplink/creators/deeplink';
import {getActiveCoinList, storeCoins} from '../../../utils/asyncStore/coinStorage';

const makeDeps = (extra = {}) => ({
  initializeAccountData: fakeAccountLoader(),
  clearActiveAccountLifecycles: jest.fn(async () => {}),
  deleteProfile: jest.fn((account, dispatch, options) => deleteUser(account.accountHash, options)),
  storeBiometricPassword: jest.fn(async () => {}),
  removeBiometricPassword: jest.fn(async () => {}),
  ...extra,
});

const openHash = () => store.getState().authentication.activeAccount?.accountHash;
// The account and the session that the user confirmed in the Remove sheet (R1).
const confirmedOpen = () => ({
  accountHash: openHash(),
  sessionEpoch: store.getState().authentication.sessionEpoch,
});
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

  it('opens nothing when the wallet is locked while the open account closes', async () => {
    await three();
    const deps = makeDeps({
      clearActiveAccountLifecycles: jest.fn(async () => {
        store.dispatch({type: 'SIGN_OUT'});
      }),
    });

    await expect(switchAccount(hashOf('Daily'), {deps})).rejects.toMatchObject({code: 'SESSION_CHANGED'});

    expect(deps.initializeAccountData).not.toHaveBeenCalled();
    expect(store.getState().authentication.signedIn).toBe(false);
  });

  it('clears the closed account from the store before the next one loads', async () => {
    await three();
    store.dispatch(setPersonalData({contact: 'encrypted contact of Main wallet'}));
    const loader = fakeAccountLoader();
    const seen = [];
    const deps = makeDeps({
      initializeAccountData: jest.fn(async (account, password) => {
        const auth = store.getState().authentication;
        seen.push({
          active: auth.activeAccount,
          sessionKey: auth.sessionKey,
          contact: store.getState().personal.contact,
        });
        await loader(account, password);
      }),
    });

    await switchAccount(hashOf('Daily'), {deps});

    expect(seen).toEqual([{active: null, sessionKey: null, contact: null}]);
    expect(openHash()).toBe(hashOf('Daily'));
  });

  it('asks no password when the wallet locked while the account was checked', async () => {
    await seedAccounts([
      {name: 'Main wallet', password: P1},
      {name: 'Old', password: Q},
    ]);
    await signInAs('Main wallet', P1);
    const askPassword = jest.fn(async () => Q);
    const deps = makeDeps({
      accountPasswordMatches: jest.fn(async () => {
        store.dispatch({type: 'SIGN_OUT'});
        return false;
      }),
    });

    await expect(switchAccount(hashOf('Old'), {askPassword, deps})).rejects.toMatchObject({code: 'SESSION_CHANGED'});
    expect(askPassword).not.toHaveBeenCalled();
    expect(await passwordOfAccount('Old')).toBe(Q);
  });

  it('does not move an account to a password that changed while its password sheet was open', async () => {
    await seedAccounts([
      {name: 'Main wallet', password: P1},
      {name: 'Old', password: Q},
    ]);
    await signInAs('Main wallet', P1);
    const deps = makeDeps();
    const askPassword = jest.fn(async () => {
      // A password change for all accounts finishes while the sheet is open.
      await changeAll(hashOf('Main wallet'), P2, P1);
      await signInAs('Main wallet', P1);
      return Q;
    });

    await expect(switchAccount(hashOf('Old'), {askPassword, deps})).rejects.toThrow();

    expect(await passwordOfAccount('Old')).toBe(Q);
    expect(deps.initializeAccountData).not.toHaveBeenCalled();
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

    await expect(removeOpenAccount({...confirmedOpen(), deps})).rejects.toMatchObject({code: 'LAST_ACCOUNT'});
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
    for (const name of ['Daily', 'Savings']) {
      await storeAddressBookForUser({addresses: [{id: 'a', name: `contact of ${name}`}]}, hashOf(name));
    }
    await storeAttestationDataForUser({claim: 'removed'}, hashOf('Daily'));
    await storeAttestationDataForUser({claim: 'kept'}, hashOf('Savings'));
    await AsyncStorage.setItem('valu.redesign.accounts.previous', hashOf('Savings'));
    const others = (await storedUsers()).filter(u => u.id !== 'Daily');
    const deps = makeDeps();

    await expect(removeOpenAccount({...confirmedOpen(), deps})).resolves.toBe(hashOf('Savings'));

    expect(await storedUsers()).toEqual(others);
    expect(await readBackup(hashOf('Daily'))).toBeNull();
    expect(await readWelcome(hashOf('Daily'))).toBeNull();
    for (const name of ['Main wallet', 'Savings']) {
      expect(await readBackup(hashOf(name))).toMatchObject({needsBackup: true});
      expect(await readWelcome(hashOf(name))).not.toBeNull();
      expect(await passwordOfAccount(name)).toBe(P1);
    }
    expect(await loadAddressBookForUser(hashOf('Daily'))).toEqual({addresses: []});
    expect((await loadAttestationData())[hashOf('Daily')]).toBeUndefined();
    expect((await loadAddressBookForUser(hashOf('Savings'))).addresses).toHaveLength(1);
    expect((await loadAttestationData())[hashOf('Savings')]).toEqual({claim: 'kept'});
    expect(deps.removeBiometricPassword).toHaveBeenCalledWith(hashOf('Daily'));
    expect(deps.removeBiometricPassword).not.toHaveBeenCalledWith(SHARED_BIOMETRIC_KEY);
    expect(openHash()).toBe(hashOf('Savings'));
  });

  it('opens the first account when there is no account used before', async () => {
    await three('Savings');
    await expect(removeOpenAccount({...confirmedOpen(), deps: makeDeps()})).resolves.toBe(hashOf('Main wallet'));
    expect(openHash()).toBe(hashOf('Main wallet'));
  });

  it('keeps the account when the session changed while the account closed', async () => {
    await three('Daily');
    const deps = makeDeps({
      deleteProfile: jest.fn(async (account, dispatch, options) => {
        // A lock and an unlock of this same account during the native teardown.
        store.dispatch({type: 'SIGN_OUT'});
        await signInAs('Daily', P1);
        return deleteUser(account.accountHash, options);
      }),
    });

    await expect(removeOpenAccount({...confirmedOpen(), deps})).rejects.toMatchObject({code: 'SESSION_CHANGED'});

    expect((await storedUsers()).map(u => u.id)).toEqual(['Main wallet', 'Daily', 'Savings']);
    expect(openHash()).toBe(hashOf('Daily'));
    expect(store.getState().authentication.signedIn).toBe(true);
  });

  it('locks the wallet when the next account does not open', async () => {
    await three('Daily');
    const deps = makeDeps({
      initializeAccountData: jest.fn(async () => {
        throw new Error('Failed to validate and initialize account');
      }),
    });

    await expect(removeOpenAccount({...confirmedOpen(), deps})).rejects.toThrow();

    expect((await storedUsers()).map(u => u.id)).toEqual(['Main wallet', 'Savings']);
    expect(await isLocked()).toBe(true);
  });
});

const DAMAGED_LISTS = [
  ['a list that is an object', {users: {0: {id: 'Main wallet', accountHash: hashOf('Main wallet')}}}],
  ['no list', {}],
  ['an empty list value', {users: null}],
  [
    'a second account with no keys',
    {
      users: [
        {id: 'Main wallet', accountHash: hashOf('Main wallet'), encryptedKeys: {electrum: 'ciphertext'}},
        {id: 'Broken', accountHash: hashOf('Broken')},
      ],
    },
  ],
  [
    'a second account with no name',
    {
      users: [
        {id: 'Main wallet', accountHash: hashOf('Main wallet'), encryptedKeys: {electrum: 'ciphertext'}},
        {accountHash: hashOf('Broken'), encryptedKeys: {electrum: 'ciphertext'}},
      ],
    },
  ],
  [
    'a second account with empty keys',
    {
      users: [
        {id: 'Main wallet', accountHash: hashOf('Main wallet'), encryptedKeys: {electrum: 'ciphertext'}},
        {id: 'Broken', accountHash: hashOf('Broken'), encryptedKeys: {electrum: null, dlight_private: null}},
      ],
    },
  ],
  [
    'one account twice',
    {
      users: [
        {id: 'Main wallet', accountHash: hashOf('Main wallet'), encryptedKeys: {}},
        {id: 'Main wallet', accountHash: hashOf('Main wallet'), encryptedKeys: {}},
      ],
    },
  ],
];

describe.each(DAMAGED_LISTS)('Damaged stored account list (risk 5): %s', (_, value) => {
  const DAMAGED = JSON.stringify(value);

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

// Third review, findings 1 to 3: the removal is bound to the account and the session the user
// confirmed, it never counts a damaged record as an account, and its owner check holds when it writes.
describe('Remove account binds to what the user confirmed (review 3)', () => {
  it('finding 1: removes nothing when another account opened after the user confirmed', async () => {
    await three('Daily');
    const confirmed = confirmedOpen();
    // Savings opens between the tap on "Remove account" and the removal.
    await signInAs('Savings', P1);
    const deps = makeDeps();

    await expect(removeOpenAccount({...confirmed, deps})).rejects.toMatchObject({code: 'ACCOUNT_CHANGED'});

    expect((await storedUsers()).map(u => u.id)).toEqual(['Main wallet', 'Daily', 'Savings']);
    expect(deps.deleteProfile).not.toHaveBeenCalled();
    expect(openHash()).toBe(hashOf('Savings'));
  });

  it('finding 1: removes nothing without the confirmed account and session', async () => {
    await three('Daily');
    const deps = makeDeps();

    await expect(removeOpenAccount({deps})).rejects.toMatchObject({code: 'ACCOUNT_CHANGED'});
    await expect(
      removeOpenAccount({accountHash: hashOf('Daily'), sessionEpoch: confirmedOpen().sessionEpoch - 1, deps}),
    ).rejects.toMatchObject({code: 'ACCOUNT_CHANGED'});

    expect((await storedUsers()).map(u => u.id)).toEqual(['Main wallet', 'Daily', 'Savings']);
    expect(deps.deleteProfile).not.toHaveBeenCalled();
  });

  it('finding 2: never removes the only usable account next to a damaged record', async () => {
    await seedAccounts([{name: 'Main wallet', password: P1}]);
    await signInAs('Main wallet', P1);
    const users = await storedUsers();
    const damaged = JSON.stringify({users: [...users, {id: 'Broken', accountHash: hashOf('Broken')}]});
    await SecureStorage.setItem(USER_DATA_STORAGE_INTERNAL_KEY, damaged);
    const deps = makeDeps();

    await expect(removeOpenAccount({...confirmedOpen(), deps})).rejects.toThrow();

    expect(await SecureStorage.getItem(USER_DATA_STORAGE_INTERNAL_KEY)).toBe(damaged);
    expect(openHash()).toBe(hashOf('Main wallet'));
  });

  it('finding 3: keeps the account when the wallet locks while the removal reads storage', async () => {
    await three('Daily');
    const read = SecureStorage.getItem.bind(SecureStorage);
    let locked = false;
    const spy = jest.spyOn(SecureStorage, 'getItem').mockImplementation(async key => {
      const value = await read(key);
      // The owner check of the removal has passed; the wallet locks during its storage reads.
      if (!locked && key === PERSONAL_DATA_STORAGE_INTERNAL_KEY) {
        locked = true;
        store.dispatch({type: 'SIGN_OUT'});
      }
      return value;
    });
    try {
      await expect(removeOpenAccount({...confirmedOpen(), deps: makeDeps()})).rejects.toMatchObject({
        code: 'SESSION_CHANGED',
      });
    } finally {
      spy.mockRestore();
    }

    expect(locked).toBe(true);
    expect((await storedUsers()).map(u => u.id)).toEqual(['Main wallet', 'Daily', 'Savings']);
    expect(await passwordOfAccount('Daily')).toBe(P1);
  });
});

// Third review, findings 13 and 14: a switch or a removal clears the pending deeplink of the closed
// account, and a removal clears the coin list entries of its name.
describe('What a switch and a removal clear (review 3)', () => {
  const pendingDeeplink = () => {
    store.dispatch(setDeeplinkUrl('fixture://deeplink'));
    store.dispatch(setDeeplinkData('fixture-request', {payload: 'of Main wallet'}, null, {step: 1}));
  };
  const deeplinkIsClear = () => {
    const {url, id, data, passthrough} = store.getState().deeplink;
    return url == null && id == null && Object.keys(data || {}).length === 0 && passthrough == null;
  };

  it('finding 13: a switch drops the pending deeplink of the closed account', async () => {
    await three();
    pendingDeeplink();
    expect(deeplinkIsClear()).toBe(false);

    await expect(switchAccount(hashOf('Daily'), {deps: makeDeps()})).resolves.toBe('switched');

    expect(deeplinkIsClear()).toBe(true);
  });

  it('finding 13: a removal drops the pending deeplink of the removed account', async () => {
    await three('Daily');
    pendingDeeplink();

    await removeOpenAccount({...confirmedOpen(), deps: makeDeps()});

    expect(deeplinkIsClear()).toBe(true);
  });

  it('finding 14: a removal whose coin cleanup failed leaves no coin entry of its name', async () => {
    await three('Daily');
    await storeCoins([{id: 'FIXTURECOIN', users: ['Daily', 'Savings'], compatible_channels: []}]);
    // The coin cleanup of the removal is not reached (as after a failure in it).
    const deps = makeDeps({
      deleteProfile: jest.fn((account, dispatch, options) => deleteUser(account.accountHash, options)),
    });

    await removeOpenAccount({...confirmedOpen(), deps});

    expect((await getActiveCoinList()).find(coin => coin.id === 'FIXTURECOIN').users).toEqual(['Savings']);
  });
});

// Codex review of the fix diff.
describe('Remove and lock after the fix review', () => {
  it('C2: never removes the only wallet the password opens next to a record with an unreadable key', async () => {
    await seedAccounts([{name: 'Main wallet', password: P1}]);
    await signInAs('Main wallet', P1);
    const users = await storedUsers();
    const damaged = JSON.stringify({
      users: [...users, {id: 'Broken', accountHash: hashOf('Broken'), encryptedKeys: {electrum: 'truncated'}}],
    });
    await SecureStorage.setItem(USER_DATA_STORAGE_INTERNAL_KEY, damaged);
    const deps = makeDeps();

    await expect(removeOpenAccount({...confirmedOpen(), deps})).rejects.toMatchObject({code: 'LAST_ACCOUNT'});

    expect(await SecureStorage.getItem(USER_DATA_STORAGE_INTERNAL_KEY)).toBe(damaged);
    expect(openHash()).toBe(hashOf('Main wallet'));
  });

  it('C11: a lock whose teardown outlasts a new unlock never signs that unlock out', async () => {
    await three();
    const {lockWallet} = require('../accountActions');
    const deps = makeDeps({
      clearActiveAccountLifecycles: jest.fn(async () => {
        // The user unlocks again while the teardown of the lock runs.
        store.dispatch({type: 'SIGN_OUT'});
        await signInAs('Daily', P1);
      }),
    });

    await lockWallet(deps);

    expect(store.getState().authentication.signedIn).toBe(true);
    expect(openHash()).toBe(hashOf('Daily'));
    expect(await requestPassword()).toBe(P1);
  });
});

// Review of ce267d60.
describe('Remove counts only a wallet the password opens (review 4)', () => {
  // The other record lost its primary seed; only its service credential opens with the password.
  const withServiceOnlyRecord = async () => {
    await seedAccounts([{name: 'Main wallet', password: P1}]);
    await signInAs('Main wallet', P1);
    const {encryptkey} = require('../../../utils/seedCrypt');
    const users = await storedUsers();
    const serviceOnly = {
      id: 'No seed',
      accountHash: hashOf('No seed'),
      encryptedKeys: {electrum: null, wyre_service: await encryptkey(P1, 'fixture service credential')},
    };
    const raw = JSON.stringify({users: [...users, serviceOnly]});
    await SecureStorage.setItem(USER_DATA_STORAGE_INTERNAL_KEY, raw);
    return raw;
  };

  it('point 1: never removes the last wallet next to a record whose only opening key is a service credential', async () => {
    const raw = await withServiceOnlyRecord();
    const deps = makeDeps();

    await expect(removeOpenAccount({...confirmedOpen(), deps})).rejects.toMatchObject({code: 'LAST_ACCOUNT'});

    expect(deps.deleteProfile).not.toHaveBeenCalled();
    expect(await SecureStorage.getItem(USER_DATA_STORAGE_INTERNAL_KEY)).toBe(raw);
    expect(openHash()).toBe(hashOf('Main wallet'));
  });

  it('point 1: the storage check alone refuses that removal too', async () => {
    const raw = await withServiceOnlyRecord();

    await expect(
      deleteUser(hashOf('Main wallet'), {refuseLast: true, keepOpenableWith: P1}),
    ).rejects.toMatchObject({code: 'LAST_ACCOUNT'});

    expect(await SecureStorage.getItem(USER_DATA_STORAGE_INTERNAL_KEY)).toBe(raw);
  });
});
