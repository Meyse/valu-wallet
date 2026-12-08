// Risk 2 (account switcher brief): Add account encrypts the new phrase with the session password,
// never unencrypted, never under an empty or stale password; no session password stops it.
// Risk 6: no phrase, key or password in logs, error texts or thrown messages.
// Real storage and store; the account loader (network, chains) is mocked at its module.
jest.setTimeout(60000);

jest.mock('../../../actions/actionDispatchers', () => ({
  initializeAccountData: jest.fn(async () => {}),
  clearActiveAccountLifecycles: jest.fn(async () => {}),
}));

import {
  P1,
  P2,
  Q,
  hashOf,
  seedAccounts,
  seedOf,
  signInAs,
  store,
  storedUsers,
} from '../../../tests/helpers/accountFixtures';
import {decryptkey} from '../../../utils/seedCrypt';
import {SecureStorage} from '../../../utils/keychain/secureStore';
import {USER_DATA_STORAGE_INTERNAL_KEY} from '../../../../env/index';
import {
  changePasswordForAll,
  switchAccount,
} from '../accountActions';
import {publicIdsForSecret} from '../walletIdentity';
import {createWallet} from '../../onboarding/createWallet';
import {
  reencryptAccountPassword,
  resetPasswordForAllAccounts,
} from '../../../utils/asyncStore/authDataStorage';
import {signOut} from '../../../actions/actionCreators';
import {getActiveCoinList, storeCoins} from '../../../utils/asyncStore/coinStorage';
import {saveGeneralSettings} from '../../../actions/actions/WalletSettings';

// A fixture phrase (not a real wallet).
const PHRASE = 'fixture recovery phrase for the add account test only';

const addRun = changes => ({
  mode: 'add',
  path: 'import',
  profileName: 'Trading',
  secret: PHRASE,
  password: 'a password the add flow must ignore',
  seedHasZ: false,
  testProfile: true,
  useBiometrics: true,
  cloudBackupId: null,
  ...changes,
});

const closer = () => ({closeOpenAccount: jest.fn(async () => {})});

describe('Add account (risk 2)', () => {
  beforeEach(async () => {
    await seedAccounts([{name: 'Main wallet', password: P1, biometry: true}]);
    await signInAs('Main wallet', P1);
  });

  it('encrypts the new phrase with the session password and stores the public id', async () => {
    const deps = closer();
    await createWallet(addRun(), {getState: store.getState, dispatch: store.dispatch}, deps);

    const trading = (await storedUsers()).find(u => u.id === 'Trading');
    expect(decryptkey(P1, trading.encryptedKeys.electrum)).toBe(PHRASE);
    expect(decryptkey('a password the add flow must ignore', trading.encryptedKeys.electrum)).toBe(false);
    expect(JSON.stringify(trading)).not.toContain(PHRASE);
    expect(trading.biometry).toBe(true);
    expect(trading.publicId).toBe((await publicIdsForSecret(PHRASE))[0]);
    expect(deps.closeOpenAccount).toHaveBeenCalledTimes(1);
  });

  it('opens nothing when the wallet locks while the open account closes', async () => {
    const {initializeAccountData} = require('../../../actions/actionDispatchers');
    initializeAccountData.mockClear();
    const deps = {closeOpenAccount: jest.fn(async () => store.dispatch(signOut()))};

    await expect(
      createWallet(addRun(), {getState: store.getState, dispatch: store.dispatch}, deps),
    ).rejects.toMatchObject({code: 'SESSION_CHANGED'});

    expect(initializeAccountData).not.toHaveBeenCalled();
  });

  it.each([
    ['no session', async () => store.dispatch(signOut())],
    ['an empty session password', async () => signInAs('Main wallet', '')],
  ])('stops with an error and stores nothing with %s', async (_, makeSession) => {
    await makeSession();
    const before = await SecureStorage.getItem(USER_DATA_STORAGE_INTERNAL_KEY);

    await expect(
      createWallet(addRun({path: 'create', secret: null}), {getState: store.getState, dispatch: store.dispatch}, closer()),
    ).rejects.toMatchObject({code: expect.stringMatching(/NO_SESSION_PASSWORD|NOT_SIGNED_IN/)});

    expect(await SecureStorage.getItem(USER_DATA_STORAGE_INTERNAL_KEY)).toBe(before);
  });

  it('stores nothing under a stale password (the password changed since the session read it)', async () => {
    const getState = store.getState;
    // The session still holds P1 while a password change to P2 has finished in storage.
    await expect(resetPasswordForAllAccounts(hashOf('Main wallet'), P2, P1)).resolves.toBeTruthy();
    await signInAs('Main wallet', P1);
    const before = await SecureStorage.getItem(USER_DATA_STORAGE_INTERNAL_KEY);

    await expect(
      createWallet(addRun(), {getState, dispatch: store.dispatch}, closer()),
    ).rejects.toMatchObject({code: 'STALE_PASSWORD'});

    expect(await SecureStorage.getItem(USER_DATA_STORAGE_INTERNAL_KEY)).toBe(before);
  });
});

