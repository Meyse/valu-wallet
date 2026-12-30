const mockDispatch = jest.fn();
const mockGetState = jest.fn();
const mockInitializeWallet = jest.fn();
const mockOpenWallet = jest.fn();
const mockCloseWallet = jest.fn();
const mockEraseWallet = jest.fn();
const mockGetAddresses = jest.fn();
const mockRequestSeeds = jest.fn();
const mockBlockchainQuitError = jest.fn();
const mockWyreService = {
  deauthenticate: jest.fn(),
};

jest.mock('../../../store/index', () => ({
  __esModule: true,
  default: {
    dispatch: mockDispatch,
    getState: mockGetState,
  },
}));

// A synchronizer that subscribes, so a successful init really succeeds (no hidden cleanup).
const mockSubscribe = jest.fn();
// The stop of a wallet through its own instance: (alias, network).
const mockOwnStop = jest.fn(async () => 'STOPPED');
jest.mock('react-native-verus', () => ({
  getSynchronizerInstance: jest.fn(() => ({subscribe: mockSubscribe})),
  Synchronizer: jest.fn().mockImplementation((alias, network) => ({
    stop: () => mockOwnStop(alias, network),
  })),
}));

jest.mock('../../api/channels/dlight/callCreators', () => ({
  closeWallet: mockCloseWallet,
  eraseWallet: mockEraseWallet,
  getAddresses: mockGetAddresses,
  initializeWallet: mockInitializeWallet,
  openWallet: mockOpenWallet,
}));

jest.mock('../../keys', () => ({
  isDlightSpendingKey: jest.fn(() => false),
}));

jest.mock('../../auth/authBox', () => ({
  requestSeeds: mockRequestSeeds,
}));

jest.mock('../../services/WyreService', () => ({
  __esModule: true,
  default: {
    bearerFromSeed: jest.fn(),
    build: jest.fn(() => mockWyreService),
  },
}));

jest.mock(
  '../../../actions/actions/channels/dlight/dispatchers/AlertManager',
  () => ({
    blockchainQuitError: mockBlockchainQuitError,
    canRetryDlightInitialization: jest.fn(async () => false),
  }),
);

const {
  ERROR_DLIGHT_INIT,
  INIT_DLIGHT_CHANNEL_START,
  SET_ADDRESSES,
} = require('../../constants/storeType');
const {DLIGHT_PRIVATE} = require('../../constants/intervalConstants');
const {
  closeDlightWallet,
  initDlightWallet,
} = require('../../../actions/actions/channels/dlight/dispatchers/LightWalletReduxManager');
const {WyreApi} = require('../../services/WyreApi');

const deferred = () => {
  let resolve;
  let reject;
  const promise = new Promise((promiseResolve, promiseReject) => {
    resolve = promiseResolve;
    reject = promiseReject;
  });

  return {promise, reject, resolve};
};

// A blocked init does not throw (D1): it publishes ERROR_DLIGHT_INIT with the block code, as a
// native init error does, so the login goes on without this wallet.
const expectBlockedInit = async code => {
  const before = mockDispatch.mock.calls.length;
  await expect(initDlightWallet(coinObj)).resolves.toBeUndefined();
  const initErrors = mockDispatch.mock.calls
    .slice(before)
    .map(([action]) => action)
    .filter(action => action.type === ERROR_DLIGHT_INIT);
  expect(initErrors).toHaveLength(1);
  expect(initErrors[0].payload.error).toMatchObject({name: 'DlightInitializationError', code});
  return initErrors[0];
};

const accountState = (accountHash, sessionEpoch) => ({
  authentication: {
    activeAccount: {
      accountHash,
      keys: {
        VRSC: {
          [DLIGHT_PRIVATE]: {},
        },
      },
    },
    sessionEpoch,
  },
  channelStore_dlight_private: {
    dlightSockets: {},
    dlightSyncing: {},
  },
  settings: {},
});

const coinObj = {
  id: 'VRSC',
  proto: 'vrsc',
  dlight_endpoints: ['lightwallet.example:443'],
};

