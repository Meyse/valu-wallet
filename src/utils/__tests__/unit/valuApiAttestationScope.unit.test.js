// The identity check status read (/attestation-status) stays with the profile and session it began
// for. Home starts a read for profile A; the user opens profile B while the challenge, the
// signature or the request is in flight: nothing more goes out, and never a request signed or
// sent for B.
const mockState = {authentication: {activeAccount: null, sessionEpoch: 1}};

jest.mock('../../../store', () => ({__esModule: true, default: {getState: () => mockState, dispatch: jest.fn()}}));
jest.mock('react-native-keychain', () => ({
  setGenericPassword: jest.fn(async () => true),
  getGenericPassword: jest.fn(async () => false),
  resetGenericPassword: jest.fn(async () => true),
  ACCESSIBLE: {WHEN_UNLOCKED_THIS_DEVICE_ONLY: 'x'},
}));
jest.mock('../../crypto/randomBytes', () => ({
  randomBytes: jest.fn(async length => require('crypto').randomBytes(length)),
}));

const {ValuApi} = require('../../services/ValuApi');
const ValuService = require('../../services/ValuService').default;

const profile = hash => ({accountHash: hash, testnetOverrides: {VRSC: 'VRSCTEST'}});
const openProfile = hash => {
  mockState.authentication.activeAccount = profile(hash);
};
const scopeA = () => ({sessionScoped: true, accountHash: 'hashA', sessionEpoch: 1});

// An api whose server calls are stubs. hooks: what happens while each step runs.
const apiWith = (hooks = {}, replies = [{success: true, data: {status: null}}]) => {
  const api = new ValuApi();
  let n = 0;
  api.service = {
    getAuthChallenge: jest.fn(async () => {
      hooks.challenge?.();
      return {success: true, challengeId: `ch-${++n}`, expiresAt: new Date(Date.now() + 600000).toISOString()};
    }),
    getAttestationPaymentStatus: jest.fn(async () => {
      hooks.send?.();
      return replies.shift() ?? {success: true, data: {status: null}};
    }),
  };
  api.signWalletChallenge = jest.fn(async () => {
    hooks.sign?.();
    return `signed-by-${mockState.authentication.activeAccount.accountHash}`;
  });
  return api;
};

beforeEach(() => {
  openProfile('hashA');
  mockState.authentication.sessionEpoch = 1;
});

it('reads the status for the profile it began for', async () => {
  const api = apiWith();
  const {request} = await api.checkAttestationStatus({sessionScope: scopeA()});
  expect(request).toBe('signed-by-hashA');
  expect(api.signWalletChallenge).toHaveBeenCalledWith('VRSCTEST', 'ch-1', 'Valu attestation session', {sessionScope: scopeA()});
  expect(api.service.getAttestationPaymentStatus).toHaveBeenCalledTimes(1);
});

it('signs and sends nothing when another profile opened during the challenge', async () => {
  const api = apiWith({challenge: () => openProfile('hashB')});
  await expect(api.checkAttestationStatus({sessionScope: scopeA()})).rejects.toMatchObject({code: 'SESSION_CHANGED'});
  expect(api.signWalletChallenge).not.toHaveBeenCalled();
  expect(api.service.getAttestationPaymentStatus).not.toHaveBeenCalled();
  // The challenge of A's request is not kept under B's key.
  expect(api.attestationChallenges['hashB:VRSCTEST']).toBeUndefined();
});

it('sends nothing when another profile opened during the signature', async () => {
  const api = apiWith({sign: () => openProfile('hashB')});
  await expect(api.checkAttestationStatus({sessionScope: scopeA()})).rejects.toMatchObject({code: 'SESSION_CHANGED'});
  expect(api.service.getAttestationPaymentStatus).not.toHaveBeenCalled();
});

it('sends nothing after a sign out and in again with the same profile (new session)', async () => {
  const api = apiWith({challenge: () => (mockState.authentication.sessionEpoch = 2)});
  await expect(api.checkAttestationStatus({sessionScope: scopeA()})).rejects.toMatchObject({code: 'SESSION_CHANGED'});
  expect(api.service.getAttestationPaymentStatus).not.toHaveBeenCalled();
});