describe('Secrets stay out of logs and errors (risk 6)', () => {
  it('writes no password or phrase to the console or into an error', async () => {
    await seedAccounts([
      {name: 'Main wallet', password: P1},
      {name: 'Old', password: Q},
    ]);
    await signInAs('Main wallet', P1);
    const logged = [];
    for (const level of ['log', 'warn', 'error', 'info', 'debug']) {
      jest.spyOn(console, level).mockImplementation((...args) => logged.push(args));
    }
    const errors = [];
    const keep = promise => promise.catch(e => errors.push(e));
    const deps = {
      initializeAccountData: jest.fn(async () => {
        throw new Error('Failed to validate and initialize account');
      }),
      clearActiveAccountLifecycles: jest.fn(async () => {}),
      storeBiometricPassword: jest.fn(async () => {
        throw new Error('User canceled the operation.');
      }),
    };

    await keep(changePasswordForAll('wrong guess', P2, {deps}));
    await keep(
      switchAccount(hashOf('Old'), {
        deps,
        askPassword: async (account, check) => ((await check('wrong guess')) ? 'wrong guess' : null),
      }),
    );
    await keep(reencryptAccountPassword(hashOf('Old'), 'wrong guess', P1));
    await keep(resetPasswordForAllAccounts(hashOf('Main wallet'), P2, 'wrong guess'));
    await keep(switchAccount(hashOf('Old'), {deps, askPassword: async () => Q}));
    await keep(createWallet(addRun(), {getState: store.getState, dispatch: store.dispatch}, closer()));
    await keep(createWallet(addRun({profileName: 'Old'}), {getState: store.getState, dispatch: store.dispatch}, closer()));

    expect(errors.length).toBeGreaterThan(0);
    const text = JSON.stringify(logged.map(args => args.map(a => (a instanceof Error ? `${a.message} ${a.stack}` : a)))) +
      errors.map(e => `${e.message} ${e.stack} ${JSON.stringify(e)}`).join(' ');
    for (const secret of [P1, P2, Q, 'wrong guess', PHRASE, seedOf('Main wallet'), seedOf('Old')]) {
      expect(text).not.toContain(secret);
    }
  });
});

// Third review, findings 11 and 14.
describe('Add account under a lock, and leftovers of a removed account (review 3)', () => {
  beforeEach(async () => {
    await seedAccounts([{name: 'Main wallet', password: P1, biometry: true}]);
    await signInAs('Main wallet', P1);
    // The default of an earlier test stays in the store: start from Main wallet.
    store.dispatch(await saveGeneralSettings({defaultAccount: hashOf('Main wallet')}));
  });

  it('finding 11: writes no new default and leaves a newer session open after a lock and unlock during Add', async () => {
    const defaultBefore = store.getState().settings.generalWalletSettings.defaultAccount;
    const deps = {
      closeOpenAccount: jest.fn(async () => {
        // The user locks and unlocks Main wallet while the open account closes.
        store.dispatch(signOut());
        await signInAs('Main wallet', P1);
      }),
    };

    await expect(
      createWallet(addRun(), {getState: store.getState, dispatch: store.dispatch}, deps),
    ).rejects.toMatchObject({code: 'SESSION_CHANGED'});

    expect(defaultBefore).toBe(hashOf('Main wallet'));
    expect(store.getState().settings.generalWalletSettings.defaultAccount).toBe(defaultBefore);
    expect(store.getState().authentication.signedIn).toBe(true);
    expect(store.getState().authentication.activeAccount?.accountHash).toBe(hashOf('Main wallet'));
  });

  it('finding 14: a new account never starts with the coin list of a removed account of the same name', async () => {
    // A removal that stopped before its coin cleanup: the coin list still names "Trading".
    await storeCoins([{id: 'FIXTURECOIN', users: ['Trading', 'Main wallet'], compatible_channels: []}]);

    await createWallet(addRun(), {getState: store.getState, dispatch: store.dispatch}, closer());

    const fixture = (await getActiveCoinList()).find(coin => coin.id === 'FIXTURECOIN');
    expect(fixture.users).toEqual(['Main wallet']);
  });
});

