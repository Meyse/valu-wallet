// The identity row on Home (design A3) and its sheet: the text and the action of each state, the
// card slot (one thing at a time, the backup card first), and the sign-in gate (Valu only after
// Verify now). Replaces the Phase 1 Home card tests (identityCard.unit.test.js): the card became a
// row with a sheet, so the card's button/link fields became the sheet's primary/quiet actions.
import {homeSlotFor, humanPassReadyRow, humanPassToMarkSeen, identityRowFor, identityRowLabel, identityRowOpens, identitySheetStale} from '../identityRow';
import {identityNeedsValuId} from '../valuIdRow';
import {CAN_VERIFY} from '../proofOfPersonhoodStatus';
import {IDENTITY} from '../proofOfPersonhoodStatus';
import {badgeFor} from '../PassFan';

const ROW_STATES = [IDENTITY.NOT_STARTED, IDENTITY.STARTED, IDENTITY.IN_REVIEW, IDENTITY.ON_HOLD, IDENTITY.RETRY, IDENTITY.REJECTED, IDENTITY.APPROVED];

describe('Home slot', () => {
  it('the backup card comes first; the identity row next; a hidden state shows nothing', () => {
    const identity = identityRowFor({state: IDENTITY.NOT_STARTED});
    expect(homeSlotFor({backupCard: true, identity})).toBe('backup');
    expect(homeSlotFor({backupCard: false, identity})).toBe('identity');
    expect(homeSlotFor({backupCard: false, identity, hidden: [IDENTITY.NOT_STARTED]})).toBeNull();
    // Hidden at S0, the check starts later: the S1 row shows.
    expect(homeSlotFor({backupCard: false, identity: identityRowFor({state: IDENTITY.STARTED}), hidden: [IDENTITY.NOT_STARTED]})).toBe('identity');
    expect(homeSlotFor({backupCard: false, identity: null})).toBeNull();
  });

  // Max, 2026-12-18: the HumanPass that Home stored by itself has one ready row, in the place of
  // the identity row (the backup card first), shown one time as the Valu ID ready row.
  it('the HumanPass ready row: after the backup card, before the identity row; shown once, kept for that visit', () => {
    const item = {id: 'k1'};
    const row = humanPassReadyRow({item, seen: null});
    expect(row).toMatchObject({title: 'Your HumanPass is ready', line: 'It is in Credentials.', id: 'k1', close: 'dismiss'});
    const identity = identityRowFor({state: IDENTITY.PROOF_READY});
    expect(homeSlotFor({backupCard: true, identity, passReady: row})).toBe('backup');
    expect(homeSlotFor({backupCard: false, identity, passReady: row})).toBe('passReady');
    // Stored as seen when a shown Home has it in the slot; then it stays for that visit only.
    expect(humanPassToMarkSeen(row, null, false)).toBeNull();
    expect(humanPassToMarkSeen(row, null, true)).toBe('k1');
    expect(humanPassReadyRow({item, seen: 'k1', kept: 'k1'})).toMatchObject({id: 'k1'});
    expect(humanPassReadyRow({item, seen: 'k1'})).toBeNull();
    // Not read yet, or no pass stored by itself: no row.
    expect(humanPassReadyRow({item, seen: undefined})).toBeNull();
    expect(humanPassReadyRow({item: null, seen: null})).toBeNull();
  });
});

// Max, 2026-12-18: a row tap in a state that starts a check opens the tall "Get your HumanPass"
// sheet; with no Valu ID the small "First, create your Valu ID" comes first; every other state
// keeps its small sheet. needsValuId is computed as HomeScreen does (valuIdRow.js).
describe('what a tap on the identity row opens', () => {
  const opens = (state, look, preview = false) => {
    const row = identityRowFor({state});
    const needsValuId = !preview && identityNeedsValuId(look, row?.state, CAN_VERIFY);
    return identityRowOpens({row, needsValuId, preview});
  };
  const noId = {valuId: null, idOffer: true};
  const making = {valuId: {status: 'registering', fqn: 'max_4821.valuid@'}, idOffer: true};
  const ready = {valuId: {status: 'ready', fqn: 'max_4821.valuid@'}};

  it('no Valu ID: "First, create your Valu ID" for each state that starts a check', () => {
    [IDENTITY.NOT_STARTED, IDENTITY.STARTED, IDENTITY.RETRY].forEach(state => expect(opens(state, noId)).toBe('needsValuId'));
  });

  it('a Valu ID, also one being made: the tall sheet for not started, not finished and try again', () => {
    [making, ready].forEach(look =>
      [IDENTITY.NOT_STARTED, IDENTITY.STARTED, IDENTITY.RETRY].forEach(state => expect(opens(state, look)).toBe('intro')),
    );
  });

  it('every other state keeps its small sheet, with or without a Valu ID; the debug preview too; no row opens nothing', () => {
    [IDENTITY.IN_REVIEW, IDENTITY.ON_HOLD, IDENTITY.REJECTED, IDENTITY.APPROVED].forEach(state => {
      expect(opens(state, noId)).toBe('sheet');
      expect(opens(state, ready)).toBe('sheet');
    });
    expect(opens(IDENTITY.NOT_STARTED, ready, true)).toBe('sheet');
    expect(identityRowOpens({row: null})).toBeNull();
  });
});

