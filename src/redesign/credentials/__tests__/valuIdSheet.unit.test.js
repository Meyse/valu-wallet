// The tall Valu ID sheet (Max, 2026-12-18): what a tap on the Home row opens, the three slides, the
// fixed bottom part for each state, and the identity check row's "First, create your Valu ID".
import {
  IDENTITY_NEEDS_VALU_ID,
  TAKING_LONGER_MS,
  VALU_ID_OFFER_ROW,
  VALU_ID_HAS_ROW,
  VALU_ID_MAKING_ROW,
  VALU_ID_ROW,
  VALU_ID_SLIDES,
  identityNeedsValuId,
  valuIdPageText,
  valuIdRowFor,
  valuIdRowOpens,
  valuIdSheetBottom,
  valuIdSheetBottomLabel,
  valuIdSheetShown,
  valuIdSlideLabel,
} from '../valuIdRow';

const NOW = 1_800_000_000_000;
const FQN = 'bob_stones_4821.valuid@';
const id = (status, extra = {}) => ({fqn: FQN, label: 'bob_stones_4821', status, claimedAt: NOW - 2 * 60000, server: null, seen: false, ...extra});
// The states that start the check (proofOfPersonhoodStatus.js CAN_VERIFY), as strings here.
const CAN = ['notStarted', 'started', 'retry'];

describe('Valu ID row: what a tap opens', () => {
  it('offer, registering and taking longer open the tall sheet; ready, failed and not available the small sheet', () => {
    expect(valuIdRowOpens(VALU_ID_OFFER_ROW)).toBe('tall');
    expect(valuIdRowOpens(valuIdRowFor(id('registering'), NOW))).toBe('tall');
    expect(valuIdRowOpens(valuIdRowFor(id('claiming', {server: 'none'}), NOW))).toBe('tall');
    expect(valuIdRowOpens(valuIdRowFor(id('registered'), NOW))).toBe('sheet');
    expect(valuIdRowOpens(valuIdRowFor(id('failed'), NOW))).toBe('sheet');
    expect(valuIdRowOpens(valuIdRowFor(id('refused', {refusal: 'unavailable'}), NOW))).toBe('sheet');
    expect(valuIdRowOpens(null)).toBeNull();
  });

  it('the offer row says "Create your Valu ID" / "Free. No more passwords."', () => {
    expect(VALU_ID_OFFER_ROW).toMatchObject({state: VALU_ID_ROW.OFFER, title: 'Create your Valu ID', line: 'Free. No more passwords.'});
  });
});

describe('Valu ID sheet slides', () => {
  it('three slides with the exact texts; one screen reader element each; the pager says "N of 3"', () => {
    expect(VALU_ID_SLIDES.map(s => [s.title, s.line])).toEqual([
      ["Share only what's needed", 'Prove you are over 18. Your birthday stays private.'],
      ['No more passwords', "Scan, approve, you're in."],
      ['Money finds you', 'Share your Valu ID. No long address.'],
    ]);
    expect(valuIdSlideLabel(VALU_ID_SLIDES[1])).toBe("No more passwords, Scan, approve, you're in.");
    expect(valuIdPageText(0)).toBe('1 of 3');
    expect(valuIdPageText(2)).toBe('3 of 3');
  });
});

