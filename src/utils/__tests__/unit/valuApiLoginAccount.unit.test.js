// The wallet login of the Valu API is stored for the profile it ran for. A profile switch while it
// runs (the identity check reads the status on Home, which can start a first login) keeps nothing:
// never the credentials of one profile under the key of another.
const mockState = {authentication: {activeAccount: {accountHash: 'hashA', testnetOverrides: {VRSC: 'VRSCTEST'}}}};
const mockSet = jest.fn(async () => true);

jest.mock('../../../store', () => ({__esModule: true, default: {getState: () => mockState, dispatch: jest.fn()}}));
jest.mock('react-native-keychain', () => ({
  setGenericPassword: (...a) => mockSet(...a),
  getGenericPassword: jest.fn(async () => false),
  resetGenericPassword: jest.fn(async () => true),
  ACCESSIBLE: {WHEN_UNLOCKED_THIS_DEVICE_ONLY: 'x'},
}));

const {ValuApi} = require('../../services/ValuApi');

const CREDS = {apiKey: 'key-1', apiSecret: 's'.repeat(64), accountId: 'acc-1'};

const apiWithLogin = during => {
  const api = new ValuApi();
  api.runWalletLogin = jest.fn(async () => {
    during();
    return CREDS;
  });
  api.removeLegacyLoginDetails = jest.fn(async () => {});
  return api;
};

beforeEach(() => {
  mockSet.mockClear();
  mockState.authentication.activeAccount = {accountHash: 'hashA', testnetOverrides: {VRSC: 'VRSCTEST'}};
});

it('stores the login under the profile it ran for', async () => {
  const api = apiWithLogin(() => {});
  await expect(api.walletLogin('VRSCTEST')).resolves.toEqual(CREDS);
  expect(mockSet).toHaveBeenCalledWith('key-1', expect.any(String), expect.objectContaining({service: 'valu.api.v2.hashA.VRSCTEST'}));
});

it('keeps nothing when another profile opened while the login ran', async () => {
  const api = apiWithLogin(() => {
    mockState.authentication.activeAccount = {accountHash: 'hashB', testnetOverrides: {VRSC: 'VRSCTEST'}};
  });
  await expect(api.walletLogin('VRSCTEST')).rejects.toThrow('profile changed');
  expect(mockSet).not.toHaveBeenCalled();
  expect(api.credentials).toEqual({});
});

it('hasSession: only with a login of this profile and network in memory, never for another profile or session', async () => {
  const api = apiWithLogin(() => {});
  const scopeA = {sessionScoped: true, accountHash: 'hashA', sessionEpoch: 0};
  expect(api.hasSession('VRSCTEST', scopeA)).toBe(false);
  await api.walletLogin('VRSCTEST');
  expect(api.hasSession('VRSCTEST', scopeA)).toBe(true);
  expect(api.hasSession('VRSC', scopeA)).toBe(false);
  expect(api.hasSession('VRSCTEST', {...scopeA, sessionEpoch: 1})).toBe(false);
  mockState.authentication.activeAccount = {accountHash: 'hashB', testnetOverrides: {VRSC: 'VRSCTEST'}};
  expect(api.hasSession('VRSCTEST', scopeA)).toBe(false);
  expect(api.hasSession('VRSCTEST')).toBe(false);
  mockState.authentication.activeAccount = null;
  expect(api.hasSession('VRSCTEST')).toBe(false);
});