describe('an open small sheet whose state now opens something else', () => {
  const stale = (state, extra = {}) => identitySheetStale({row: identityRowFor({state}), ...extra});

  it('closes for the states that start a check (the tall sheet or "First, create your Valu ID" takes over)', () => {
    [IDENTITY.NOT_STARTED, IDENTITY.STARTED, IDENTITY.RETRY].forEach(state => expect(stale(state)).toBe(true));
    expect(stale(IDENTITY.IN_REVIEW, {needsValuId: true})).toBe(true);
  });

  it('stays for the states with a small sheet, for the debug preview, and when there is no row', () => {
    [IDENTITY.IN_REVIEW, IDENTITY.ON_HOLD, IDENTITY.REJECTED, IDENTITY.APPROVED].forEach(state => expect(stale(state)).toBe(false));
    expect(stale(IDENTITY.RETRY, {preview: true})).toBe(false);
    expect(identitySheetStale({row: null})).toBe(false);
  });
});

describe('identity row and sheet per state', () => {
  it('a row for S0 to S6 (and S9); S7 until the HumanPass card is on Home; none for done (S8)', () => {
    ROW_STATES.forEach(state => {
      const row = identityRowFor({state});
      expect(row.title).toBeTruthy();
      expect(row.line).toBeTruthy();
      expect(row.sheet.body).toBeTruthy();
    });
    // S7: the pass is being fetched (or the fetch failed): the plain approved row, no button.
    expect(identityRowFor({state: IDENTITY.PROOF_READY})).toMatchObject({title: 'Identity verified', line: 'We are making your HumanPass.'});
    expect(identityRowFor({state: IDENTITY.PROOF_READY}).sheet.primary).toBeUndefined();
    // The offer card is on Home (or the pass is stored): the row goes.
    expect(identityRowFor({state: IDENTITY.PROOF_READY, passOffered: true})).toBeNull();
    expect(identityRowFor({state: IDENTITY.DONE})).toBeNull();
  });

  it('sheet actions: Verify now / Continue with Not now (S0, S1); Try again (S4, S9); Hide (S5); nothing else', () => {
    const actions = state => {
      const {primary, quiet} = identityRowFor(state).sheet;
      return [primary && `${primary.label}:${primary.action}`, quiet && `${quiet.label}:${quiet.action}`].filter(Boolean);
    };
    expect(actions({state: IDENTITY.NOT_STARTED})).toEqual(['Verify now:verify', 'Not now:hide']);
    expect(actions({state: IDENTITY.STARTED})).toEqual(['Continue:verify', 'Not now:hide']);
    expect(actions({state: IDENTITY.RETRY})).toEqual(['Try again:verify']);
    expect(actions({state: IDENTITY.APPROVED, loadError: true})).toEqual(['Try again:read']);
    // S5 (rejected for good): the only button is a quiet text button that hides the row.
    expect(actions({state: IDENTITY.REJECTED})).toEqual(['Hide:hide']);
    expect(identityRowFor({state: IDENTITY.REJECTED}).sheet.primary).toBeUndefined();
    expect(identityRowFor({state: IDENTITY.REJECTED}).sheet.quiet.text).toBe(true);
    // The app reads these by itself; S5 says "Contact Valu support." as plain text.
    [IDENTITY.IN_REVIEW, IDENTITY.ON_HOLD, IDENTITY.APPROVED].forEach(state => expect(actions({state})).toEqual([]));
    expect(identityRowFor({state: IDENTITY.REJECTED}).sheet.body).toMatch(/Contact Valu support\.$/);
  });

  it('copy of the approved design (a-cards.html) for S0, S1, S2 and S4', () => {
    expect(identityRowFor({state: IDENTITY.NOT_STARTED})).toMatchObject({
      title: 'Verify your identity',
      line: 'Free. It takes a few minutes.',
      sheet: {body: 'Get your HumanPass. It is free and takes a few minutes.'},
    });
    expect(identityRowFor({state: IDENTITY.STARTED})).toMatchObject({
      title: 'Finish your identity check',
      line: 'You did not finish the check.',
      sheet: {body: 'You did not finish the check. It takes a few minutes.'},
    });
    expect(identityRowFor({state: IDENTITY.IN_REVIEW})).toMatchObject({title: 'Identity check in review', line: 'We tell you here when it is done.'});
    expect(identityRowFor({state: IDENTITY.RETRY, reasonCode: 'document_quality'})).toMatchObject({
      title: 'Check your ID again',
      line: 'The photo of your document was not clear.',
    });
  });

  // Device round 2026-12-15: S9 was titled "Identity verified" next to "We could not read the
  // status", and its sheet text was two sentences glued together. S6 keeps its texts.
  it('S9 (the read failed) says the status is not available; S6 stays verified', () => {
    expect(identityRowFor({state: IDENTITY.APPROVED, loadError: true})).toMatchObject({
      title: 'Status not available',
      line: 'We could not read the status.',
      sheet: {body: 'Check your connection and try again.'},
    });
    expect(identityRowFor({state: IDENTITY.APPROVED})).toMatchObject({title: 'Identity verified', line: 'We are making your HumanPass.'});
  });

  it('retry gives one fixed sentence per reason group, never the code or a server text', () => {
    expect(identityRowFor({state: IDENTITY.RETRY, reasonCode: 'something new <b>'}).line).toBe('Some details could not be checked.');
    expect(identityRowFor({state: IDENTITY.RETRY, reasonCode: null}).sheet.body).toBe('Some details could not be checked.');
  });

  it('the screen reader hears one element: the title and the status line', () => {
    expect(identityRowLabel(identityRowFor({state: IDENTITY.IN_REVIEW}))).toBe('Identity check in review, We tell you here when it is done.');
  });

  it('badges: S1 arrow, S2 clock, S4 "!", S7 check; S0 none (the dashed pass says it)', () => {
    expect(badgeFor(IDENTITY.NOT_STARTED)).toBeNull();
    expect(badgeFor(IDENTITY.STARTED)).toBe('arrow');
    expect(badgeFor(IDENTITY.IN_REVIEW)).toBe('clock');
    expect(badgeFor(IDENTITY.RETRY)).toBe('alert');
    expect(badgeFor(IDENTITY.PROOF_READY)).toBe('check');
    expect(badgeFor(IDENTITY.APPROVED, true)).toBe('alert');
  });
});

