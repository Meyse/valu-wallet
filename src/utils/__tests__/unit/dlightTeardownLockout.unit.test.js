// D1 (fix round 5): a native dlight stop that never completes, or that fails, must not lock the
// user out of the profile. The account code and the dlight code are real; the native light
// wallet bridge, the keychain and the storage are mocked at their boundary.
const mockDispatch = jest.fn();
const mockGetState = jest.fn();
const mockValidateLogin = jest.fn();
const mockCoinManagerMap = {initializers: {}, closers: {}};
const mockNative = {
  initializeWallet: jest.fn(),
  openWallet: jest.fn(),
  closeWallet: jest.fn(),
  eraseWallet: jest.fn(),
  getAddresses: jest.fn(),
};
const mockOtherChannel = {init: jest.fn(), close: jest.fn()};

jest.mock('../../../store', () => ({
  __esModule: true,
  default: {dispatch: mockDispatch, getState: mockGetState},
}));
jest.mock('../../../store/index', () => ({
  __esModule: true,
  default: {dispatch: mockDispatch, getState: mockGetState},
}));
jest.mock('react-native-verus', () => ({
  getSynchronizerInstance: jest.fn(() => ({subscribe: jest.fn()})),
  // An own wrapper of one wallet: its stop is a native stop of that wallet.
  Synchronizer: jest.fn().mockImplementation((alias, network) => ({
    stop: () => mockNative.closeWallet(network, alias, 'vrsc'),
  })),
}));
jest.mock('../../api/channels/dlight/callCreators', () => mockNative);
jest.mock('../../keys', () => ({isDlightSpendingKey: jest.fn(() => false)}));
jest.mock('../../auth/authBox', () => ({
  initSession: jest.fn(async password => `session:${password}`),
  requestSeeds: jest.fn(async () => ({dlight_private: 'test seed words'})),
}));
jest.mock('../../keychain/keychain', () => ({
  removeSessionCredential: jest.fn(async () => {}),
}));
jest.mock(
  '../../../actions/actions/channels/dlight/dispatchers/AlertManager',
  () => ({
    blockchainQuitError: jest.fn(async () => false),
    canRetryDlightInitialization: jest.fn(async () => false),
  }),
);
jest.mock('../../../actions/actionCreators', () => ({
  signIntoAuthenticatedAccount: jest.fn(() => ({type: 'SIGN_IN_USER'})),
  signOut: jest.fn(() => ({type: 'SIGN_OUT'})),
}));
jest.mock('../../../actions/actions/coins/Coins', () => ({
  COIN_MANAGER_MAP: mockCoinManagerMap,
  fetchActiveCoins: jest.fn(async () => ({type: 'SET_COIN_LIST', activeCoinList: []})),
  setUserCoins: jest.fn(),
  removeExistingCoin: jest.fn(),
}));
jest.mock('../../../actions/actions/intervals/dispatchers/lifecycleManager', () => ({
  activateChainLifecycle: jest.fn(),
  activateServiceLifecycle: jest.fn(),
  captureLifecycleTimers: jest.fn(() => ({coinUpdateIntervals: {}, serviceUpdateIntervals: {}})),
  clearChainLifecycle: jest.fn(),
  clearServiceIntervals: jest.fn(),
}));
jest.mock('../../../actions/actions/personal/dispatchers/personal', () => ({
  initPersonalDataForUser: jest.fn(async () => ({})),
}));
jest.mock('../../../actions/actions/attestations/dispatchers/attestations', () => ({
  initAttestationDataForUser: jest.fn(async () => ({})),
}));
jest.mock('../../../actions/actions/addressBook/dispatchers/addressBook', () => ({
  initAddressBookForUser: jest.fn(async () => ({})),
}));
jest.mock('../../../actions/actions/services/creators/services', () => ({
  setServiceStored: jest.fn(data => ({type: 'SET_SERVICE_STORED_DATA', payload: {data}})),
}));
jest.mock('../../../actions/actions/services/dispatchers/services', () => ({
  resetServices: jest.fn(async () => {}),
}));
jest.mock('../../../actions/actions/UserData', () => ({
  fetchUsers: jest.fn(async () => ({type: 'SET_ACCOUNTS'})),
  validateLogin: mockValidateLogin,
}));
jest.mock('../../../actions/actions/WalletSettings', () => ({
  initSettings: jest.fn(async () => ({type: 'SET_ALL_SETTINGS'})),
  saveGeneralSettings: jest.fn(async () => ({type: 'SET_GENERAL_SETTINGS'})),
}));
jest.mock('../../../../env/index', () => ({DISABLED_CHANNELS: []}));
jest.mock('../../api/channels/general/addressBlocklist/getAddressBlocklist', () => ({
  getAddressBlocklistFromServer: jest.fn(async () => []),
}));
jest.mock('../../asyncStore/serviceStoredDataStorage', () => ({
  loadServiceStoredDataForUser: jest.fn(async () => ({})),
}));

