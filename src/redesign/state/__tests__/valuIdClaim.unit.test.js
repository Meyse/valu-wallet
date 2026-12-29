// The free ValuID after Create your Valu ID (Max's review 2026-12-15; Astra finding 5): the claim
// runs at Creating in the background and keeps its result in the ID record (never in the look, so
// a save of the name or photo cannot drop it); an ID left at "Registering" is checked on the chain
// until it is registered or failed.
let mockCurrent = true;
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
// No Valu request in these tests: the server's job is not read (valuIdServerJob.unit.test.js).
jest.mock('../../../utils/services/ValuProvider', () => ({checkAttestationStatus: jest.fn(() => Promise.reject(new Error('offline')))}));
jest.mock('../../../actions/actions/updates/sessionRequests', () => ({
  captureSessionScope: () => ({sessionScoped: true, accountHash: 'ab12cd34ef56', sessionEpoch: 1}),
  sessionScopeIsCurrent: () => mockCurrent,
}));

import AsyncStorage from '@react-native-async-storage/async-storage';
import {PENDING_LIMIT_MS, RECHECK_MAX_MS, RECHECK_MS, recheckDelay, recheckValuId, startValuIdClaim} from '../valuIdClaim';
import {readProfileLook, readValuId, resetProfileLookCache, saveProfileLook, writeValuId} from '../profileLook';
import {profileShown} from '../../accounts/accountList';

const HASH = 'ab12cd34ef56';
const state = {
  authentication: {
    activeAccount: {id: 'Bob Stones', accountHash: HASH, testnetOverrides: {VRSC: 'VRSCTEST'}, keys: {VRSCTEST: {vrpc: {addresses: ['RBob']}}}},
  },
};
const getState = () => state;
const NOW = 1_800_000_000_000;