describe('the login stays with the profile and session it began for', () => {
  const profileB = () => {
    mockState.authentication.activeAccount = {accountHash: 'hashB', testnetOverrides: {VRSC: 'VRSCTEST'}};
  };
  // A real runWalletLogin over stubbed server calls. hooks: what happens while each step runs.
  const apiWithServer = (hooks = {}) => {
    const api = new ValuApi();
    api.service = {
      requestLoginChallenge: jest.fn(async () => {
        hooks.challenge?.();
        return {success: true, challengeId: 'ch-1'};
      }),
      submitWalletLogin: jest.fn(async () => ({success: true, ...CREDS, authenticatedAs: CREDS.accountId})),
    };
    api.signWalletChallenge = jest.fn(async () => {
      hooks.sign?.();
      return 'signed';
    });
    api.removeLegacyLoginDetails = jest.fn(async () => {});
    return api;
  };

  it('a challenge that resolves after a profile switch signs nothing and stores nothing', async () => {
    const api = apiWithServer({challenge: profileB});
    await expect(api.getCredentials('VRSCTEST')).rejects.toMatchObject({code: 'SESSION_CHANGED'});
    expect(api.signWalletChallenge).not.toHaveBeenCalled();
    expect(api.service.submitWalletLogin).not.toHaveBeenCalled();
    expect(mockSet).not.toHaveBeenCalled();
    expect(api.credentials).toEqual({});
  });

  it('a signature that finishes after a profile switch is not sent', async () => {
    const api = apiWithServer({sign: profileB});
    await expect(api.walletLogin('VRSCTEST')).rejects.toMatchObject({code: 'SESSION_CHANGED'});
    expect(api.service.submitWalletLogin).not.toHaveBeenCalled();
    expect(mockSet).not.toHaveBeenCalled();
  });

  it('signs the challenge with the scope it began for', async () => {
    const api = apiWithServer();
    await expect(api.getCredentials('VRSCTEST')).resolves.toEqual(CREDS);
    const scope = {sessionScoped: true, accountHash: 'hashA', sessionEpoch: 0};
    expect(api.signWalletChallenge).toHaveBeenCalledWith('VRSCTEST', 'ch-1', '', {sessionScope: scope});
    expect(mockSet).toHaveBeenCalledWith('key-1', expect.any(String), expect.objectContaining({service: 'valu.api.v2.hashA.VRSCTEST'}));
  });

  it('a credential lookup whose stored read ends after a profile switch starts no login', async () => {
    const api = apiWithServer();
    api.readStoredCredentials = jest.fn(async () => {
      profileB();
      return null;
    });
    await expect(api.getCredentials('VRSCTEST')).rejects.toMatchObject({code: 'SESSION_CHANGED'});
    expect(api.readStoredCredentials).toHaveBeenCalledWith('VRSCTEST', 'hashA');
    expect(api.service.requestLoginChallenge).not.toHaveBeenCalled();
  });

  it('recovery for a request signed for profile A starts no login once B is active', async () => {
    const api = apiWithServer();
    const scopeA = api.currentSessionScope();
    profileB();
    await expect(api.walletLogin('VRSCTEST', {replaceStored: true, sessionScope: scopeA})).rejects.toMatchObject({code: 'SESSION_CHANGED'});
    expect(api.service.requestLoginChallenge).not.toHaveBeenCalled();
  });
});

describe('the request signer carries the scope into recovery', () => {
  const ValuService = require('../../services/ValuService').default;

  const serviceWith = ({respond}) => {
    const auth = {
      sessionScope: jest.fn(() => ({sessionScoped: true, accountHash: 'hashA', sessionEpoch: 1})),
      getCredentials: jest.fn(async () => ({apiKey: 'k', apiSecret: 'a'.repeat(64)})),
      onCredentialsRejected: jest.fn(async () => {}),
    };
    const service = ValuService.build(() => ({network: 'VRSCTEST', evmNetwork: 'sepolia'}), auth);
    const adapter = jest.fn(async config => {
      const fail = respond(config);
      if (fail == null) return {status: 200, data: {success: true}, headers: {}, config};
      const error = new Error('failed');
      error.config = config;
      error.response = {status: fail.status, data: fail.data, headers: {}, config};
      throw error;
    });
    service.service.defaults.adapter = adapter;
    return {service, auth, adapter};
  };

  it('a late credential rejection starts no login once the guard fails', async () => {
    let ok = true;
    const guard = () => {
      if (!ok) throw Object.assign(new Error('changed'), {code: 'SESSION_CHANGED'});
    };
    const {service, auth, adapter} = serviceWith({
      respond: () => {
        ok = false; // another profile opened while the request was out
        return {status: 409, data: {success: false, code: 'ACCOUNT_CHANGED'}};
      },
    });
    await expect(service.getAttestationPaymentStatus({request: 'r'}, {valuGuard: guard})).rejects.toMatchObject({code: 'SESSION_CHANGED'});
    expect(auth.onCredentialsRejected).not.toHaveBeenCalled();
    expect(adapter).toHaveBeenCalledTimes(1);
  });

  it('the recovery login and the retry use the scope the request was signed for', async () => {
    let n = 0;
    const {service, auth} = serviceWith({
      respond: () => (++n === 1 ? {status: 401, data: {success: false, code: 'AUTH_V2_REQUIRED'}} : null),
    });
    await service.getAttestationPaymentURL();
    const scope = {sessionScoped: true, accountHash: 'hashA', sessionEpoch: 1};
    expect(auth.onCredentialsRejected).toHaveBeenCalledWith('VRSCTEST', 'AUTH_V2_REQUIRED', scope);
    expect(auth.sessionScope).toHaveBeenCalledTimes(1); // the retry reuses the first scope
    expect(auth.getCredentials).toHaveBeenNthCalledWith(2, 'VRSCTEST', scope);
  });
});