describe('account-scoped wallet initialization', () => {
  afterEach(() => {
    jest.useRealTimers();
  });

  beforeEach(() => {
    jest.clearAllMocks();
    mockInitializeWallet.mockResolvedValue({result: true});
    mockOpenWallet.mockResolvedValue({result: true});
    mockCloseWallet.mockResolvedValue(undefined);
    mockEraseWallet.mockResolvedValue(true);
    mockBlockchainQuitError.mockResolvedValue(false);
    mockRequestSeeds.mockResolvedValue({
      [DLIGHT_PRIVATE]: 'wallet seed words',
    });
  });

  it('closes an account-A native wallet that finishes opening after switching to account B', async () => {
    const nativeWallet = deferred();
    let state = accountState('account-a', 1);
    mockGetState.mockImplementation(() => state);
    mockInitializeWallet.mockReturnValueOnce(nativeWallet.promise);

    const initialization = initDlightWallet(coinObj);
    await new Promise(resolve => setImmediate(resolve));
    expect(mockInitializeWallet).toHaveBeenCalled();

    state = accountState('account-b', 2);
    nativeWallet.resolve({result: true});
    await initialization;

    expect(
      mockDispatch.mock.calls.some(
        ([action]) => action.type === SET_ADDRESSES,
      ),
    ).toBe(false);
    expect(
      mockDispatch.mock.calls.some(
        ([action]) => action.type === INIT_DLIGHT_CHANNEL_START,
      ),
    ).toBe(false);
    expect(mockCloseWallet).toHaveBeenCalledWith(
      'VRSC',
      'account-a',
      'vrsc',
    );
  });

  it('does not start a native wallet when the account changes while seeds load', async () => {
    const seeds = deferred();
    let state = accountState('account-a', 1);
    mockGetState.mockImplementation(() => state);
    mockRequestSeeds.mockReturnValueOnce(seeds.promise);

    const initialization = initDlightWallet(coinObj);
    state = accountState('account-b', 2);
    seeds.resolve({[DLIGHT_PRIVATE]: 'wallet seed words'});
    await initialization;

    expect(mockInitializeWallet).not.toHaveBeenCalled();
    expect(mockOpenWallet).not.toHaveBeenCalled();
    expect(mockCloseWallet).not.toHaveBeenCalled();
  });

  it('waits for a pre-resolution native init and its final close before teardown finishes', async () => {
    const nativeWallet = deferred();
    const finalClose = deferred();
    const state = accountState('account-a', 6);
    mockGetState.mockReturnValue(state);
    mockInitializeWallet.mockReturnValueOnce(nativeWallet.promise);
    mockCloseWallet.mockReturnValueOnce(finalClose.promise);

    const initialization = initDlightWallet(coinObj);
    await new Promise(resolve => setImmediate(resolve));
    expect(mockInitializeWallet).toHaveBeenCalled();

    // Redux still says the socket is not open. Teardown must nevertheless wait
    // for the tracked native initialization and make its close the final alias
    // operation instead of returning `not_open`.
    const teardown = closeDlightWallet(coinObj, false, {
      dlightSockets: {},
      ownerAccountHash: 'account-a',
      sessionScope: {
        accountHash: 'account-a',
        sessionEpoch: 6,
        sessionScoped: true,
      },
      teardown: true,
    });
    let teardownSettled = false;
    teardown.finally(() => {
      teardownSettled = true;
    });
    await new Promise(resolve => setImmediate(resolve));
    expect(teardownSettled).toBe(false);
    expect(mockCloseWallet).not.toHaveBeenCalled();

    await expectBlockedInit('DLIGHT_TEARDOWN_PENDING');
    expect(mockInitializeWallet).toHaveBeenCalledTimes(1);

    nativeWallet.resolve({result: true});
    await new Promise(resolve => setImmediate(resolve));
    expect(mockCloseWallet).toHaveBeenCalledWith(
      'VRSC',
      'account-a',
      'vrsc',
    );
    expect(teardownSettled).toBe(false);

    // Even after the old open resolves, a replacement stays blocked until the
    // final native close and stale initializer unwind have both completed.
    await expectBlockedInit('DLIGHT_TEARDOWN_PENDING');

    finalClose.resolve();
    await expect(teardown).resolves.toMatchObject({status: 'closed'});
    await initialization;

    expect(mockCloseWallet).toHaveBeenCalledTimes(1);
    expect(
      mockDispatch.mock.calls.some(
        ([action]) => action.type === SET_ADDRESSES,
      ),
    ).toBe(false);
    expect(
      mockDispatch.mock.calls.some(
        ([action]) => action.type === INIT_DLIGHT_CHANNEL_START,
      ),
    ).toBe(false);
  });

  it('tags successful address and channel actions with the captured account session', async () => {
    mockGetState.mockReturnValue(accountState('account-a', 7));
    mockGetAddresses.mockResolvedValueOnce({result: 'zs-account-a'});

    await initDlightWallet(coinObj);

    const addressAction = mockDispatch.mock.calls
      .map(([action]) => action)
      .find(action => action.type === SET_ADDRESSES);
    const channelAction = mockDispatch.mock.calls
      .map(([action]) => action)
      .find(action => action.type === INIT_DLIGHT_CHANNEL_START);

    expect(addressAction.meta).toEqual({
      accountHash: 'account-a',
      sessionEpoch: 7,
      sessionScoped: true,
    });
    expect(channelAction.meta).toEqual(addressAction.meta);
  });

  it('preserves erase semantics when a user retries a failed native close', async () => {
    mockGetState.mockReturnValue(accountState('account-a', 8));
    mockEraseWallet
      .mockRejectedValueOnce(new Error('native failure'))
      .mockResolvedValueOnce(true);
    mockBlockchainQuitError.mockResolvedValueOnce(true);

    await expect(closeDlightWallet(coinObj, true, {
      allowRetryPrompt: true,
      dlightSockets: {VRSC: true},
      ownerAccountHash: 'account-a',
      sessionScope: {
        accountHash: 'account-a',
        sessionEpoch: 8,
        sessionScoped: true,
      },
    })).resolves.toEqual(expect.objectContaining({
      status: 'erased',
      clearDb: true,
    }));

    expect(mockEraseWallet).toHaveBeenCalledTimes(2);
    expect(mockCloseWallet).not.toHaveBeenCalled();
  });

  it('blocks init after an uncertain close until a captured-not-open retry succeeds', async () => {
    mockGetState.mockReturnValue(accountState('account-a', 8));
    // The close fails, and so does the one stop that init retries before it gives up.
    mockCloseWallet
      .mockRejectedValueOnce(new Error('native close failed'))
      .mockRejectedValueOnce(new Error('native close failed again'));
    const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});

    await expect(closeDlightWallet(coinObj, false, {
      allowRetryPrompt: false,
      dlightSockets: {VRSC: true},
      ownerAccountHash: 'account-a',
      sessionScope: {
        accountHash: 'account-a',
        sessionEpoch: 8,
        sessionScoped: true,
      },
    })).rejects.toMatchObject({code: 'DLIGHT_TEARDOWN_FAILED'});
    expect(
      mockDispatch.mock.calls.some(
        ([action]) => action.type === ERROR_DLIGHT_INIT,
      ),
    ).toBe(false);

    const blockedInitAction = await expectBlockedInit('DLIGHT_TEARDOWN_RECOVERY_REQUIRED');
    expect(mockInitializeWallet).not.toHaveBeenCalled();
    expect(blockedInitAction.payload.error).toMatchObject({
      name: 'DlightInitializationError',
      code: 'DLIGHT_TEARDOWN_RECOVERY_REQUIRED',
      accountHash: 'account-a',
    });
    expect(blockedInitAction.payload.error).not.toHaveProperty('clearDb');

    // The retry's captured Redux snapshot says not-open. The persistent
    // uncertain marker must override that snapshot and force a native close.
    await expect(closeDlightWallet(coinObj, false, {
      allowRetryPrompt: false,
      dlightSockets: {VRSC: false},
      ownerAccountHash: 'account-a',
      sessionScope: {
        accountHash: 'account-a',
        sessionEpoch: 8,
        sessionScoped: true,
      },
    })).resolves.toMatchObject({status: 'closed'});
    expect(mockCloseWallet).toHaveBeenCalledTimes(3);

    mockGetAddresses.mockResolvedValueOnce({result: 'zs-recovered'});
    await expect(initDlightWallet(coinObj)).resolves.toBeUndefined();
    expect(mockInitializeWallet).toHaveBeenCalledTimes(1);
    warnSpy.mockRestore();
  });

  const teardownContext = (accountHash, epoch, extra = {}) => ({
    allowRetryPrompt: false,
    dlightSockets: {VRSC: true},
    ownerAccountHash: accountHash,
    sessionScope: {accountHash, sessionEpoch: epoch, sessionScoped: true},
    ...extra,
  });

  it('a stop that failed once (dense scan) is retried before the next init, which then runs', async () => {
    mockGetState.mockReturnValue(accountState('account-s', 20));
    mockCloseWallet.mockRejectedValueOnce(new Error('STOP_ERROR: sync job did not end'));
    const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});

    await expect(closeDlightWallet(coinObj, false, teardownContext('account-s', 20)))
      .rejects.toMatchObject({code: 'DLIGHT_TEARDOWN_FAILED'});

    mockGetAddresses.mockResolvedValueOnce({result: 'zs-after-retry'});
    await expect(initDlightWallet(coinObj)).resolves.toBeUndefined();
    // The retried stop runs before the native init (later closes come from the test's
    // unmocked synchronizer, after the init).
    expect(mockCloseWallet.mock.calls[1]).toEqual(['VRSC', 'account-s', 'vrsc']);
    expect(mockInitializeWallet).toHaveBeenCalledTimes(1);
    expect(mockCloseWallet.mock.invocationCallOrder[1])
      .toBeLessThan(mockInitializeWallet.mock.invocationCallOrder[0]);
    warnSpy.mockRestore();
  });

  it('a rejected delete is not retried by itself; a later delete erases', async () => {
    mockGetState.mockReturnValue(accountState('account-da', 21));
    mockEraseWallet.mockRejectedValueOnce(new Error('CLEAR_ERROR: join timed out'));

    await expect(closeDlightWallet(coinObj, true, teardownContext('account-da', 21, {
      dlightSeed: 'seed words da',
    }))).rejects.toMatchObject({code: 'DLIGHT_TEARDOWN_FAILED', clearDb: true});
    expect(mockEraseWallet).toHaveBeenCalledTimes(1);
    expect(mockOpenWallet).not.toHaveBeenCalled();

    await expect(closeDlightWallet(coinObj, true, teardownContext('account-da', 21, {
      dlightSeed: 'seed words da',
    }))).resolves.toMatchObject({status: 'erased'});
    expect(mockEraseWallet).toHaveBeenCalledTimes(2);
  });

  it('delete fails with the wallet forgotten by native, lock stops it, unlock works, the next delete erases', async () => {
    mockGetState.mockReturnValue(accountState('account-db', 22));
    // Native state of the wallet alias: registered or not. A stop of an absent alias resolves; an
    // erase needs a registered wallet. The first erase fails after native forgot the wallet.
    let registered = true;
    let eraseFails = true;
    mockInitializeWallet.mockImplementation(async () => { registered = true; return {result: true}; });
    mockOpenWallet.mockImplementation(async () => { registered = true; return {result: true}; });
    mockCloseWallet.mockImplementation(async () => undefined);
    mockEraseWallet.mockImplementation(async () => {
      if (!registered) throw new Error('Wallet not found');
      registered = false;
      if (eraseFails) { eraseFails = false; throw new Error('CLEAR_ERROR: files remain'); }
      return true;
    });
    const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});

    // 1. The delete fails; the profile flow keeps the profile and locks.
    await expect(closeDlightWallet(coinObj, true, teardownContext('account-db', 22, {
      dlightSeed: 'seed words db',
    }))).rejects.toMatchObject({code: 'DLIGHT_TEARDOWN_FAILED', clearDb: true});
    expect(mockOpenWallet).not.toHaveBeenCalled();
    // 2. The lock stops the wallet; native resolves a stop of an alias it does not hold.
    await expect(closeDlightWallet(coinObj, false, teardownContext('account-db', 22)))
      .resolves.toMatchObject({status: 'closed'});
    // 3. Unlock: a clean login, the wallet is registered again, no init error and no cleanup.
    mockGetAddresses.mockResolvedValueOnce({result: 'zs-db'});
    const closesBeforeUnlock = mockCloseWallet.mock.calls.length;
    mockDispatch.mockClear();
    await expect(initDlightWallet(coinObj)).resolves.toBeUndefined();
    const unlockTypes = mockDispatch.mock.calls.map(([action]) => action.type);
    expect(unlockTypes).toContain(INIT_DLIGHT_CHANNEL_START);
    expect(unlockTypes).not.toContain(ERROR_DLIGHT_INIT);
    expect(mockSubscribe).toHaveBeenCalledTimes(1);
    expect(mockCloseWallet.mock.calls.length).toBe(closesBeforeUnlock);
    expect(registered).toBe(true);
    // 4. The next delete erases the reopened wallet.
    await expect(closeDlightWallet(coinObj, true, teardownContext('account-db', 22, {
      dlightSeed: 'seed words db',
    }))).resolves.toMatchObject({status: 'erased'});
    expect(mockEraseWallet).toHaveBeenCalledTimes(2);
    expect(registered).toBe(false);
    warnSpy.mockRestore();
  });

  it('H04: an init and a close in the same turn, with no uncertain mark: the Z wallet does not open', async () => {
    mockGetState.mockReturnValue(accountState('account-h4', 30));

    const initialization = initDlightWallet(coinObj);
    const closing = closeDlightWallet(coinObj, false, teardownContext('account-h4', 30, {
      dlightSockets: {},
    }));
    await closing;
    await initialization;

    expect(mockInitializeWallet).not.toHaveBeenCalled();
    expect(mockOpenWallet).not.toHaveBeenCalled();
  });

  it('opens and erases a closed on-disk wallet with the captured plaintext seed', async () => {
    mockGetState.mockReturnValue(accountState('account-a', 9));
    const requestContext = {
      dlightSeed: 'captured plaintext seed words',
      dlightSockets: {VRSC: false},
      ownerAccountHash: 'account-a',
      sessionScope: {
        accountHash: 'account-a',
        sessionEpoch: 9,
        sessionScoped: true,
      },
    };

    await closeDlightWallet(coinObj, true, requestContext);

    expect(mockOpenWallet).toHaveBeenCalledWith(
      'VRSC',
      'vrsc',
      'account-a',
      'lightwallet.example',
      443,
      'captured plaintext seed words',
      '',
    );
    expect(mockEraseWallet).toHaveBeenCalledWith(
      'VRSC',
      'account-a',
      'vrsc',
    );
    expect(requestContext).not.toHaveProperty('dlightSeed');
    expect(JSON.stringify(requestContext)).not.toContain(
      'captured plaintext seed words',
    );
  });

  it('redacts native initialization errors before logging or Redux publication', async () => {
    mockGetState.mockReturnValue(accountState('account-a', 9));
    const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const nativeError = Object.assign(
      new Error('native failure for wallet seed words'),
      {code: 'NATIVE_INIT_FAILED', seed: 'wallet seed words'},
    );
    mockInitializeWallet.mockRejectedValueOnce(nativeError);

    try {
      await initDlightWallet(coinObj);

      const publishedErrors = mockDispatch.mock.calls
        .map(([action]) => action)
        .filter(action => action.type === ERROR_DLIGHT_INIT)
        .map(action => action.payload.error);
      expect(publishedErrors.length).toBeGreaterThan(0);
      expect(
        publishedErrors.some(
          error => error.nativeCode === 'NATIVE_INIT_FAILED',
        ),
      ).toBe(true);
      for (const error of publishedErrors) {
        expect(error).not.toBe(nativeError);
        expect(error.message).not.toContain('wallet seed words');
        expect(error).not.toHaveProperty('seed');
        expect(error).not.toHaveProperty('cause');
      }
      expect(
        warnSpy.mock.calls.flat().map(String).join(' '),
      ).not.toContain('wallet seed words');
    } finally {
      warnSpy.mockRestore();
    }
  });

  it('falls back to seed-open before erase when a pending native init rejects', async () => {
    const nativeInitialization = deferred();
    mockGetState.mockReturnValue(accountState('account-a', 9));
    mockInitializeWallet.mockReturnValueOnce(nativeInitialization.promise);

    const initialization = initDlightWallet(coinObj);
    await new Promise(resolve => setImmediate(resolve));
    const teardown = closeDlightWallet(coinObj, true, {
      dlightSeed: 'captured plaintext seed words',
      dlightSockets: {VRSC: false},
      ownerAccountHash: 'account-a',
      sessionScope: {
        accountHash: 'account-a',
        sessionEpoch: 9,
        sessionScoped: true,
      },
      teardown: true,
    });

    nativeInitialization.reject(new Error('native init rejected'));
    await expect(teardown).resolves.toMatchObject({status: 'erased'});
    await initialization;

    expect(mockOpenWallet).toHaveBeenCalledWith(
      'VRSC',
      'vrsc',
      'account-a',
      'lightwallet.example',
      443,
      'captured plaintext seed words',
      '',
    );
    expect(mockEraseWallet).toHaveBeenCalledWith(
      'VRSC',
      'account-a',
      'vrsc',
    );
  });

  it('times out visibly and blocks same-owner init until the native close settles', async () => {
    jest.useFakeTimers();
    const nativeErase = deferred();
    mockGetState.mockReturnValue(accountState('account-a', 10));
    mockEraseWallet.mockReturnValueOnce(nativeErase.promise);

    const closing = closeDlightWallet(coinObj, true, {
      dlightSockets: {VRSC: true},
      ownerAccountHash: 'account-a',
      sessionScope: {
        accountHash: 'account-a',
        sessionEpoch: 10,
        sessionScoped: true,
      },
      teardownTimeoutMs: 10,
    });
    const timedOut = expect(closing).rejects.toMatchObject({
      code: 'DLIGHT_TEARDOWN_TIMEOUT',
      clearDb: true,
    });
    jest.advanceTimersByTime(11);
    await timedOut;

    await expectBlockedInit('DLIGHT_TEARDOWN_PENDING');
    expect(mockInitializeWallet).not.toHaveBeenCalled();

    nativeErase.resolve(true);
    await Promise.resolve();
    await Promise.resolve();
    jest.useRealTimers();
  });

  // react-native-verus 0.6.10 has no native queue: a stop sent while the init runs finds no wallet.
  // So the stop waits for the init, and the wallet stays blocked until then.
  const timedOutInit = async (accountHash, epoch) => {
    jest.useFakeTimers();
    mockGetState.mockReturnValue(accountState(accountHash, epoch));
    const nativeInit = deferred();
    mockInitializeWallet.mockReturnValueOnce(nativeInit.promise);
    const initialization = initDlightWallet(coinObj);
    for (let i = 0; i < 10 && !mockInitializeWallet.mock.calls.length; i++) {
      await Promise.resolve();
    }
    expect(mockInitializeWallet).toHaveBeenCalledTimes(1);
    return {nativeInit, initialization};
  };
  const settle = async () => {
    jest.useRealTimers();
    await new Promise(resolve => setImmediate(resolve));
    await new Promise(resolve => setImmediate(resolve));
  };

  it('a native init that never settles: the init ends at the timeout, a new init is blocked and a delete is refused', async () => {
    const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const {initialization} = await timedOutInit('account-hung', 11);
    jest.advanceTimersByTime(30000);
    await initialization;

    expect(mockDispatch.mock.calls.filter(([action]) => action.type === ERROR_DLIGHT_INIT)).toHaveLength(1);
    expect(mockCloseWallet).not.toHaveBeenCalled();
    expect(mockOwnStop).not.toHaveBeenCalled();
    await expectBlockedInit('DLIGHT_TEARDOWN_PENDING');
    await expect(closeDlightWallet(coinObj, true, teardownContext('account-hung', 11, {dlightSockets: {}})))
      .rejects.toMatchObject({code: 'DLIGHT_TEARDOWN_PENDING'});
    expect(mockOpenWallet).not.toHaveBeenCalled();
    expect(mockEraseWallet).not.toHaveBeenCalled();
    warnSpy.mockRestore();
  });

  it('an init timeout with an overlapping close: the wallet is stopped after the late init, then a login is clean', async () => {
    const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const {nativeInit, initialization} = await timedOutInit('account-ov', 23);
    // Android: the wallet is not held while its init runs.
    mockCloseWallet.mockRejectedValueOnce(new Error('Wallet not found'));
    const closing = closeDlightWallet(coinObj, false, teardownContext('account-ov', 23, {
      dlightSockets: {VRSC: false},
      teardownTimeoutMs: 60000,
    }));
    jest.advanceTimersByTime(30000);
    await initialization;
    await expect(closing).resolves.toMatchObject({status: 'closed'});
    await expectBlockedInit('DLIGHT_TEARDOWN_PENDING');

    nativeInit.resolve({result: true});
    await settle();
    expect(mockOwnStop.mock.calls).toEqual([['account-ov', 'VRSC']]);

    mockGetAddresses.mockResolvedValueOnce({result: 'zs-ov'});
    mockDispatch.mockClear();
    await expect(initDlightWallet(coinObj)).resolves.toBeUndefined();
    expect(mockInitializeWallet).toHaveBeenCalledTimes(2);
    const loginTypes = mockDispatch.mock.calls.map(([action]) => action.type);
    expect(loginTypes).toContain(INIT_DLIGHT_CHANNEL_START);
    expect(loginTypes).not.toContain(ERROR_DLIGHT_INIT);
    warnSpy.mockRestore();
  });

  it('a delete that waits for an init which times out is refused; after the late stop a delete erases', async () => {
    const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const {nativeInit, initialization} = await timedOutInit('account-del', 25);
    const erase = () => closeDlightWallet(coinObj, true, teardownContext('account-del', 25, {
      dlightSockets: {}, dlightSeed: 'seed words del', teardownTimeoutMs: 60000,
    }));
    const refused = expect(erase()).rejects.toMatchObject({code: 'DLIGHT_TEARDOWN_FAILED', clearDb: true});
    jest.advanceTimersByTime(30000);
    await initialization;
    await refused;
    expect(mockOpenWallet).not.toHaveBeenCalled();
    expect(mockEraseWallet).not.toHaveBeenCalled();

    nativeInit.resolve({result: true});
    await settle();
    expect(mockOwnStop).toHaveBeenCalledTimes(1);
    await expect(erase()).resolves.toMatchObject({status: 'erased'});
    warnSpy.mockRestore();
  });

  it.each(['resolves', 'rejects'])(
    'an init that %s after its timeout: stopped once when it opened, no stale publication, no unhandled rejection',
    async outcome => {
      const unhandled = jest.fn();
      process.on('unhandledRejection', unhandled);
      const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
      try {
        const {nativeInit, initialization} = await timedOutInit(`account-late-${outcome}`, 24);
        jest.advanceTimersByTime(30000);
        await initialization;
        if (outcome === 'resolves') nativeInit.resolve({result: true});
        else nativeInit.reject(new Error('late native failure'));
        await settle();

        expect(mockOwnStop).toHaveBeenCalledTimes(outcome === 'resolves' ? 1 : 0);
        const types = mockDispatch.mock.calls.map(([action]) => action.type);
        expect(types).not.toContain(SET_ADDRESSES);
        expect(types).not.toContain(INIT_DLIGHT_CHANNEL_START);
        expect(types.filter(type => type === ERROR_DLIGHT_INIT)).toHaveLength(1);
        expect(unhandled).not.toHaveBeenCalled();
      } finally {
        process.off('unhandledRejection', unhandled);
        warnSpy.mockRestore();
      }
    },
  );

  it('does not target a native database when the closed profile has no DLight seed', async () => {
    const state = accountState('account-without-dlight', 11);
    state.authentication.activeAccount.keys = {};
    mockGetState.mockReturnValue(state);

    await expect(closeDlightWallet(coinObj, true, {
      dlightSockets: {VRSC: false},
      hasDlightSeed: false,
      ownerAccountHash: 'account-without-dlight',
      sessionScope: {
        accountHash: 'account-without-dlight',
        sessionEpoch: 11,
        sessionScoped: true,
      },
      teardown: true,
    })).resolves.toMatchObject({
      status: 'not_owned',
      accountHash: 'account-without-dlight',
      clearDb: true,
    });

    expect(mockOpenWallet).not.toHaveBeenCalled();
    expect(mockEraseWallet).not.toHaveBeenCalled();
    expect(mockCloseWallet).not.toHaveBeenCalled();
  });

  it('treats a captured empty socket map as authoritative after switching accounts', async () => {
    const state = accountState('account-b', 12);
    state.channelStore_dlight_private.dlightSockets.VRSC = true;
    mockGetState.mockReturnValue(state);

    await expect(closeDlightWallet(coinObj, false, {
      dlightSockets: {},
      ownerAccountHash: 'account-a',
      sessionScope: {
        accountHash: 'account-a',
        sessionEpoch: 11,
        sessionScoped: true,
      },
      teardown: true,
    })).resolves.toMatchObject({status: 'not_open'});

    expect(mockCloseWallet).not.toHaveBeenCalled();
    expect(mockEraseWallet).not.toHaveBeenCalled();
  });
});

describe('account-scoped Wyre address loading', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('drops account-A deposit addresses that finish after switching to account B', async () => {
    const account = deferred();
    let state = accountState('account-a', 3);
    mockGetState.mockImplementation(() => state);

    const api = new WyreApi();
    api.accountId = 'wyre-account-a';
    api.getAccount = jest.fn(() => account.promise);

    const loading = api.loadWyreCoinAddresses();
    state = accountState('account-b', 4);
    account.resolve({
      depositAddresses: {BTC: 'btc-account-a', ETH: 'eth-account-a'},
      id: 'wyre-account-a',
    });
    await loading;

    expect(
      mockDispatch.mock.calls.some(
        ([action]) => action.type === SET_ADDRESSES,
      ),
    ).toBe(false);
  });
});