describe('restored profile, the server rows (no name, no ID record)', () => {
  it('"Making your Valu ID" and "Your Valu ID is taking longer" of the server open the tall sheet', () => {
    expect(valuIdRowOpens(VALU_ID_MAKING_ROW)).toBe('tall');
    expect(valuIdRowOpens(VALU_ID_HAS_ROW)).toBe('tall');
  });

  it('the tall sheet shows the status of the search answer, without a name and with no button, also over an earlier offer', () => {
    const making = {kind: 'status', label: 'Making your Valu ID', detail: 'Usually about 5 minutes. You can close the app.'};
    const late = {kind: 'status', label: 'Taking longer than usual', detail: 'We keep trying. You can close the app.'};
    for (const idOffer of [false, true]) {
      expect(valuIdSheetBottom({valuId: null, idOffer}, NOW, {status: 'making'})).toEqual(making);
      expect(valuIdSheetBottom({valuId: null, idOffer}, NOW, {status: 'has'})).toEqual(late);
      // A quiet search over that answer keeps it.
      expect(valuIdSheetBottom({valuId: null, idOffer}, NOW, {status: 'searching', quiet: true, prev: {status: 'has'}})).toEqual(late);
    }
  });

  it('looking, waiting, several or an unsaved find: nothing new (the open sheet keeps its last part); none: the offer', () => {
    const look = {valuId: null, idOffer: true};
    expect(valuIdSheetBottom(look, NOW, {status: 'searching'})).toBeNull();
    expect(valuIdSheetBottom(look, NOW, {status: 'unknown'})).toBeNull();
    expect(valuIdSheetBottom(look, NOW, {status: 'several', ids: [{}, {}]})).toBeNull();
    expect(valuIdSheetBottom(look, NOW, {status: 'one', unsaved: true, ids: [{}]})).toBeNull();
    expect(valuIdSheetBottom(look, NOW, {status: 'none'})).toEqual({kind: 'offer', button: {label: 'Create your free Valu ID', action: 'create'}});
    expect(valuIdSheetBottom(look, NOW, {status: 'searching', quiet: true})).toMatchObject({kind: 'offer'});
  });

  it('an ID record decides, whatever the search says', () => {
    expect(valuIdSheetBottom({valuId: id('registered')}, NOW, {status: 'making'})).toMatchObject({kind: 'ready', fqn: FQN});
  });
});

// Review 2026-12-19: the open sheet kept its last bottom part on any null, so a slow re-check that
// ended with several IDs or no answer left the old "Create your free Valu ID" button.
describe('the open sheet follows a new answer (valuIdSheetShown)', () => {
  const offerLook = {valuId: null, idOffer: true};
  const offer = valuIdSheetBottom(offerLook, NOW, {status: 'none'});

  it('the offer is not kept over several IDs, no answer or an unsaved find (null: the sheet closes, Home shows the answer)', () => {
    for (const search of [{status: 'several', ids: [{}, {}]}, {status: 'unknown'}, {status: 'one', unsaved: true, ids: [{}]}]) {
      const current = valuIdSheetBottom(offerLook, NOW, search);
      expect(current).toBeNull();
      expect(valuIdSheetShown(offer, current, {look: offerLook, shownLook: offerLook, search})).toBeNull();
    }
  });

  it('the offer is not kept once Rule 3 hides it (another profile got a Valu ID)', () => {
    const hidden = {...offerLook, idOffer: false};
    expect(valuIdSheetShown(offer, valuIdSheetBottom(hidden, NOW), {look: offerLook, shownLook: hidden, search: null})).toBeNull();
  });

  it('kept while the look reloads, the search looks, or the rules are not read yet; a new part replaces it', () => {
    expect(valuIdSheetShown(offer, null, {look: null, shownLook: null, search: null})).toBe(offer);
    expect(valuIdSheetShown(offer, null, {look: offerLook, shownLook: offerLook, search: {status: 'searching'}})).toBe(offer);
    expect(valuIdSheetShown(offer, null, {look: offerLook, shownLook: {...offerLook, idOffer: false}, ready: false, search: null})).toBe(offer);
    const making = valuIdSheetBottom(offerLook, NOW, {status: 'making'});
    expect(valuIdSheetShown(offer, making, {look: offerLook, shownLook: offerLook, search: {status: 'making'}})).toBe(making);
    // Another kept part (being made) stays over a reload, as before.
    expect(valuIdSheetShown(making, null, {look: offerLook, shownLook: offerLook, search: {status: 'unknown'}})).toBe(making);
  });
});