describe('free ValuID claim at Creating and the chain re-check', () => {
  beforeEach(async () => {
    await AsyncStorage.clear();
    resetProfileLookCache();
    mockCurrent = true;
    jest.restoreAllMocks();
  });

  it('claims in the background: "claiming" at once with the derived address, then "registering"', async () => {
    let release;
    const claim = jest.fn(
      label => new Promise(r => (release = () => r({fqn: `${label}.valuid@`, label, identityAddress: 'iServer', network: 'VRSCTEST'}))),
    );
    const check = jest.fn().mockResolvedValue(undefined);
    const run = startValuIdClaim('bob_stones_4821', {getState, now: () => NOW}, {check, claim});
    await new Promise(r => setTimeout(r, 0));
    expect(await readValuId(HASH)).toMatchObject({status: 'claiming', identityAddress: 'iDerived-bob_stones_4821', network: 'VRSCTEST', claimedAt: NOW});
    // While the claim runs the chain check waits for it.
    const registration = jest.fn();
    expect(await recheckValuId({getState}, {registration})).toBe('claiming');
    expect(registration).not.toHaveBeenCalled();
    release();
    expect(await run).toBe('registering');
    // The signed check is bound to the claim's profile and session.
    expect(check).toHaveBeenCalledWith('bob_stones_4821', {}, expect.objectContaining({valuSessionScope: expect.objectContaining({accountHash: HASH}), valuGuard: expect.any(Function)}));
    expect(await readValuId(HASH)).toMatchObject({fqn: 'bob_stones_4821.valuid@', identityAddress: 'iServer', status: 'registering'});
  });

  it('a refused claim is kept as refused with its reason (Customize your profile offers another name), and the ID is not shown', async () => {
    const check = jest.fn().mockRejectedValue(Object.assign(new Error('x'), {refusal: 'unavailable'}));
    expect(await startValuIdClaim('taken_4821', {getState, now: () => NOW}, {check, claim: jest.fn()})).toBe('refused');
    const id = await readValuId(HASH);
    expect(id).toMatchObject({status: 'refused', refusal: 'unavailable'});
    expect(profileShown(state.authentication.activeAccount, await readProfileLook(HASH)).valuId).toBeNull();
    // Another name may be claimed after a refusal.
    const claim = jest.fn().mockResolvedValue({fqn: 'other_1234.valuid@', label: 'other_1234', identityAddress: 'iOther', network: 'VRSCTEST'});
    expect(await startValuIdClaim('other_1234', {getState}, {check: jest.fn(), claim})).toBe('registering');
  });

  it('one ID per profile: no second claim while one is pending or registered', async () => {
    await writeValuId(HASH, {fqn: 'a_1234.valuid@', label: 'a_1234', identityAddress: 'iA', network: 'VRSCTEST', status: 'registering'});
    const claim = jest.fn();
    expect(await startValuIdClaim('b_1234', {getState}, {check: jest.fn(), claim})).toBeNull();
    expect(claim).not.toHaveBeenCalled();
  });

  it('a profile change or an unknown outcome after the request went out leaves it "claiming": the chain decides, no new claim', async () => {
    const changed = jest.fn(async (label, {onSend}) => {
      await onSend();
      throw Object.assign(new Error('changed'), {code: 'SESSION_CHANGED'});
    });
    expect(await startValuIdClaim('bob_4821', {getState}, {check: jest.fn(), claim: changed})).toBe('claiming');
    expect((await readValuId(HASH)).status).toBe('claiming');
    await AsyncStorage.clear();
    resetProfileLookCache();
    const lost = jest.fn(async (label, {onSend}) => {
      await onSend();
      throw Object.assign(new Error('timeout'), {refusal: 'offline', outcomeUnknown: true});
    });
    expect(await startValuIdClaim('bob_4821', {getState}, {check: jest.fn(), claim: lost})).toBe('claiming');
    expect((await readValuId(HASH)).status).toBe('claiming');
    const again = jest.fn();
    expect(await startValuIdClaim('other_4821', {getState}, {check: jest.fn(), claim: again})).toBeNull();
    expect(again).not.toHaveBeenCalled();
  });

  it('a result that does not save after the server accepted stays "claiming", never refused', async () => {
    const claim = jest.fn(async (label, {onSend}) => {
      await onSend();
      jest.spyOn(AsyncStorage, 'setItem').mockRejectedValueOnce(new Error('disk full'));
      return {fqn: `${label}.valuid@`, label, identityAddress: 'iDerived-bob_4821', network: 'VRSCTEST'};
    });
    expect(await startValuIdClaim('bob_4821', {getState}, {check: jest.fn(), claim})).toBe('claiming');
    expect((await readValuId(HASH)).status).toBe('claiming');
  });

  it('a profile change before the check sends nothing and refuses; a storage that does not read starts nothing', async () => {
    mockCurrent = false;
    const check = jest.fn();
    expect(await startValuIdClaim('bob_4821', {getState}, {check, claim: jest.fn()})).toBe('refused');
    expect(check).not.toHaveBeenCalled();
    mockCurrent = true;
    await AsyncStorage.clear();
    resetProfileLookCache();
    jest.spyOn(AsyncStorage, 'getItem').mockRejectedValueOnce(new Error('read failed'));
    const claim = jest.fn();
    expect(await startValuIdClaim('bob_4821', {getState}, {check: jest.fn(), claim})).toBeNull();
    expect(claim).not.toHaveBeenCalled();
    expect(await readValuId(HASH)).toBeNull();
  });

  it('re-check: a registering ID becomes registered when the chain has it (also one left "claiming" by a closed app)', async () => {
    await writeValuId(HASH, {fqn: 'bob_4821.valuid@', label: 'bob_4821', identityAddress: 'iDerived-bob_4821', network: 'VRSCTEST', status: 'claiming', claimedAt: NOW});
    const registration = jest.fn().mockResolvedValueOnce('absent').mockResolvedValueOnce('registered');
    const link = jest.fn().mockResolvedValue(undefined);
    expect(await recheckValuId({getState, now: () => NOW + 1000}, {registration, link})).toBe('claiming');
    expect(await recheckValuId({getState, now: () => NOW + 60000}, {registration, link, readService: async () => ({}), refreshWallet: async () => {}})).toBe('registered');
    expect(registration).toHaveBeenCalledWith(expect.objectContaining({identityAddress: 'iDerived-bob_4821'}), 'RBob');
    expect((await readValuId(HASH)).status).toBe('registered');
    // Registered and linked: no more chain checks.
    expect(await recheckValuId({getState}, {registration, link})).toBe('registered');
    expect(registration).toHaveBeenCalledTimes(2);
  });

  // Auto-link (Max 2026-12-15): the registered ID becomes one of the profile's VerusIDs, no tap.
  it('auto-link: registered -> linked once with the old Link step, its pending entry and notification removed', async () => {
    await writeValuId(HASH, {fqn: 'bob_4821.valuid@', label: 'bob_4821', identityAddress: 'iDerived-bob_4821', network: 'VRSCTEST', status: 'registering', claimedAt: NOW});
    const link = jest.fn().mockResolvedValue(undefined);
    const deletePending = jest.fn().mockResolvedValue(undefined);
    const removeNotification = jest.fn();
    const readService = async () => ({pending_ids: {VRSCTEST: {'iDerived-bob_4821': {notificationUid: 77}}}});
    const deps = {registration: async () => 'registered', link, deletePending, removeNotification, readService, updatePending: async () => {}, refreshWallet: async () => {}};
    expect(await recheckValuId({getState, now: () => NOW + 1000}, deps)).toBe('registered');
    expect(link).toHaveBeenCalledTimes(1);
    expect(link).toHaveBeenCalledWith('iDerived-bob_4821', 'bob_4821.valuid@', 'VRSCTEST', {sessionScope: expect.objectContaining({accountHash: HASH})});
    expect(deletePending).toHaveBeenCalledWith('iDerived-bob_4821', 'VRSCTEST', expect.anything());
    expect(removeNotification).toHaveBeenCalledWith(77);
    expect(await readValuId(HASH)).toMatchObject({status: 'registered', linked: true});
    // Once: later checks (Home, Profile) do not link again.
    expect(await recheckValuId({getState, now: () => NOW + 2000}, deps)).toBe('registered');
    expect(link).toHaveBeenCalledTimes(1);
  });

  it('auto-link: not registered, or registered to another owner (the chain says absent) -> not linked', async () => {
    await writeValuId(HASH, {fqn: 'bob_4821.valuid@', label: 'bob_4821', identityAddress: 'iDerived-bob_4821', network: 'VRSCTEST', status: 'registering', claimedAt: NOW});
    const link = jest.fn();
    expect(await recheckValuId({getState, now: () => NOW + 1000}, {registration: async () => 'unknown', link})).toBe('registering');
    expect(await recheckValuId({getState, now: () => NOW + 1000}, {registration: async () => 'absent', link})).toBe('registering');
    expect(link).not.toHaveBeenCalled();
    // The real chain check: an ID at that address whose primary address is another key is "absent".
    const {idRegistration} = jest.requireActual('../../credentials/freeValuId');
    const other = {
      findCoin: () => ({system_id: 'iSystem'}),
      getIdentity: async () => ({result: {status: 'active', identity: {name: 'bob_4821', identityaddress: 'iDerived-bob_4821', parent: 'iBAkjbAzw9ruR4nRbud9UGzrPftmkpU4GQ', minimumsignatures: 1, primaryaddresses: ['RSomeoneElse']}}}),
    };
    const registration = (id, owner) => idRegistration(id, owner, other);
    expect(await recheckValuId({getState, now: () => NOW + 1000}, {registration, link})).toBe('registering');
    expect(link).not.toHaveBeenCalled();
  });

  it('auto-link: a link that fails keeps the ID registered and tries again at the next check', async () => {
    await writeValuId(HASH, {fqn: 'bob_4821.valuid@', label: 'bob_4821', identityAddress: 'iDerived-bob_4821', network: 'VRSCTEST', status: 'registering', claimedAt: NOW});
    const link = jest.fn().mockRejectedValueOnce(new Error('storage')).mockResolvedValue(undefined);
    const deps = {registration: async () => 'registered', link, readService: async () => ({}), updatePending: async () => {}, deletePending: async () => {}, refreshWallet: async () => {}};
    expect(await recheckValuId({getState, now: () => NOW}, deps)).toBe('registered');
    expect(await readValuId(HASH)).toMatchObject({status: 'registered', linked: false});
    expect(await recheckValuId({getState, now: () => NOW}, deps)).toBe('registered');
    expect(link).toHaveBeenCalledTimes(2);
    expect(await readValuId(HASH)).toMatchObject({status: 'registered', linked: true});
  });

  it('auto-link: an ID that a connected app uses as storage is not linked, and is tried again at the next check', async () => {
    await writeValuId(HASH, {fqn: 'bob_4821.valuid@', label: 'bob_4821', identityAddress: 'iDerived-bob_4821', network: 'VRSCTEST', status: 'registering', claimedAt: NOW});
    // linkVerusId answers false: nothing was linked.
    const link = jest.fn().mockResolvedValueOnce(false).mockResolvedValue(true);
    const refreshWallet = jest.fn(async () => {});
    const deps = {registration: async () => 'registered', link, readService: async () => ({}), updatePending: async () => {}, deletePending: async () => {}, refreshWallet};
    expect(await recheckValuId({getState, now: () => NOW}, deps)).toBe('registered');
    expect(await readValuId(HASH)).toMatchObject({status: 'registered', linked: false});
    expect(refreshWallet).not.toHaveBeenCalled();
    expect(await recheckValuId({getState, now: () => NOW}, deps)).toBe('registered');
    expect(await readValuId(HASH)).toMatchObject({status: 'registered', linked: true});
  });

  it('re-check: only a conclusive "absent" after the time limit fails an unconfirmed claim; no answer (offline) or no key never does', async () => {
    await writeValuId(HASH, {fqn: 'bob_4821.valuid@', label: 'bob_4821', identityAddress: 'iDerived-bob_4821', network: 'VRSCTEST', status: 'claiming', claimedAt: NOW, sent: true});
    const late = () => NOW + PENDING_LIMIT_MS + 1;
    expect(await recheckValuId({getState, now: () => NOW + PENDING_LIMIT_MS - 1}, {registration: async () => 'absent'})).toBe('claiming');
    expect(await recheckValuId({getState, now: late}, {registration: async () => 'unknown'})).toBe('claiming');
    const noKey = () => ({authentication: {activeAccount: {...state.authentication.activeAccount, keys: {}}}});
    expect(await recheckValuId({getState: noKey, now: late}, {registration: async () => 'absent'})).toBe('claiming');
    expect(await recheckValuId({getState, now: late}, {registration: async () => 'absent'})).toBe('failed');
    expect(profileShown(state.authentication.activeAccount, await readProfileLook(HASH)).valuId).toBeNull();
  });

  it('re-check: a pending ID of round 1 (no claim time) gets one at its first check, so it can expire', async () => {
    await writeValuId(HASH, {fqn: 'old_1234.valuid@', label: 'old_1234', identityAddress: 'iDerived-old_1234', network: 'VRSCTEST', status: 'claiming'});
    expect(await recheckValuId({getState, now: () => NOW}, {registration: async () => 'absent'})).toBe('claiming');
    expect((await readValuId(HASH)).claimedAt).toBe(NOW);
    expect(await recheckValuId({getState, now: () => NOW + PENDING_LIMIT_MS + 1}, {registration: async () => 'absent'})).toBe('failed');
  });

  // Codex re-review of 216b79a3, findings 5, 7, 8, 9 and 10.
  it('finding 5: a server-confirmed "registering" claim never expires; its checks back off', async () => {
    await writeValuId(HASH, {fqn: 'bob_4821.valuid@', label: 'bob_4821', identityAddress: 'iDerived-bob_4821', network: 'VRSCTEST', status: 'registering', claimedAt: NOW, sent: true});
    const registration = jest.fn(async () => 'absent');
    expect(await recheckValuId({getState, now: () => NOW + 10 * PENDING_LIMIT_MS}, {registration})).toBe('registering');
    expect(registration).toHaveBeenCalledTimes(1);
    expect((await readValuId(HASH)).status).toBe('registering');
    expect(recheckDelay({claimedAt: NOW}, NOW + 1000)).toBe(RECHECK_MS);
    expect(recheckDelay({claimedAt: NOW}, NOW + 2 * 3600000)).toBe(4 * RECHECK_MS);
    expect(recheckDelay({claimedAt: NOW}, NOW + 10 * PENDING_LIMIT_MS)).toBe(RECHECK_MAX_MS);
  });

  it('finding 7: linked but the pending entry did not delete -> cleanup kept and done at the next check, no second link', async () => {
    await writeValuId(HASH, {fqn: 'bob_4821.valuid@', label: 'bob_4821', identityAddress: 'iDerived-bob_4821', network: 'VRSCTEST', status: 'registering', claimedAt: NOW});
    const link = jest.fn().mockResolvedValue(undefined);
    const deletePending = jest.fn().mockRejectedValueOnce(new Error('storage')).mockResolvedValue(undefined);
    const registration = jest.fn(async () => 'registered');
    const deps = {registration, link, deletePending, readService: async () => ({}), updatePending: async () => {}, refreshWallet: async () => {}};
    expect(await recheckValuId({getState, now: () => NOW}, deps)).toBe('registered');
    expect(await readValuId(HASH)).toMatchObject({status: 'registered', linked: true, cleanup: true});
    expect(await recheckValuId({getState, now: () => NOW}, deps)).toBe('registered');
    expect(deletePending).toHaveBeenCalledTimes(2);
    expect(link).toHaveBeenCalledTimes(1);
    expect(registration).toHaveBeenCalledTimes(1);
    expect(await readValuId(HASH)).toMatchObject({status: 'registered', linked: true, cleanup: false});
  });

  it('finding 8: after the auto-link the VerusID wallet is refreshed as the old Link step does; a failed refresh is done again', async () => {
    await writeValuId(HASH, {fqn: 'bob_4821.valuid@', label: 'bob_4821', identityAddress: 'iDerived-bob_4821', network: 'VRSCTEST', status: 'registering', claimedAt: NOW});
    const refreshWallet = jest.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue(undefined);
    const deps = {registration: async () => 'registered', link: async () => {}, deletePending: async () => {}, readService: async () => ({}), updatePending: async () => {}, refreshWallet};
    await recheckValuId({getState, now: () => NOW}, deps);
    expect(refreshWallet).toHaveBeenCalledWith('VRSCTEST', {sessionScope: expect.objectContaining({accountHash: HASH})});
    expect((await readValuId(HASH)).cleanup).toBe(true);
    await recheckValuId({getState, now: () => NOW}, deps);
    expect(refreshWallet).toHaveBeenCalledTimes(2);
    expect((await readValuId(HASH)).cleanup).toBe(false);
  });

  it('finding 9: a claim stopped before its request went out (wallet locked while signing) is retryable, not Registering', async () => {
    const locked = jest.fn().mockRejectedValue(Object.assign(new Error('changed'), {code: 'SESSION_CHANGED'}));
    expect(await startValuIdClaim('bob_4821', {getState}, {check: jest.fn(), claim: locked})).toBe('refused');
    expect(await readValuId(HASH)).toMatchObject({status: 'refused', refusal: 'failed'});
    // Another claim may start.
    const claim = jest.fn(async (label, {onSend}) => {
      await onSend();
      return {fqn: `${label}.valuid@`, label, identityAddress: 'iDerived-bob_4821', network: 'VRSCTEST'};
    });
    expect(await startValuIdClaim('bob_4821', {getState}, {check: jest.fn(), claim})).toBe('registering');
    // A record left by a closed app before the request went out: made retryable at the next check.
    await writeValuId(HASH, {fqn: 'c_1234.valuid@', label: 'c_1234', identityAddress: 'iC', network: 'VRSCTEST', status: 'claiming', claimedAt: NOW, sent: false});
    const registration = jest.fn();
    expect(await recheckValuId({getState, now: () => NOW}, {registration})).toBe('refused');
    expect(registration).not.toHaveBeenCalled();
    expect(await readValuId(HASH)).toMatchObject({status: 'refused', refusal: 'failed'});
  });

  it('finding 10: two checks at the same time link once', async () => {
    await writeValuId(HASH, {fqn: 'bob_4821.valuid@', label: 'bob_4821', identityAddress: 'iDerived-bob_4821', network: 'VRSCTEST', status: 'registering', claimedAt: NOW});
    const link = jest.fn().mockResolvedValue(undefined);
    const deps = {registration: async () => 'registered', link, deletePending: async () => {}, readService: async () => ({}), updatePending: async () => {}, refreshWallet: async () => {}};
    const both = await Promise.all([recheckValuId({getState, now: () => NOW}, deps), recheckValuId({getState, now: () => NOW}, deps)]);
    expect(both).toEqual(['registered', 'registered']);
    expect(link).toHaveBeenCalledTimes(1);
  });

  // Codex re-review of ec5ee369.
  it('a claim stopped before its request left (notSent) is retryable even after the sent mark', async () => {
    const stopped = jest.fn(async (label, {onSend}) => {
      await onSend();
      throw Object.assign(new Error('changed'), {code: 'SESSION_CHANGED', notSent: true});
    });
    expect(await startValuIdClaim('bob_4821', {getState}, {check: jest.fn(), claim: stopped})).toBe('refused');
    expect(await readValuId(HASH)).toMatchObject({status: 'refused', refusal: 'failed'});
  });

  it('after a restart an unsent "claiming" record does not block a new claim', async () => {
    await writeValuId(HASH, {fqn: 'c_1234.valuid@', label: 'c_1234', identityAddress: 'iDerived-c_1234', network: 'VRSCTEST', status: 'claiming', claimedAt: NOW, sent: false});
    const claim = jest.fn(async (label, {onSend}) => {
      await onSend();
      return {fqn: `${label}.valuid@`, label, identityAddress: `iDerived-${label}`, network: 'VRSCTEST'};
    });
    expect(await startValuIdClaim('d_1234', {getState}, {check: jest.fn(), claim})).toBe('registering');
    expect(await readValuId(HASH)).toMatchObject({label: 'd_1234', status: 'registering'});
  });

  it('a pending record with an address that is not the label\'s own is tracked at the derived address, unconfirmed', async () => {
    await writeValuId(HASH, {fqn: 'bob_4821.valuid@', label: 'bob_4821', identityAddress: 'iServerNamed', network: 'VRSCTEST', status: 'registering', claimedAt: NOW});
    const registration = jest.fn(async () => 'unknown');
    expect(await recheckValuId({getState, now: () => NOW}, {registration})).toBe('claiming');
    expect(registration).toHaveBeenCalledWith(expect.objectContaining({identityAddress: 'iDerived-bob_4821'}), 'RBob');
    expect(await readValuId(HASH)).toMatchObject({identityAddress: 'iDerived-bob_4821', status: 'claiming', sent: true});
  });

  it('a job the service failed (verified, on the pending entry) and that the chain does not have is failed, so a retry is offered', async () => {
    await writeValuId(HASH, {fqn: 'bob_4821.valuid@', label: 'bob_4821', identityAddress: 'iDerived-bob_4821', network: 'VRSCTEST', status: 'registering', claimedAt: NOW});
    const readService = async () => ({pending_ids: {VRSCTEST: {'iDerived-bob_4821': {status: 'NOTIFICATION_TYPE_VERUSID_FAILED'}}}});
    expect(await recheckValuId({getState, now: () => NOW + 1000}, {registration: async () => 'unknown', readService})).toBe('registering');
    expect(await recheckValuId({getState, now: () => NOW + 1000}, {registration: async () => 'absent', readService})).toBe('failed');
  });

  it('cleanup that fails still refreshes the wallet; the notification goes before the pending entry that holds its uid', async () => {
    await writeValuId(HASH, {fqn: 'bob_4821.valuid@', label: 'bob_4821', identityAddress: 'iDerived-bob_4821', network: 'VRSCTEST', status: 'registering', claimedAt: NOW});
    const order = [];
    const deps = {
      registration: async () => 'registered',
      link: async () => {},
      readService: async () => ({pending_ids: {VRSCTEST: {'iDerived-bob_4821': {notificationUid: 9}}}}),
      removeNotification: async () => order.push('notification'),
      deletePending: async () => order.push('delete'),
      updatePending: async () => Promise.reject(new Error('storage')),
      refreshWallet: jest.fn(async () => order.push('refresh')),
    };
    await recheckValuId({getState, now: () => NOW}, deps);
    expect(order).toEqual(['notification', 'delete', 'refresh']);
    expect((await readValuId(HASH)).cleanup).toBe(true);
  });

  it('a save of the look and an ID write at the same time: the cache and the storage agree', async () => {
    await writeValuId(HASH, {fqn: 'a_1234.valuid@', label: 'a_1234', identityAddress: 'iA', network: 'VRSCTEST', status: 'claiming'});
    await Promise.all([
      saveProfileLook(HASH, {name: 'Robert', icon: null, photo: null}),
      writeValuId(HASH, id => ({...id, status: 'refused', refusal: 'unavailable'})),
    ]);
    const cached = (await readProfileLook(HASH)).valuId.status;
    resetProfileLookCache();
    expect((await readProfileLook(HASH)).valuId.status).toBe(cached);
    expect(cached).toBe('refused');
  });

  it('the profile name is separate from the ID: saving the look never drops or changes the ID', async () => {
    await writeValuId(HASH, {fqn: 'bob_4821.valuid@', label: 'bob_4821', identityAddress: 'iDerived-bob_4821', network: 'VRSCTEST', status: 'registering'});
    await saveProfileLook(HASH, {name: 'Robert', icon: null, photo: null});
    const look = await readProfileLook(HASH);
    expect(look.name).toBe('Robert');
    expect(look.valuId).toMatchObject({fqn: 'bob_4821.valuid@', status: 'registering'});
    const shown = profileShown(state.authentication.activeAccount, look);
    expect(shown.name).toBe('Robert');
    expect(shown.valuId.fqn).toBe('bob_4821.valuid@');
  });

  it('a look record of round 1 with the ID inside keeps the ID after a save', async () => {
    await AsyncStorage.setItem(
      `valu.redesign.profile.${HASH}`,
      JSON.stringify({name: 'Old', valuId: {fqn: 'old_1234.valuid@', identityAddress: 'iDerived-old_1234', network: 'VRSCTEST', status: 'registering'}}),
    );
    expect((await readProfileLook(HASH)).valuId.fqn).toBe('old_1234.valuid@');
    await saveProfileLook(HASH, {name: 'New', icon: null, photo: null});
    resetProfileLookCache();
    expect(await readProfileLook(HASH)).toMatchObject({name: 'New', valuId: {fqn: 'old_1234.valuid@'}});
  });
});