describe('identity memory per profile (hashes come from profile names)', () => {
  const state = require('../../state/identityState');

  beforeEach(() => state.resetIdentityHidden());

  it('a removed profile or a reused name starts clean: no kept SDK outcome, no hidden row, no sign-in flag', async () => {
    state.rememberOutcome('h1', IDENTITY.NOT_STARTED, IDENTITY.APPROVED);
    await state.dismissIdentityCard('h1', IDENTITY.REJECTED);
    await state.dismissIdentityCard('h1', IDENTITY.NOT_STARTED);
    await state.markIdentityStarted('h1');
    expect(state.withOutcome('h1', IDENTITY.NOT_STARTED)).toBe(IDENTITY.APPROVED);
    expect((await state.readIdentityDismissed('h1')).sort()).toEqual([IDENTITY.NOT_STARTED, IDENTITY.REJECTED].sort());
    // The stored dismissal and the stored flag live in one record: neither write drops the other.
    expect(await state.readIdentityStarted('h1')).toBe(true);

    await state.clearIdentityRecord('h1');
    expect(state.withOutcome('h1', IDENTITY.NOT_STARTED)).toBe(IDENTITY.NOT_STARTED);
    expect(await state.readIdentityDismissed('h1')).toEqual([]);
    expect(await state.readIdentityStarted('h1')).toBe(false);
    expect(await state.mayReadIdentityStatus('h1')).toBe(false);
  });

  it('the kept outcome ends once the server moves on', () => {
    state.rememberOutcome('h2', IDENTITY.NOT_STARTED, IDENTITY.IN_REVIEW);
    expect(state.withOutcome('h2', IDENTITY.NOT_STARTED)).toBe(IDENTITY.IN_REVIEW);
    expect(state.withOutcome('h2', IDENTITY.RETRY)).toBe(IDENTITY.RETRY);
    expect(state.withOutcome('h2', IDENTITY.NOT_STARTED)).toBe(IDENTITY.NOT_STARTED);
  });
});

