// J02 (review 7): the stop of a wallet that opened after its delete failed must not take the
// shared synchronizer wrapper from the profile that is open now. The account code, the dlight code,
// the react-native-verus wrapper and its closeWallet call are real; the native module is mocked.
const mockBridge = {stop: jest.fn()};
const mockEmitterListeners = [];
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
jest.mock('react-native', () => {
  const ReactNative = jest.requireActual('react-native');
  ReactNative.NativeModules.VerusLightClient = mockBridge;
  Object.defineProperty(ReactNative, 'NativeEventEmitter', {
    configurable: true,
    value: jest.fn().mockImplementation(() => ({
      addListener: (name, callback) => {
        const listener = {name, callback, active: true};
        listener.remove = () => { listener.active = false; };
        mockEmitterListeners.push(listener);
        return listener;
      },
    })),
  });
  return ReactNative;
});
jest.mock('react-native-verus', () => jest.requireActual('react-native-verus'));
jest.mock('../../api/channels/dlight/callCreators', () => ({
  ...mockNative,
  // As walletFolder.closeWallet: the stop through the shared wrapper.
  closeWallet: (coinId, accountHash) =>
    require('react-native-verus').getSynchronizerInstance(accountHash, coinId).stop(),
}));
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
const {INIT_DLIGHT_CHANNEL_START} = require('../../constants/storeType');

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
  mockBridge.stop.mockResolvedValue('STOPPED');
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

const after = (ms, value) => () => new Promise(resolve => setTimeout(() => resolve(value), ms));
const emitBalance = alias =>
  mockEmitterListeners
    .filter(listener => listener.name === 'BalanceEvent' && listener.active)
    .forEach(listener => listener.callback({alias, saplingTotalZatoshi: '100000000'}));

it("J02: profile A's wallet opens after its delete failed; its stop keeps profile B's balance listener", async () => {
  // A opens without its Z wallet: the lock's stop and the unlock's retry stop fail.
  await login(accountA);
  mockBridge.stop.mockRejectedValue(Object.assign(new Error('join timed out'), {code: 'StopError'}));
  await lock();
  await login(accountA);
  expect(nativeInitsFor('account-a')).toBe(1);

  // Delete A: the retry stop takes 9 s and the open 27 s, so the delete fails at 30 s.
  mockBridge.stop.mockImplementation(after(9000, 'STOPPED'));
  mockNative.openWallet.mockImplementation((id, proto, accountHash) =>
    accountHash === 'account-a' ? after(27000, {result: true})() : Promise.resolve({result: true}));
  await expect(deleteProfile(accountA)).rejects.toMatchObject({code: 'ACCOUNT_TEARDOWN_FAILED'});

  // The app locks; B opens and subscribes before A's open ends at 36 s.
  state = {...state, authentication: {...state.authentication, activeAccount: null}};
  mockBridge.stop.mockResolvedValue('STOPPED');
  await login(accountB);
  expect(nativeInitsFor('account-b')).toBe(1);
  for (let i = 0; i < 20; i++) await jest.advanceTimersByTimeAsync(1000);

  // A's late wallet was stopped, by its own alias.
  expect(mockNative.openWallet.mock.calls.filter(call => call[2] === 'account-a')).toHaveLength(1);
  expect(mockBridge.stop.mock.calls.at(-1)).toEqual(['account-a']);
  expect(mockNative.eraseWallet).not.toHaveBeenCalled();
  // B still gets its balance.
  mockDispatch.mockClear();
  emitBalance('account-b');
  expect(actionsOfType('SET_BALANCES')).toHaveLength(1);
});