it('does not retry for another profile after an expired challenge', async () => {
  const api = apiWith({send: () => openProfile('hashB')}, [{success: false, error: 'Invalid or expired provisioning request.'}]);
  await expect(api.checkAttestationStatus({sessionScope: scopeA()})).rejects.toMatchObject({code: 'SESSION_CHANGED'});
  expect(api.service.getAuthChallenge).toHaveBeenCalledTimes(1);
  expect(api.service.getAttestationPaymentStatus).toHaveBeenCalledTimes(1);
});

it('passes a guard to each server request, which stops it once another profile is open', async () => {
  const api = apiWith();
  await api.checkAttestationStatus({sessionScope: scopeA()});
  const {valuGuard} = api.service.getAttestationPaymentStatus.mock.calls[0][1];
  expect(() => valuGuard()).not.toThrow();
  openProfile('hashB');
  expect(() => valuGuard()).toThrow(expect.objectContaining({code: 'SESSION_CHANGED'}));
});

it('the request signer sends nothing when its guard fails after the credentials load', async () => {
  let guardOk = true;
  const service = ValuService.build(() => ({network: 'VRSCTEST', evmNetwork: 'sepolia'}), {
    getCredentials: jest.fn(async () => {
      guardOk = false; // the profile changed while the credentials loaded
      return {apiKey: 'k', apiSecret: 'a'.repeat(64)};
    }),
    onCredentialsRejected: jest.fn(async () => {}),
  });
  const adapter = jest.fn(async config => ({status: 200, data: {success: true}, headers: {}, config}));
  service.service.defaults.adapter = adapter;
  const guard = () => {
    if (!guardOk) throw Object.assign(new Error('changed'), {code: 'SESSION_CHANGED'});
  };
  await expect(service.getAttestationPaymentStatus({request: 'r'}, {valuGuard: guard})).rejects.toMatchObject({code: 'SESSION_CHANGED'});
  expect(adapter).not.toHaveBeenCalled();
});

it('the request signer sends nothing when its guard fails while the request is signed', async () => {
  const {randomBytes} = require('../../crypto/randomBytes');
  let guardOk = true;
  randomBytes.mockImplementationOnce(async length => {
    guardOk = false; // locked or signed out while the nonce was made
    return require('crypto').randomBytes(length);
  });
  const service = ValuService.build(() => ({network: 'VRSCTEST', evmNetwork: 'sepolia'}), {
    getCredentials: jest.fn(async () => ({apiKey: 'k', apiSecret: 'a'.repeat(64)})),
    onCredentialsRejected: jest.fn(async () => {}),
  });
  const adapter = jest.fn(async config => ({status: 200, data: {success: true}, headers: {}, config}));
  service.service.defaults.adapter = adapter;
  const guard = () => {
    if (!guardOk) throw Object.assign(new Error('changed'), {code: 'SESSION_CHANGED'});
  };
  await expect(service.getAttestationPaymentStatus({request: 'r'}, {valuGuard: guard})).rejects.toMatchObject({code: 'SESSION_CHANGED'});
  expect(randomBytes).toHaveBeenCalled();
  expect(adapter).not.toHaveBeenCalled();
});

it('without a scope, a read keeps the profile and session active at entry', async () => {
  const api = apiWith({challenge: () => openProfile('hashB')});
  await expect(api.checkAttestationStatus()).rejects.toMatchObject({code: 'SESSION_CHANGED'});
  expect(api.signWalletChallenge).not.toHaveBeenCalled();
  expect(api.service.getAttestationPaymentStatus).not.toHaveBeenCalled();
});

it('without a scope, the read signs and sends with the scope of the active profile', async () => {
  const api = apiWith();
  await api.checkAttestationStatus();
  expect(api.signWalletChallenge).toHaveBeenCalledWith('VRSCTEST', 'ch-1', 'Valu attestation session', {sessionScope: scopeA()});
  const {valuGuard} = api.service.getAttestationPaymentStatus.mock.calls[0][1];
  mockState.authentication.sessionEpoch = 2;
  expect(() => valuGuard()).toThrow(expect.objectContaining({code: 'SESSION_CHANGED'}));
});