const {setUserCoins} = require('../../../actions/actions/coins/Coins');
const {
  clearActiveAccountLifecycles,
  initializeAccountData,
} = require('../../../actions/actions/account/dispatchers/account');
const {
  closeDlightWallet,
  initDlightWallet,
} = require('../../../actions/actions/channels/dlight/dispatchers/LightWalletReduxManager');
const {
  ERROR_DLIGHT_INIT,
  INIT_DLIGHT_CHANNEL_START,
} = require('../../constants/storeType');

const coin = {
  id: 'VRSC',
  proto: 'vrsc',
  dlight_endpoints: ['lightwallet.example:443'],
  compatible_channels: ['dlight_private', 'other_channel'],
  users: ['alice', 'bob'],
};
const profile = (id, accountHash) => ({
  id,
  accountHash,
  keys: {VRSC: {dlight_private: {}}},
  seeds: {dlight_private: 'stored'},
});

let state;
let accountA;
let accountB;
let dlightSockets;

const actionsOfType = type =>
  mockDispatch.mock.calls.map(([action]) => action).filter(action => action.type === type);
const nativeInitsFor = accountHash =>
  [...mockNative.initializeWallet.mock.calls, ...mockNative.openWallet.mock.calls]
    .filter(call => call[2] === accountHash).length;

// Runs an operation while fake time moves on, so the 30 s teardown timeouts can fire.
const withTime = async operation => {
  let done = false;
  let outcome;
  operation.then(
    value => { done = true; outcome = {value}; },
    error => { done = true; outcome = {error}; },
  );
  for (let i = 0; i < 200 && !done; i++) await jest.advanceTimersByTimeAsync(1000);
  if (!done) throw new Error('the operation did not settle in 200 s');
  if (outcome.error) throw outcome.error;
  return outcome.value;
};

const login = account => withTime(initializeAccountData(account, 'pw', false, () => {}, {alertOnFail: false}));
// Lock, as lockWallet: the account teardown (a failure does not stop the lock), then the sign-out.
const lock = async () => {
  await withTime(clearActiveAccountLifecycles()).catch(() => {});
  state = {...state, authentication: {...state.authentication, activeAccount: null}};
};
const deleteProfile = account =>
  withTime(clearActiveAccountLifecycles({account, clearDb: true}, 'test seed words'));