describe('Add account after the fix review', () => {
  beforeEach(async () => {
    await seedAccounts([{name: 'Main wallet', password: P1, biometry: true}]);
    await signInAs('Main wallet', P1);
    // The default of an earlier test stays in the store: start from Main wallet.
    store.dispatch(await saveGeneralSettings({defaultAccount: hashOf('Main wallet')}));
  });
  afterEach(() => jest.restoreAllMocks());

  it('C11: writes no new default when the wallet locks and unlocks while the previous account is recorded', async () => {
    const module = require('@react-native-async-storage/async-storage');
    const AsyncStorage = module.default ?? module;
    const defaultBefore = store.getState().settings.generalWalletSettings.defaultAccount;
    const set = AsyncStorage.setItem.getMockImplementation();
    let relocked = false;
    AsyncStorage.setItem.mockImplementation(async (key, value) => {
      await set(key, value);
      if (!relocked && key === 'valu.redesign.accounts.previous') {
        relocked = true;
        store.dispatch(signOut());
        await signInAs('Main wallet', P1);
      }
    });

    try {
      await expect(
        createWallet(addRun(), {getState: store.getState, dispatch: store.dispatch}, closer()),
      ).rejects.toMatchObject({code: 'SESSION_CHANGED'});
    } finally {
      AsyncStorage.setItem.mockImplementation(set);
    }

    expect(relocked).toBe(true);
    expect(defaultBefore).toBe(hashOf('Main wallet'));
    expect(store.getState().settings.generalWalletSettings.defaultAccount).toBe(defaultBefore);
    expect(store.getState().authentication.signedIn).toBe(true);
  });
});

// Review of ce267d60.
describe('Add account: the default under a lock (review 4)', () => {
  beforeEach(async () => {
    await seedAccounts([{name: 'Main wallet', password: P1, biometry: true}]);
    await signInAs('Main wallet', P1);
    store.dispatch(await saveGeneralSettings({defaultAccount: hashOf('Main wallet')}));
  });
  afterEach(() => jest.restoreAllMocks());

  it('point 5: writes no new default when the wallet locks while the default write waits in the storage queue', async () => {
    const {SETTINGS_STORAGE_INTERNAL_KEY} = require('../../../../env/index');
    const set = SecureStorage.setItem.bind(SecureStorage);
    let lockedWhileQueued = false;
    jest.spyOn(SecureStorage, 'setItem').mockImplementation((key, value, ...rest) => {
      if (!lockedWhileQueued && key === SETTINGS_STORAGE_INTERNAL_KEY && value.includes(hashOf('Trading'))) {
        // The write is queued; the wallet locks before it runs.
        lockedWhileQueued = true;
        const written = set(key, value, ...rest);
        store.dispatch(signOut());
        return written;
      }
      return set(key, value, ...rest);
    });

    await expect(
      createWallet(addRun(), {getState: store.getState, dispatch: store.dispatch}, closer()),
    ).rejects.toMatchObject({code: 'SESSION_CHANGED'});

    expect(lockedWhileQueued).toBe(true);
    expect(store.getState().settings.generalWalletSettings.defaultAccount).toBe(hashOf('Main wallet'));
    const stored = JSON.parse(await SecureStorage.getItem(SETTINGS_STORAGE_INTERNAL_KEY));
    expect(stored.generalWalletSettings.defaultAccount).toBe(hashOf('Main wallet'));
  });
});
