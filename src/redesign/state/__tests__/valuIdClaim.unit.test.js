// The free ValuID after Create your Valu ID (Max's review 2026-12-15; Astra finding 5): the claim
// runs at Creating in the background and keeps its result in the ID record (never in the look, so
// a save of the name or photo cannot drop it); an ID left at "Registering" is checked on the chain
// until it is registered or failed.
jest.mock('../../credentials/freeValuId', () => ({
  checkFreeId: jest.fn(),
  claimFreeValuId: jest.fn(),
  isIdRegistered: jest.fn(),
  freeIdFqn: label => `${label}.valuid@`,
  freeIdAddress: label => `iDerived-${label}`,
}));
jest.mock('../../../actions/actions/updates/sessionRequests', () => ({captureSessionScope: () => ({accountHash: 'ab12cd34ef56'})}));

import AsyncStorage from '@react-native-async-storage/async-storage';
import {PENDING_LIMIT_MS, recheckValuId, startValuIdClaim} from '../valuIdClaim';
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
    const isRegistered = jest.fn();
    expect(await recheckValuId({getState}, {isRegistered})).toBe('claiming');
    expect(isRegistered).not.toHaveBeenCalled();
    release();
    expect(await run).toBe('registering');
    expect(check).toHaveBeenCalledWith('bob_stones_4821');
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

  it('a profile change during the claim leaves it "claiming": the chain decides', async () => {
    const claim = jest.fn().mockRejectedValue(Object.assign(new Error('changed'), {code: 'SESSION_CHANGED'}));
    expect(await startValuIdClaim('bob_4821', {getState}, {check: jest.fn(), claim})).toBe('claiming');
    expect((await readValuId(HASH)).status).toBe('claiming');
  });

  it('re-check: a registering ID becomes registered when the chain has it (also one left "claiming" by a closed app)', async () => {
    await writeValuId(HASH, {fqn: 'bob_4821.valuid@', label: 'bob_4821', identityAddress: 'iDerived-bob_4821', network: 'VRSCTEST', status: 'claiming', claimedAt: NOW});
    const isRegistered = jest.fn().mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    expect(await recheckValuId({getState, now: () => NOW + 1000}, {isRegistered})).toBe('claiming');
    expect(await recheckValuId({getState, now: () => NOW + 60000}, {isRegistered})).toBe('registered');
    expect(isRegistered).toHaveBeenCalledWith(expect.objectContaining({identityAddress: 'iDerived-bob_4821'}), 'RBob');
    expect((await readValuId(HASH)).status).toBe('registered');
    // Registered: no more chain checks.
    expect(await recheckValuId({getState}, {isRegistered})).toBe('registered');
    expect(isRegistered).toHaveBeenCalledTimes(2);
  });

  it('re-check: a pending ID that the chain never shows is failed after the time limit, and no longer shown', async () => {
    await writeValuId(HASH, {fqn: 'bob_4821.valuid@', label: 'bob_4821', identityAddress: 'iX', network: 'VRSCTEST', status: 'registering', claimedAt: NOW});
    const isRegistered = jest.fn().mockResolvedValue(false);
    expect(await recheckValuId({getState, now: () => NOW + PENDING_LIMIT_MS - 1}, {isRegistered})).toBe('registering');
    expect(await recheckValuId({getState, now: () => NOW + PENDING_LIMIT_MS + 1}, {isRegistered})).toBe('failed');
    expect(profileShown(state.authentication.activeAccount, await readProfileLook(HASH)).valuId).toBeNull();
  });

  it('the profile name is separate from the ID: saving the look never drops or changes the ID', async () => {
    await writeValuId(HASH, {fqn: 'bob_4821.valuid@', label: 'bob_4821', identityAddress: 'iX', network: 'VRSCTEST', status: 'registering'});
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
      JSON.stringify({name: 'Old', valuId: {fqn: 'old_1234.valuid@', identityAddress: 'iOld', network: 'VRSCTEST', status: 'registering'}}),
    );
    expect((await readProfileLook(HASH)).valuId.fqn).toBe('old_1234.valuid@');
    await saveProfileLook(HASH, {name: 'New', icon: null, photo: null});
    resetProfileLookCache();
    expect(await readProfileLook(HASH)).toMatchObject({name: 'New', valuId: {fqn: 'old_1234.valuid@'}});
  });
});