beforeEach(() => {
  jest.clearAllMocks();
  jest.useFakeTimers();
  // The dlight lifecycle state lives on the global object (it survives Fast Refresh): start each test clean.
  Object.values(global[Symbol.for('verus.mobile.dlightLifecycleCoordinator.v1')])
    .forEach(entry => entry.clear());
  accountA = profile('alice', 'account-a');
  accountB = profile('bob', 'account-b');
  dlightSockets = {};
  state = {
    authentication: {activeAccount: null, sessionEpoch: 0, accounts: [accountA, accountB]},
    settings: {generalWalletSettings: {}},
    coins: {activeCoinList: [coin], activeCoinsForUser: [coin]},
    channelStore_dlight_private: {dlightSockets, dlightSyncing: {}},
  };
  mockGetState.mockImplementation(() => state);
  mockDispatch.mockImplementation(action => {
    if (action.type === 'AUTHENTICATE_USER') {
      state = {
        ...state,
        authentication: {
          ...state.authentication,
          activeAccount: action.activeAccount,
          sessionEpoch: state.authentication.sessionEpoch + 1,
        },
      };
    }
    // The dlight saga opens the socket after a started channel; a close closes it.
    if (action.type === INIT_DLIGHT_CHANNEL_START) dlightSockets[action.payload.chainTicker] = true;
    if (action.type === 'CLOSE_DLIGHT_SOCKET') dlightSockets[action.payload.chainTicker] = false;
    return action;
  });
  mockValidateLogin.mockImplementation(async account => ({
    type: 'AUTHENTICATE_USER',
    activeAccount: account,
  }));
  setUserCoins.mockReturnValue({type: 'SET_USER_COINS', payload: {activeCoinsForUser: [coin]}});
  mockNative.initializeWallet.mockResolvedValue({result: true});
  mockNative.openWallet.mockResolvedValue({result: true});
  mockNative.closeWallet.mockResolvedValue(undefined);
  mockNative.eraseWallet.mockResolvedValue(true);
  mockNative.getAddresses.mockResolvedValue({result: 'zs-test'});
  mockOtherChannel.init.mockResolvedValue(undefined);
  mockOtherChannel.close.mockResolvedValue(undefined);
  mockCoinManagerMap.initializers.dlight_private = initDlightWallet;
  mockCoinManagerMap.closers.dlight_private = closeDlightWallet;
  mockCoinManagerMap.initializers.other_channel = mockOtherChannel.init;
  mockCoinManagerMap.closers.other_channel = mockOtherChannel.close;
  jest.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => {
  jest.useRealTimers();
  console.warn.mockRestore();
});

describe('a dlight stop that does not complete (D1)', () => {
  it('(a) a stop that never settles: lock completes, unlock signs in without the Z wallet', async () => {
    await login(accountA);
    expect(nativeInitsFor('account-a')).toBe(1);

    mockNative.closeWallet.mockReturnValue(new Promise(() => {}));
    await lock();

    mockDispatch.mockClear();
    await expect(login(accountA)).resolves.toBeUndefined();
    expect(actionsOfType('SIGN_IN_USER')).toHaveLength(1);
    expect(actionsOfType(ERROR_DLIGHT_INIT)).toHaveLength(1);
    expect(actionsOfType(ERROR_DLIGHT_INIT)[0].payload.chainTicker).toBe('VRSC');
    expect(nativeInitsFor('account-a')).toBe(1);
    expect(mockOtherChannel.init).toHaveBeenCalledTimes(2);
  });

  it('(b) a stop that fails: the unlock retries it once; when a later retry works, the Z wallet opens', async () => {
    await login(accountA);
    let stopWorks = false;
    mockNative.closeWallet.mockImplementation(async () => {
      if (!stopWorks) throw Object.assign(new Error('join timed out'), {code: 'STOP_ERROR'});
    });
    await lock();

    mockDispatch.mockClear();
    const stopsBefore = mockNative.closeWallet.mock.calls.length;
    await expect(login(accountA)).resolves.toBeUndefined();
    expect(mockNative.closeWallet.mock.calls.length).toBe(stopsBefore + 1);
    expect(actionsOfType(ERROR_DLIGHT_INIT)).toHaveLength(1);
    expect(actionsOfType('SIGN_IN_USER')).toHaveLength(1);
    expect(nativeInitsFor('account-a')).toBe(1);

    await lock();
    stopWorks = true;
    mockDispatch.mockClear();
    await expect(login(accountA)).resolves.toBeUndefined();
    expect(actionsOfType(ERROR_DLIGHT_INIT)).toHaveLength(0);
    expect(actionsOfType(INIT_DLIGHT_CHANNEL_START)).toHaveLength(1);
    expect(nativeInitsFor('account-a')).toBe(2);
  });

  it('(c) a stop of profile A that never settles: the switch to profile B completes and B opens its Z wallet', async () => {
    await login(accountA);
    mockNative.closeWallet.mockReturnValue(new Promise(() => {}));

    // Switch and Add profile: close the open account, then open the other one.
    await expect(withTime(clearActiveAccountLifecycles())).resolves.toBeDefined();
    mockDispatch.mockClear();
    await expect(login(accountB)).resolves.toBeUndefined();
    expect(actionsOfType('SIGN_IN_USER')).toHaveLength(1);
    expect(actionsOfType(ERROR_DLIGHT_INIT)).toHaveLength(0);
    expect(nativeInitsFor('account-b')).toBe(1);
  });

  it.each([
    ['never settles', () => new Promise(() => {})],
    ['fails', async () => { throw Object.assign(new Error('join timed out'), {code: 'STOP_ERROR'}); }],
  ])('(d) a delete of profile A while its stop %s is rejected and touches no wallet file', async (_label, stop) => {
    await login(accountA);
    mockNative.closeWallet.mockImplementation(stop);
    await lock();
    await login(accountA);

    await expect(deleteProfile(accountA)).rejects.toMatchObject({code: 'ACCOUNT_TEARDOWN_FAILED'});
    expect(mockNative.eraseWallet).not.toHaveBeenCalled();
    expect(nativeInitsFor('account-a')).toBe(1);
  });

  // Android, react-native-verus 0.6.10: a stop of a wallet that it does not hold is rejected with this
  // message. That wallet is stopped: the private wallet must start again, and a delete must erase it.
  it('(e) the stop failed, and the wallet is gone at the next unlock: the Z wallet opens, a delete erases it', async () => {
    await login(accountA);
    mockNative.closeWallet.mockRejectedValueOnce(Object.assign(new Error('join timed out'), {code: 'STOP_ERROR'}));
    await lock();
    mockNative.closeWallet.mockRejectedValue(Object.assign(new Error('Wallet not found'), {code: 'STOP_ERROR'}));

    mockDispatch.mockClear();
    await login(accountA);
    expect(actionsOfType(ERROR_DLIGHT_INIT)).toHaveLength(0);
    expect(nativeInitsFor('account-a')).toBe(2);

    await lock();
    await expect(deleteProfile(accountA)).resolves.toBeDefined();
    expect(mockNative.eraseWallet).toHaveBeenCalledTimes(1);
  });

  describe('H01: a delete has one 30 s deadline for the retry stop, the open and the erase', () => {
    const after = (ms, value) => () => new Promise(resolve => setTimeout(() => resolve(value), ms));

    const unlockWithoutZ = async () => {
      await login(accountA);
      mockNative.closeWallet.mockImplementation(async () => {
        throw Object.assign(new Error('join timed out'), {code: 'STOP_ERROR'});
      });
      await lock();
      await login(accountA);
      expect(nativeInitsFor('account-a')).toBe(1);
    };

    it('a slow stop (9 s) and a slow open (27 s): no erase after the reported failure, the late wallet is stopped', async () => {
      await unlockWithoutZ();
      mockNative.closeWallet.mockImplementation(after(9000));
      mockNative.openWallet.mockImplementation(after(27000, {result: true}));
      const stopsBefore = mockNative.closeWallet.mock.calls.length;

      await expect(deleteProfile(accountA)).rejects.toMatchObject({code: 'ACCOUNT_TEARDOWN_FAILED'});
      // Let every native call settle.
      for (let i = 0; i < 120; i++) await jest.advanceTimersByTimeAsync(1000);

      expect(mockNative.openWallet).toHaveBeenCalledTimes(1);
      expect(mockNative.eraseWallet).not.toHaveBeenCalled();
      // The recovery stop, then the stop of the wallet that opened after the deadline.
      expect(mockNative.closeWallet.mock.calls.length).toBe(stopsBefore + 2);
      expect(mockNative.closeWallet.mock.invocationCallOrder.at(-1))
        .toBeGreaterThan(mockNative.openWallet.mock.invocationCallOrder[0]);
    });

    it('J01: the stop of the late wallet ends 3 ms after the deadline, the timer fires 16 ms late: the delete fails, no erase', async () => {
      await unlockWithoutZ();
      let stops = 0;
      mockNative.closeWallet.mockImplementation(() => after(++stops === 1 ? 9000 : 3)());
      mockNative.openWallet.mockImplementation(after(21001, {result: true}));
      // The delete's timer (21 s left after the 9 s stop) runs one 16 ms frame late.
      const realSetTimeout = global.setTimeout;
      const lateTimer = jest.spyOn(global, 'setTimeout').mockImplementation(
        (callback, ms, ...args) => realSetTimeout(callback, ms === 21000 ? 21016 : ms, ...args),
      );
      let timerDelays;
      try {
        await expect(deleteProfile(accountA)).rejects.toMatchObject({code: 'ACCOUNT_TEARDOWN_FAILED'});
      } finally {
        timerDelays = lateTimer.mock.calls.map(([, ms]) => ms);
        lateTimer.mockRestore();
      }
      expect(timerDelays).toContain(21000);
      expect(mockNative.eraseWallet).not.toHaveBeenCalled();
      expect(stops).toBe(2);
    });

    it('J03: the wall clock goes back 10 s during the retry stop: no erase after the reported failure', async () => {
      await unlockWithoutZ();
      mockNative.closeWallet.mockImplementation(after(9000));
      mockNative.openWallet.mockImplementation(after(27000, {result: true}));

      const deleting = deleteProfile(accountA);
      const outcome = deleting.catch(error => error);
      await jest.advanceTimersByTimeAsync(5000);
      jest.setSystemTime(Date.now() - 10000);
      expect(await outcome).toMatchObject({code: 'ACCOUNT_TEARDOWN_FAILED'});
      for (let i = 0; i < 60; i++) await jest.advanceTimersByTimeAsync(1000);
      expect(mockNative.openWallet).toHaveBeenCalledTimes(1);
      expect(mockNative.eraseWallet).not.toHaveBeenCalled();
    });

    // Guards the other side of the deadline: a normal delete must still erase (it cannot detect
    // the removal of the H01 fix, which only changes slow deletes).
    it('a fast stop and open: the delete erases', async () => {
      await unlockWithoutZ();
      mockNative.closeWallet.mockImplementation(after(1000));
      mockNative.openWallet.mockImplementation(after(1000, {result: true}));

      await expect(deleteProfile(accountA)).resolves.toBeDefined();
      expect(mockNative.eraseWallet).toHaveBeenCalledTimes(1);
    });
  });
});
