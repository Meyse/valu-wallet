// Done status rows on Home (Max, 2026-12-16): a close button only on success rows (Valu ID ready)
// and on "Verify your identity" (= "Not now"); auto-clear of the ready row once shown on Home
// (stored at the first showing, kept for that visit); the record in Activity and on Profile.
import RNFS from 'react-native-fs';
import {IDENTITY} from '../proofOfPersonhoodStatus';
import {identityRowFor, identityStatusText} from '../identityRow';
import {ROW_CLOSE, rowCloseHint, rowCloseLabel} from '../rowClose';
import {
  VALU_ID_OFFER_ROW,
  VALU_ID_ROW,
  homeValuIdRow,
  markValuIdSeen,
  valuIdActivityRow,
  valuIdRowFor,
  valuIdToMarkSeen,
} from '../valuIdRow';
import {markValuIdRegistered, readProfileLook, resetProfileLookCache, valuIdOf, writeValuId} from '../../state/profileLook';
import {
  clearIdentityRecord,
  lastIdentityState,
  noteIdentityState,
  resetIdentityHidden,
} from '../../state/identityState';

const NOW = Date.UTC(2026, 11, 16, 10, 0, 0);
const FQN = 'bob_stones_4821.valuid@';
const id = (status, extra = {}) => ({fqn: FQN, label: 'bob_stones_4821', identityAddress: 'iAddr', status, claimedAt: NOW - 2 * 60000, server: null, seen: false, ...extra});
const lookOf = valuId => ({valuId, idOffer: false});

describe('close button: success rows and "Verify your identity" only', () => {
  it('Valu ID ready: dismiss', () => {
    expect(valuIdRowFor(id('registered'), NOW).close).toBe(ROW_CLOSE.DISMISS);
  });
  it('Valu ID in progress, failed, not available, offer: no close', () => {
    for (const row of [
      valuIdRowFor(id('registering'), NOW),
      valuIdRowFor(id('claiming', {server: 'none'}), NOW),
      valuIdRowFor(id('failed'), NOW),
      valuIdRowFor(id('refused', {refusal: 'unavailable'}), NOW),
      valuIdRowFor(id('refused', {refusal: 'other'}), NOW),
      VALU_ID_OFFER_ROW,
    ]) {
      expect(row.close).toBeUndefined();
    }
  });
  it('identity: "Verify your identity" closes as "Not now"; every other state has no close', () => {
    expect(identityRowFor({state: IDENTITY.NOT_STARTED}).close).toBe(ROW_CLOSE.NOT_NOW);
    expect(identityRowFor({state: IDENTITY.NOT_STARTED}).sheet.quiet.action).toBe('hide');
    for (const state of [IDENTITY.STARTED, IDENTITY.IN_REVIEW, IDENTITY.ON_HOLD, IDENTITY.RETRY, IDENTITY.REJECTED, IDENTITY.APPROVED]) {
      expect(identityRowFor({state}).close).toBeUndefined();
    }
    expect(identityRowFor({state: IDENTITY.APPROVED, loadError: true}).close).toBeUndefined();
  });
  it('each close button has a name that says what it closes; "Not now" says it comes back', () => {
    const ready = valuIdRowFor(id('registered'), NOW);
    expect(rowCloseLabel(ready)).toBe('Dismiss, Your Valu ID is ready');
    expect(rowCloseHint(ready)).toBeUndefined();
    const verify = identityRowFor({state: IDENTITY.NOT_STARTED});
    expect(rowCloseLabel(verify)).toBe('Dismiss, Verify your identity');
    expect(rowCloseHint(verify)).toMatch(/next time you open the app/);
  });
});

describe('auto-clear of the ready row (seen = shown on Home once)', () => {
  it('a ready ID not shown yet: the row, to be stored as seen while Home has focus', () => {
    const valuId = id('registered');
    const row = homeValuIdRow(lookOf(valuId), NOW, null);
    expect(row.state).toBe(VALU_ID_ROW.READY);
    expect(valuIdToMarkSeen(row, valuId, true)).toBe(FQN);
    // Home not focused (another tab, a pushed screen): not shown, not stored.
    expect(valuIdToMarkSeen(row, valuId, false)).toBeNull();
  });
  it('stored as seen: the row stays for this visit (kept), and is gone on the next', () => {
    const valuId = id('registered', {seen: true});
    expect(homeValuIdRow(lookOf(valuId), NOW, FQN).state).toBe(VALU_ID_ROW.READY);
    expect(valuIdToMarkSeen(homeValuIdRow(lookOf(valuId), NOW, FQN), valuId, true)).toBeNull();
    // Next visit (kept cleared on blur), or closed: no row.
    expect(homeValuIdRow(lookOf(valuId), NOW, null)).toBeNull();
    // A kept ID of another name never brings a row back.
    expect(homeValuIdRow(lookOf(valuId), NOW, 'other.valuid@')).toBeNull();
  });
  it('kept never changes the other states', () => {
    expect(homeValuIdRow(lookOf(id('registering')), NOW, FQN).state).toBe(VALU_ID_ROW.REGISTERING);
    expect(homeValuIdRow(lookOf(id('failed')), NOW, FQN).state).toBe(VALU_ID_ROW.FAILED);
    expect(homeValuIdRow({valuId: null, idOffer: true}, NOW, FQN)).toBe(VALU_ID_OFFER_ROW);
    expect(valuIdToMarkSeen(homeValuIdRow(lookOf(id('failed')), NOW, null), id('failed'), true)).toBeNull();
  });
  it('markValuIdSeen: only this registered ID, only once', () => {
    expect(markValuIdSeen(FQN)(valuIdOf(id('registered')))).toMatchObject({seen: true, fqn: FQN});
    expect(markValuIdSeen(FQN)(valuIdOf(id('registered', {seen: true})))).toBeUndefined();
    expect(markValuIdSeen(FQN)(valuIdOf(id('registering')))).toBeUndefined();
    expect(markValuIdSeen('other.valuid@')(valuIdOf(id('registered')))).toBeUndefined();
    expect(markValuIdSeen(FQN)(null)).toBeUndefined();
  });
});

