// QA 2 (Part C): a claim that never reached the chain stayed "Registering" for 45+ minutes. While a
// sent claim is pending, the chain check also reads the Valu server's provisioning job
// (data.identity.provisioning): failed -> not made (another ID can be claimed); null (no job) ->
// still checked, shown as taking longer; committed / registered -> pending, the chain decides.
jest.mock('../../credentials/freeValuId', () => ({
  checkFreeId: jest.fn(),
  claimFreeValuId: jest.fn(),
  idRegistration: jest.fn(),
  freeIdFqn: label => `${label}.valuid@`,
  freeIdAddress: label => `iDerived-${label}`,
}));
jest.mock('../../../actions/actions/services/dispatchers/verusid/verusid', () => ({linkVerusId: jest.fn(), deleteProvisionedIds: jest.fn()}));
jest.mock('../../../actions/actions/channels/verusid/dispatchers/VerusidWalletReduxManager', () => ({updatePendingVerusIds: jest.fn()}));
jest.mock('../../../actions/actions/notifications/dispatchers/notifications', () => ({dispatchRemoveNotification: jest.fn()}));
jest.mock('../../../utils/auth/authBox', () => ({requestServiceStoredData: jest.fn()}));
jest.mock('../../../utils/services/ValuProvider', () => ({checkAttestationStatus: jest.fn(() => Promise.reject(new Error('offline')))}));
jest.mock('../../../actions/actions/updates/sessionRequests', () => ({
  captureSessionScope: () => ({sessionScoped: true, accountHash: 'ab12cd34ef56', sessionEpoch: 1}),
  sessionScopeIsCurrent: () => true,
}));

import AsyncStorage from '@react-native-async-storage/async-storage';
import {SERVER_FAIL_GRACE_MS, SERVER_READ_MS, readProvisioning, recheckValuId, resetServerReads, startValuIdClaim, valuIdNeedsCheck} from '../valuIdClaim';
import {readValuId, resetProfileLookCache, writeValuId} from '../profileLook';

const HASH = 'ab12cd34ef56';
const state = {
  authentication: {
    activeAccount: {id: 'Bob Stones', accountHash: HASH, testnetOverrides: {VRSC: 'VRSCTEST'}, keys: {VRSCTEST: {vrpc: {addresses: ['RBob']}}}},
  },
};
const getState = () => state;
const NOW = 1_800_000_000_000;
const LABEL = 'qa_onb_zed_2082';

const pending = (status, extra = {}) =>
  writeValuId(HASH, {fqn: `${LABEL}.valuid@`, label: LABEL, identityAddress: `iDerived-${LABEL}`, network: 'VRSCTEST', status, claimedAt: NOW, sent: true, ...extra});
// The server's reply with the provisioning job `job`.
const serverSays = job => jest.fn(async () => ({reply: {success: true, data: {status: 'none', identity: {linked: null, provisioning: job}}}}));
const check = (deps, at = NOW + 45 * 60000) => recheckValuId({getState, now: () => at}, {readService: async () => ({}), ...deps});