describe('sign-in gate (Max: sign in to Valu only when needed)', () => {
  const state = require('../../state/identityState');

  beforeEach(() => state.resetIdentityHidden());

  it('pure rule: only after Verify now, or with a check outcome kept from the SDK', () => {
    expect(state.signInAllowed({})).toBe(false);
    expect(state.signInAllowed({started: false, keptOutcome: false})).toBe(false);
    expect(state.signInAllowed({started: true})).toBe(true);
    expect(state.signInAllowed({keptOutcome: true})).toBe(true);
  });

  it('per profile, and the flag survives an app start (stored)', async () => {
    expect(await state.mayReadIdentityStatus('p1')).toBe(false);
    await state.markIdentityStarted('p1');
    expect(await state.mayReadIdentityStatus('p1')).toBe(true);
    expect(await state.mayReadIdentityStatus('p2')).toBe(false);
    state.resetIdentityHidden(); // a new app start: memory gone, the stored flag stays
    expect(await state.mayReadIdentityStatus('p1')).toBe(true);
    expect(await state.mayReadIdentityStatus(null)).toBe(false);
  });

  it('a kept SDK outcome (check in progress) allows the read without the flag', async () => {
    state.rememberOutcome('p3', IDENTITY.NOT_STARTED, IDENTITY.IN_REVIEW);
    expect(await state.mayReadIdentityStatus('p3')).toBe(true);
  });
});

describe('pass-card graphic', () => {
  const React = require('react');
  const TestRenderer = require('react-test-renderer');
  const PassFan = require('../PassFan').default;

  it('draws at each size, with the state badge, and is hidden from screen readers', () => {
    ['tile', 'sheet', 'intro'].forEach(size => {
      let renderer;
      TestRenderer.act(() => {
        renderer = TestRenderer.create(React.createElement(PassFan, {state: IDENTITY.RETRY, size, testID: 'fan'}));
      });
      const root = renderer.root.find(n => n.props.testID === 'fan' && n.props.importantForAccessibility);
      expect(root.props.accessible).toBe(false);
      expect(root.props.importantForAccessibility).toBe('no-hide-descendants');
      expect(renderer.root.findAll(n => n.props.testID === 'fan-badge-alert').length).toBeGreaterThan(0);
      TestRenderer.act(() => renderer.unmount());
    });
  });

  // Device round 2026-12-15: from S1 on, the row tile showed the dashed HumanPass and the sheet a
  // solid one. One rule in every size: dashed until the pass is ready (S7).
  it('the HumanPass is dashed until S7 in every size, solid from S7 on; three cards, nothing more', () => {
    const {passIsReady} = require('../PassFan');
    const {Rect} = require('react-native-svg');
    const cases = [
      ...ROW_STATES.map(state => ({state})),
      {state: IDENTITY.APPROVED, loadError: true},
      {state: IDENTITY.PROOF_READY},
      {state: IDENTITY.DONE},
    ];
    cases.forEach(({state, loadError}) => {
      ['tile', 'sheet', 'intro'].forEach(size => {
        let renderer;
        TestRenderer.act(() => {
          renderer = TestRenderer.create(React.createElement(PassFan, {state, loadError, size}));
        });
        // The card outlines (rx 7.3): one per card.
        const cards = renderer.root.findAllByType(Rect).filter(n => n.props.rx === 7.3);
        expect(cards.length).toBe(3);
        const dashed = cards.filter(n => n.props.strokeDasharray);
        const ready = passIsReady(state);
        expect([state, size, dashed.length]).toEqual([state, size, ready ? 0 : 1]);
        TestRenderer.act(() => renderer.unmount());
      });
    });
    expect([IDENTITY.PROOF_READY, IDENTITY.DONE].every(passIsReady)).toBe(true);
    expect([...ROW_STATES].some(passIsReady)).toBe(false);
  });
});

// Device round 2026-12-15: on a 360 dp phone the S5 title read "We could not verify your id…".
describe('Home identity row text', () => {
  const React = require('react');
  const TestRenderer = require('react-test-renderer');
  const IdentityRow = require('../../home/IdentityRow').default;
  // The app's Text (components/Text.js): the props the row gives it, at any text size.
  const {Text} = require('../../components/Text');

  it('the title and the status line wrap: no line limit, no ellipsis', () => {
    const row = identityRowFor({state: IDENTITY.REJECTED});
    let renderer;
    TestRenderer.act(() => {
      renderer = TestRenderer.create(React.createElement(IdentityRow, {row, onPress: () => {}}));
    });
    const texts = renderer.root.findAllByType(Text);
    const title = texts.find(t => t.props.children === 'We could not verify your identity');
    const line = texts.find(t => t.props.children === 'Contact Valu support.');
    [title, line].forEach(t => {
      expect(t).toBeTruthy();
      expect(t.props.numberOfLines).toBeUndefined();
      expect(t.props.ellipsizeMode).toBeUndefined();
    });
    TestRenderer.act(() => renderer.unmount());
  });
});