describe('Valu ID sheet bottom part', () => {
  it('offer: one button "Create your free Valu ID"', () => {
    expect(valuIdSheetBottom({valuId: null, idOffer: true}, NOW)).toEqual({kind: 'offer', button: {label: 'Create your free Valu ID', action: 'create'}});
    expect(valuIdSheetBottom({valuId: null, idOffer: false}, NOW)).toBeNull();
    expect(valuIdSheetBottom(null, NOW)).toBeNull();
  });

  it('registering: the status with no start time; taking longer: its own status', () => {
    const making = valuIdSheetBottom({valuId: id('claiming')}, NOW);
    expect(making).toEqual({kind: 'status', label: 'Making your Valu ID', detail: 'Usually about 5 minutes. You can close the app.'});
    expect(valuIdSheetBottomLabel(making)).toBe('Making your Valu ID, Usually about 5 minutes. You can close the app.');
    const late = valuIdSheetBottom({valuId: id('registering', {claimedAt: NOW - TAKING_LONGER_MS})}, NOW);
    expect(late).toEqual({kind: 'status', label: 'Taking longer than usual', detail: 'We keep trying. You can close the app.'});
    expect(JSON.stringify([making, late])).not.toMatch(/Started/);
  });

  it('ready (also once stored as seen): the label, the ID and "Done"', () => {
    for (const seen of [false, true]) {
      const ready = valuIdSheetBottom({valuId: id('registered', {seen})}, NOW);
      expect(ready).toEqual({kind: 'ready', label: 'Your Valu ID is ready', fqn: FQN, button: {label: 'Done', action: 'done'}});
      expect(valuIdSheetBottomLabel(ready)).toBe(`Your Valu ID is ready, ${FQN}`);
    }
  });

  it('failed or refused while open: the texts and the button of the row sheet', () => {
    const failed = valuIdSheetBottom({valuId: id('failed')}, NOW);
    expect(failed).toMatchObject({kind: 'failed', label: 'Your Valu ID was not made', button: {label: 'Choose another Valu ID', action: 'choose'}});
    expect(valuIdSheetBottom({valuId: id('refused', {refusal: 'unavailable'})}, NOW)).toMatchObject({kind: 'failed', label: 'Name not available'});
  });
});

describe('identity check row with no Valu ID', () => {
  it('asks for a Valu ID only after Skip of both steps and in a state that starts the check', () => {
    const skipped = {valuId: null, idOffer: true};
    for (const state of CAN) expect(identityNeedsValuId(skipped, state, CAN)).toBe(true);
    expect(identityNeedsValuId(skipped, 'inReview', CAN)).toBe(false);
    expect(identityNeedsValuId(skipped, null, CAN)).toBe(false);
    // No offer (a profile made before the offer, or recovered): as before.
    expect(identityNeedsValuId({valuId: null, idOffer: false}, 'notStarted', CAN)).toBe(false);
    expect(identityNeedsValuId(null, 'notStarted', CAN)).toBe(false);
  });

  it('an ID in any state, also refused or failed, keeps the row as before', () => {
    for (const status of ['claiming', 'registering', 'registered', 'refused', 'failed']) {
      expect(identityNeedsValuId({valuId: id(status), idOffer: true}, 'notStarted', CAN)).toBe(false);
    }
  });

  it('the sheet texts', () => {
    expect(IDENTITY_NEEDS_VALU_ID).toEqual({
      title: 'First, create your Valu ID',
      body: 'Your identity check is linked to your Valu ID. It is free.',
      button: 'Create your free Valu ID',
    });
  });
});

describe('ready ID closed in the tall sheet', () => {
  it('Home leaves out that row of that profile only while the seen write runs', () => {
    const {noteValuIdSheetClosed, valuIdClosedInSheet} = require('../../home/valuIdSheetClosed');
    expect(valuIdClosedInSheet('acct1', FQN)).toBe(false);
    const done = noteValuIdSheetClosed('acct1', FQN);
    expect(valuIdClosedInSheet('acct1', FQN)).toBe(true);
    expect(valuIdClosedInSheet('acct2', FQN)).toBe(false);
    expect(valuIdClosedInSheet('acct1', 'other_1234.valuid@')).toBe(false);
    expect(valuIdClosedInSheet('acct1', null)).toBe(false);
    // Two closes (beforeRemove, then the unmount): the mark stays until both writes settled.
    const second = noteValuIdSheetClosed('acct1', FQN);
    done();
    done();
    expect(valuIdClosedInSheet('acct1', FQN)).toBe(true);
    second();
    expect(valuIdClosedInSheet('acct1', FQN)).toBe(false);
  });
});