describe('the server job of a pending Valu ID', () => {
  beforeEach(async () => {
    await AsyncStorage.clear();
    resetProfileLookCache();
    resetServerReads();
  });

  it('failed, and the chain does not have the ID: not made, and another Valu ID can be claimed', async () => {
    await pending('registering');
    const attestationStatus = serverSays('failed');
    expect(await check({registration: async () => 'absent', attestationStatus})).toBe('failed');
    expect(attestationStatus).toHaveBeenCalledWith({sessionScope: expect.objectContaining({accountHash: HASH})});
    expect(await readValuId(HASH)).toMatchObject({status: 'failed'});
    expect(valuIdNeedsCheck(await readValuId(HASH))).toBe(false);
    // A new claim may start (the failed ID holds nothing).
    const claim = jest.fn(async label => ({fqn: `${label}.valuid@`, label, identityAddress: `iDerived-${label}`, network: 'VRSCTEST'}));
    expect(await startValuIdClaim('qa_onb_zed_7311', {getState, now: () => NOW + 50 * 60000}, {check: async () => {}, claim})).toBe('registering');
  });

  it('failed while the chain does not answer: still pending (only a conclusive absence fails it)', async () => {
    await pending('claiming');
    expect(await check({registration: async () => 'unknown', attestationStatus: serverSays('failed')})).toBe('claiming');
    expect(await readValuId(HASH)).toMatchObject({status: 'claiming'});
  });

  it('an unconfirmed claim: failed counts only from SERVER_FAIL_GRACE_MS after the claim (it may be an earlier job)', async () => {
    await pending('claiming');
    expect(await check({registration: async () => 'absent', attestationStatus: serverSays('failed')}, NOW + SERVER_FAIL_GRACE_MS - 1)).toBe('claiming');
    expect(await readValuId(HASH)).toMatchObject({status: 'claiming'});
    resetServerReads();
    expect(await check({registration: async () => 'absent', attestationStatus: serverSays('failed')}, NOW + SERVER_FAIL_GRACE_MS)).toBe('failed');
  });

  it('null (no job) after a request the app never saw confirmed: kept, shown as taking longer, checked on', async () => {
    await pending('claiming');
    expect(await check({registration: async () => 'absent', attestationStatus: serverSays(null)}, NOW + 3 * 60000)).toBe('claiming');
    const id = await readValuId(HASH);
    expect(id).toMatchObject({status: 'claiming', server: 'none'});
    expect(valuIdNeedsCheck(id)).toBe(true);
  });

  it('committed: still registering, the server state is kept', async () => {
    await pending('registering');
    expect(await check({registration: async () => 'absent', attestationStatus: serverSays('committed')})).toBe('registering');
    expect(await readValuId(HASH)).toMatchObject({status: 'registering', server: 'committed'});
  });

  it('registered on the server: the chain decides', async () => {
    await pending('registering');
    expect(await check({registration: async () => 'absent', attestationStatus: serverSays('registered')})).toBe('registering');
    expect(await readValuId(HASH)).toMatchObject({status: 'registering', server: 'registered'});
    const link = jest.fn(async () => {});
    expect(await check({registration: async () => 'registered', link, refreshWallet: async () => {}}, NOW + 47 * 60000)).toBe('registered');
    expect(link).toHaveBeenCalled();
  });

  it('a failed read or another answer changes nothing', async () => {
    await pending('registering', {server: 'committed'});
    const broken = jest.fn(async () => {
      throw new Error('offline');
    });
    expect(await check({registration: async () => 'absent', attestationStatus: broken})).toBe('registering');
    expect(await readValuId(HASH)).toMatchObject({status: 'registering', server: 'committed'});
    expect(await readProvisioning(null, {attestationStatus: async () => ({reply: {success: false, error: 'x'}})})).toBeUndefined();
    expect(await readProvisioning(null, {attestationStatus: async () => ({reply: {success: true, data: {identity: {provisioning: 'odd'}}}})})).toBeUndefined();
    expect(await readProvisioning(null, {attestationStatus: async () => ({reply: {success: true, data: {status: 'x'}}})})).toBeUndefined();
    expect(await readProvisioning(null, {attestationStatus: async () => ({reply: {success: true, data: {identity: {provisioning: {status: 'failed'}}}}})})).toBe('failed');
  });

  it('read at most every SERVER_READ_MS, and not when the chain has the ID', async () => {
    await pending('registering');
    const attestationStatus = serverSays('committed');
    await check({registration: async () => 'absent', attestationStatus}, NOW + 60000);
    await check({registration: async () => 'absent', attestationStatus}, NOW + 60000 + SERVER_READ_MS - 1);
    expect(attestationStatus).toHaveBeenCalledTimes(1);
    await check({registration: async () => 'absent', attestationStatus}, NOW + 60000 + SERVER_READ_MS);
    expect(attestationStatus).toHaveBeenCalledTimes(2);
    // A chain that has the ID: no read.
    resetServerReads();
    const link = jest.fn(async () => {});
    const none = serverSays('failed');
    expect(await check({registration: async () => 'registered', link, refreshWallet: async () => {}, attestationStatus: none})).toBe('registered');
    expect(none).not.toHaveBeenCalled();
  });
});