describe('stored: seen and the ready time', () => {
  const HASH = 'ab12cd34ef56';
  beforeEach(async () => {
    await require('@react-native-async-storage/async-storage').clear();
    resetProfileLookCache();
    RNFS.DocumentDirectoryPath = '/docs';
    RNFS.exists.mockResolvedValue(false);
  });
  it('registered: the ready time is stored once; seen survives a new app start', async () => {
    await writeValuId(HASH, id('registering'));
    const before = Date.now();
    await markValuIdRegistered(HASH, 'iAddr');
    let look = await readProfileLook(HASH);
    expect(look.valuId.status).toBe('registered');
    expect(look.valuId.readyAt).toBeGreaterThanOrEqual(before);
    const readyAt = look.valuId.readyAt;
    // Linked later: the ready time stays.
    await markValuIdRegistered(HASH, 'iAddr', {linked: true});
    look = await readProfileLook(HASH);
    expect(look.valuId.readyAt).toBe(readyAt);
    expect(homeValuIdRow(look, NOW, null).state).toBe(VALU_ID_ROW.READY);
    // Shown once on Home: stored as seen. A new app start: no row.
    await writeValuId(HASH, markValuIdSeen(FQN));
    resetProfileLookCache();
    look = await readProfileLook(HASH);
    expect(look.valuId.seen).toBe(true);
    expect(homeValuIdRow(look, NOW, null)).toBeNull();
    // The record stays in Activity.
    expect(valuIdActivityRow(look.valuId)).toEqual({key: 'valuId', title: 'Valu ID ready', body: FQN, at: readyAt, avatar: 'valuId'});
  });
  it('an ID registered by an earlier build (no ready time): a later link keeps none, Activity uses the claim time', async () => {
    const claimedAt = NOW - 5 * 86400000;
    await writeValuId(HASH, id('registered', {claimedAt}));
    await markValuIdRegistered(HASH, 'iAddr', {linked: true});
    const look = await readProfileLook(HASH);
    expect(look.valuId.linked).toBe(true);
    expect(look.valuId.readyAt).toBeNull();
    expect(valuIdActivityRow(look.valuId).at).toBe(claimedAt);
  });
  it('a pending ID has no ready time', () => {
    expect(valuIdOf(id('registering', {readyAt: NOW})).readyAt).toBeNull();
  });
});

describe('Activity: "Valu ID ready"', () => {
  it('a registered ID: the row with the ID, at the ready time (else the claim time)', () => {
    expect(valuIdActivityRow(valuIdOf(id('registered', {readyAt: NOW})))).toMatchObject({title: 'Valu ID ready', body: FQN, at: NOW});
    expect(valuIdActivityRow(valuIdOf(id('registered')))).toMatchObject({at: NOW - 2 * 60000});
    expect(valuIdActivityRow(valuIdOf(id('registered', {seen: true})))).not.toBeNull();
  });
  it('no row before it is ready, after a failure, or without any time', () => {
    expect(valuIdActivityRow(valuIdOf(id('registering')))).toBeNull();
    expect(valuIdActivityRow(valuIdOf(id('failed')))).toBeNull();
    expect(valuIdActivityRow(valuIdOf(id('registered', {claimedAt: null})))).toBeNull();
    expect(valuIdActivityRow(null)).toBeNull();
  });
});

describe('Profile: identity check status line', () => {
  beforeEach(() => resetIdentityHidden());
  it('one short text per state; nothing before a read', () => {
    expect(identityStatusText(IDENTITY.NOT_STARTED)).toBe('Not started');
    expect(identityStatusText(IDENTITY.STARTED)).toBe('Not finished');
    expect(identityStatusText(IDENTITY.IN_REVIEW)).toBe('In review');
    expect(identityStatusText(IDENTITY.ON_HOLD)).toBe('In review');
    expect(identityStatusText(IDENTITY.RETRY)).toBe('Check again');
    expect(identityStatusText(IDENTITY.REJECTED)).toBe('Not verified');
    expect(identityStatusText(IDENTITY.APPROVED)).toBe('Verified');
    expect(identityStatusText(IDENTITY.PROOF_READY)).toBe('Verified');
    expect(identityStatusText(IDENTITY.DONE)).toBe('Verified');
    expect(identityStatusText(null)).toBeNull();
  });
  it('the last state per profile, for this app run; gone with the profile and at a new start', async () => {
    expect(lastIdentityState('a1')).toBeNull();
    noteIdentityState('a1', IDENTITY.IN_REVIEW);
    noteIdentityState('b2', IDENTITY.DONE);
    noteIdentityState(null, IDENTITY.DONE);
    expect(lastIdentityState('a1')).toBe(IDENTITY.IN_REVIEW);
    expect(lastIdentityState('b2')).toBe(IDENTITY.DONE);
    await clearIdentityRecord('a1');
    expect(lastIdentityState('a1')).toBeNull();
    resetIdentityHidden();
    expect(lastIdentityState('b2')).toBeNull();
  });
});