// The server's transient failure of a claim (staging, measured 2026-12-18): the claim is tried
// again with the same label in this layer, the one path of Creating, "Choose another Valu ID" and
// the claim from Home. Expected values from the brief of 2026-12-18.
describe('free ValuID claim: the server\'s transient failure is tried again', () => {
  const transient = () => Object.assign(new Error('Your ID was not made.'), {refusal: 'failed', transient: true});
  const accepted = label => ({fqn: `${label}.valuid@`, label, identityAddress: `iDerived-${label}`, network: 'VRSCTEST'});
  // One try: the sent mark, then the reply of `outcomes` in order (an Error is thrown).
  const tries = outcomes =>
    jest.fn(async (label, {onSend}) => {
      await onSend();
      const o = outcomes.shift();
      if (o instanceof Error) throw o;
      return o;
    });
  let warn;
  beforeEach(async () => {
    await AsyncStorage.clear();
    resetProfileLookCache();
    mockCurrent = true;
    jest.restoreAllMocks();
    warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
  });
  afterEach(() => warn.mockRestore());

  it('a transient failure, then success: "registering" with the same label and ID address; "claiming" (unsent) during the wait', async () => {
    const seen = [];
    const claim = tries([transient(), accepted('bob_4821')]);
    const wait = jest.fn(async () => {
      seen.push(await readValuId(HASH));
      // No second claim and no chain check while the retry runs.
      expect(await startValuIdClaim('other_1234', {getState}, {check: jest.fn(), claim: jest.fn()})).toBeNull();
      expect(await recheckValuId({getState, now: () => NOW}, {registration: jest.fn()})).toBe('claiming');
    });
    expect(await startValuIdClaim('bob_4821', {getState, now: () => NOW}, {check: jest.fn(), claim, wait, random: () => 0})).toBe('registering');
    expect(claim).toHaveBeenCalledTimes(2);
    expect(claim.mock.calls.map(c => c[0])).toEqual(['bob_4821', 'bob_4821']);
    expect(claim.mock.calls[1][1].sessionScope).toEqual(claim.mock.calls[0][1].sessionScope);
    expect(wait).toHaveBeenCalledWith(1000);
    expect(seen[0]).toMatchObject({status: 'claiming', label: 'bob_4821', identityAddress: 'iDerived-bob_4821', sent: false});
    expect(await readValuId(HASH)).toMatchObject({status: 'registering', label: 'bob_4821', identityAddress: 'iDerived-bob_4821', sent: true});
  });

  it('a real refusal or an unknown outcome is not tried again', async () => {
    const wait = jest.fn(async () => {});
    const no = tries([Object.assign(new Error('taken'), {refusal: 'unavailable'}), accepted('bob_4821')]);
    expect(await startValuIdClaim('bob_4821', {getState}, {check: jest.fn(), claim: no, wait})).toBe('refused');
    expect(no).toHaveBeenCalledTimes(1);
    expect(await readValuId(HASH)).toMatchObject({status: 'refused', refusal: 'unavailable'});
    await AsyncStorage.clear();
    resetProfileLookCache();
    // Even marked transient, an unknown outcome is never sent again: the chain decides.
    const lost = tries([Object.assign(transient(), {outcomeUnknown: true}), accepted('bob_4821')]);
    expect(await startValuIdClaim('bob_4821', {getState}, {check: jest.fn(), claim: lost, wait})).toBe('claiming');
    expect(lost).toHaveBeenCalledTimes(1);
    expect(await readValuId(HASH)).toMatchObject({status: 'claiming', sent: true});
    expect(wait).not.toHaveBeenCalled();
  });

  it('three failed retries end in refused "failed", after waits of 1 s + random 0-4 s, 5 s and 15 s each + random 0-2 s', async () => {
    const claim = tries([transient(), transient(), transient(), transient(), accepted('bob_4821')]);
    const wait = jest.fn(async () => {});
    expect(await startValuIdClaim('bob_4821', {getState}, {check: jest.fn(), claim, wait, random: () => 0.25})).toBe('refused');
    expect(claim).toHaveBeenCalledTimes(4);
    expect(wait.mock.calls.map(c => c[0])).toEqual([2000, 5500, 15500]);
    expect(await readValuId(HASH)).toMatchObject({status: 'refused', refusal: 'failed'});
  });

  it('a profile change during a wait stops the retries: refused "failed", nothing more sent', async () => {
    const claim = tries([transient(), accepted('bob_4821')]);
    const wait = jest.fn(async () => {
      mockCurrent = false;
    });
    expect(await startValuIdClaim('bob_4821', {getState}, {check: jest.fn(), claim, wait})).toBe('refused');
    expect(claim).toHaveBeenCalledTimes(1);
    expect(await readValuId(HASH)).toMatchObject({status: 'refused', refusal: 'failed'});
  });

  it('an app closed during a wait: the next check makes the claim retryable (refused "failed"), never stuck at Making', async () => {
    // The record as the wait leaves it.
    let left;
    const claim = tries([transient(), accepted('bob_4821')]);
    const wait = jest.fn(async () => {
      left = await readValuId(HASH);
    });
    await startValuIdClaim('bob_4821', {getState, now: () => NOW}, {check: jest.fn(), claim, wait});
    await AsyncStorage.clear();
    resetProfileLookCache();
    await writeValuId(HASH, left);
    const registration = jest.fn();
    expect(await recheckValuId({getState, now: () => NOW}, {registration})).toBe('refused');
    expect(registration).not.toHaveBeenCalled();
    expect(await readValuId(HASH)).toMatchObject({status: 'refused', refusal: 'failed', label: 'bob_4821'});
    // And the same name can be claimed again.
    const again = tries([accepted('bob_4821')]);
    expect(await startValuIdClaim('bob_4821', {getState}, {check: jest.fn(), claim: again})).toBe('registering');
  });

  it('a sent mark that cannot be cleared before the wait: no retry, refused "failed" as before', async () => {
    const claim = jest.fn(async (label, {onSend}) => {
      await onSend();
      // The next write (the clear of the sent mark) fails.
      jest.spyOn(AsyncStorage, 'setItem').mockRejectedValueOnce(new Error('disk full'));
      throw transient();
    });
    const wait = jest.fn(async () => {});
    expect(await startValuIdClaim('bob_4821', {getState}, {check: jest.fn(), claim, wait})).toBe('refused');
    expect(claim).toHaveBeenCalledTimes(1);
    expect(wait).not.toHaveBeenCalled();
    expect(await readValuId(HASH)).toMatchObject({status: 'refused', refusal: 'failed'});
  });
});
