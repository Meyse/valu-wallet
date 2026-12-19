// The identity check on Home (design A3, approved 2026-12-15): one row in the Home card slot (one
// thing at a time, the backup card first), with the pass-card graphic as its tile. A tap opens a
// sheet with the graphic, the title, the text and the action of the state. Pure: the texts and
// actions of each state, and what the slot shows. Fixed plain texts only, never a server or SDK
// text. The title and the status line say the state (no colour-only status: the badge is
// decorative).
//
// Sheet buttons (DESIGN.md): at most one filled button, the other action quiet. In a sheet the
// filled confirm button is blue (Max, 2026-12-15, the sheet exception).
// primary: the blue button. quiet: the second, quiet button (the dark button; text: true: a text
// button, not filled).
// action: 'verify' opens the check (the Sumsub screens), 'hide' hides the row (dismissIdentityCard:
// until the next app start for "Not now", for good for a final rejection), 'read' reads the status
// again.
import {CAN_VERIFY, IDENTITY, reasonText} from './proofOfPersonhoodStatus';
import {ROW_CLOSE} from './rowClose';

const VERIFY = {label: 'Verify now', action: 'verify'};
const NOT_NOW = {label: 'Not now', action: 'hide'};

// state, reasonCode: the shown status. loadError: the last read failed (S9 for an approved check).
// passOffered (S7): the HumanPass offer card is on Home, or the HumanPass is in the wallet.
// Returns {state, title, line, sheet: {body, primary?, quiet?}} or null (no row).
const MAKING_PASS = {
  title: 'Identity verified',
  line: 'We are making your HumanPass.',
  sheet: {body: 'We are making your HumanPass. This takes a few minutes.'},
};
export const identityRowFor = ({state, reasonCode, loadError = false, passOffered = false} = {}) => {
  switch (state) {
    case IDENTITY.NOT_STARTED:
      return {
        state,
        title: 'Verify your identity',
        line: 'Free. It takes a few minutes.',
        sheet: {body: 'Get your HumanPass. It is free and takes a few minutes.', primary: VERIFY, quiet: NOT_NOW},
        close: ROW_CLOSE.NOT_NOW,
      };
    case IDENTITY.STARTED:
      return {
        state,
        title: 'Finish your identity check',
        line: 'You did not finish the check.',
        sheet: {body: 'You did not finish the check. It takes a few minutes.', primary: {label: 'Continue', action: 'verify'}, quiet: NOT_NOW},
      };
    // S2, S3, S6: no button. The app reads the status by itself (Home focus, app to the front).
    case IDENTITY.IN_REVIEW:
      return {
        state,
        title: 'Identity check in review',
        line: 'We tell you here when it is done.',
        sheet: {body: 'We tell you here when it is done.'},
      };
    case IDENTITY.ON_HOLD:
      return {
        state,
        title: 'Identity check in review',
        line: 'It needs a manual review.',
        sheet: {body: 'Your check needs a manual review. This can take up to a day.'},
      };
    case IDENTITY.RETRY:
      return {
        state,
        title: 'Check your ID again',
        line: reasonText(reasonCode),
        sheet: {body: reasonText(reasonCode), primary: {label: 'Try again', action: 'verify'}},
      };
    case IDENTITY.REJECTED:
      // TODO(Max): no support link or address in the app yet: the text says it. The only button is
      // a quiet "Hide": the row goes for this profile for good (stored, state/identityState.js).
      return {
        state,
        title: 'We could not verify your identity',
        line: 'Contact Valu support.',
        sheet: {body: 'You cannot try again in the app. Contact Valu support.', quiet: {label: 'Hide', action: 'hide', text: true}},
      };
    case IDENTITY.APPROVED:
      // S9: the last read failed: a way to read again. The title says that the status is not
      // known (not "verified": the read did not say it).
      return loadError
        ? {
            state,
            title: 'Status not available',
            line: 'We could not read the status.',
            sheet: {body: 'Check your connection and try again.', primary: {label: 'Try again', action: 'read'}},
          }
        : {state, ...MAKING_PASS};
    // S7: Home fetches the HumanPass and stores it by itself (humanPassOffer.js; Max, 2026-12-18);
    // a HumanPass offer kept from an earlier app run is an open request row. Until the pass is
    // stored or that row is there (the fetch runs, or failed: nothing alarming, no server text) the
    // row says the pass is being made. Then the row goes (the ready row below may take its place).
    // S8 (DONE): no row.
    case IDENTITY.PROOF_READY:
      return passOffered ? null : {state, ...MAKING_PASS};
    case IDENTITY.DONE:
    default:
      return null;
  }
};

// The screen reader text of the row: one element, the title and the status line.
export const identityRowLabel = row => (row ? `${row.title}, ${row.line}` : '');

// The status line of the identity check on the Profile tab (Max, 2026-12-16): one word or two, the
// result after the Home row went. null: not known in this app run (no value shown).
export const identityStatusText = state => {
  switch (state) {
    case IDENTITY.NOT_STARTED:
      return 'Not started';
    case IDENTITY.STARTED:
      return 'Not finished';
    case IDENTITY.IN_REVIEW:
    case IDENTITY.ON_HOLD:
      return 'In review';
    case IDENTITY.RETRY:
      return 'Check again';
    case IDENTITY.REJECTED:
      return 'Not verified';
    case IDENTITY.APPROVED:
    case IDENTITY.PROOF_READY:
    case IDENTITY.DONE:
      return 'Verified';
    default:
      return null;
  }
};

// Which part the Home card slot shows: 'backup' first, then the HumanPass ready row, then the
// identity row, else none (the welcome card may show then). identity: the row (identityRowFor) or
// null. hidden: the states the user hid ("Not now"). passReady: humanPassReadyRow(...) or null.
export const homeSlotFor = ({backupCard, identity, hidden = [], passReady = null}) => {
  if (backupCard) return 'backup';
  if (passReady) return 'passReady';
  if (identity && !hidden.includes(identity.state)) return 'identity';
  return null;
};

// The HumanPass ready row (Max, 2026-12-18): Home stored the HumanPass by itself (humanPassOffer.js,
// entry autoStored), so the slot of the identity check row says so once, in the form of the Valu ID
// ready row (solid pass with the check badge, the close mark, one shine). A tap opens the pass. As
// the Valu ID ready row: stored as seen (per profile) the first time Home shows it, it stays for the
// rest of that Home visit (kept: its id), and the close mark removes it at once. Not for a pass the
// user accepted in the Receive sheet.
export const HUMANPASS_READY = 'humanPassReady';
// item: the stored HumanPass that Home stored by itself ({id}, useHumanPassOffer autoPass) or null.
// seen: the id stored as seen for the profile (null: none; undefined: not read yet, no row).
export const humanPassReadyRow = ({item, seen, kept = null}) => {
  if (!item?.id || seen === undefined) return null;
  if (seen === item.id && kept !== item.id) return null;
  return {state: HUMANPASS_READY, title: 'Your HumanPass is ready', line: 'It is in Credentials.', id: item.id, close: ROW_CLOSE.DISMISS};
};
// The id to store as seen now: a ready row in the slot of a focused, uncovered Home, not stored yet.
export const humanPassToMarkSeen = (row, seen, shown) => (shown && row?.id && seen !== row.id ? row.id : null);

// The tall sheet "Get your HumanPass" on Home (Max, 2026-12-18; onboarding/screens/VerifyIdentity.js,
// mode sheet): the route in the sheet stack of home/HomeShell.js.
export const IDENTITY_INTRO_SHEET = 'RedesignVerifyIdentitySheet';

// What a tap on the Home identity check row opens (Max, 2026-12-18):
// - 'needsValuId': the small sheet "First, create your Valu ID" (a state that starts a check, and
//   no Valu ID yet: needsValuId, valuIdRow.js identityNeedsValuId). Its button opens the name screen,
//   which raises the tall sheet over Home after Continue (CreateValuId.js, then 'identityCheck').
// - 'intro': the tall sheet IDENTITY_INTRO_SHEET, for a state that starts a check (CAN_VERIFY: not
//   started, not finished, try again) of a profile with a Valu ID, also one still being made. It
//   replaces the small "Verify now" / "Not now" sheet.
// - 'sheet': the small sheet of the state (in review, rejected, verified, the read failed), as
//   before. The debug preview of a state (identityPreview.js) keeps the small sheet: the tall sheet
//   reads the real state.
// row: identityRowFor(...) or null (no row: nothing opens).
export const identityRowOpens = ({row, needsValuId = false, preview = false}) => {
  if (!row) return null;
  if (needsValuId) return 'needsValuId';
  if (!preview && CAN_VERIFY.includes(row.state)) return 'intro';
  return 'sheet';
};

// An open small sheet follows the state of its row. When the state changes to one that opens
// something else (try again: the tall sheet), the small sheet closes: the next row tap follows the
// normal routing (identityRowOpens), so "Try again" never starts the check from the small sheet.
// The debug preview keeps its small sheet.
export const identitySheetStale = ({row, needsValuId = false, preview = false}) =>
  !preview && !!row && identityRowOpens({row, needsValuId, preview}) !== 'sheet';
