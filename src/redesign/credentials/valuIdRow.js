// The Valu ID row on Home (direction A of valuid-status.html, picked by Max 2026-12-15): a row in
// the form of the identity check row (identityRow.js), above it, while the free Valu ID of the
// profile is being made, when it is ready (until the user opens it) and when it was not made. A tap
// opens a sheet with the hexagon, the title, the text and the ID. Pure: fixed plain texts only.
// States (ID record of state/profileLook.js, kept by state/valuIdClaim.js):
//   registering:  claiming / registering, for TAKING_LONGER_MS after the claim
//   takingLonger: claiming / registering after that, or at once when the Valu server has no job
//                 for it (server 'none'): the app keeps checking, nothing to do
//   ready:        registered and not shown yet (seen): shown on Home once, then it goes (auto-clear,
//                 Max 2026-12-16: seen = shown once, stored at the first showing; the row stays
//                 for the rest of that Home visit). Its close button, "Done" and any close of its
//                 sheet remove it at once. "Valu ID ready" stays in Activity and the ID on Profile.
//   failed:       failed (the server failed the job, or the chain never had it), or a claim refused
//                 for another reason than the name: "Choose another Valu ID" (Create your Valu ID
//                 in retry mode)
//   notAvailable: a claim refused because the name is not available (taken or banned: the server
//                 says the same for both): "Choose another Valu ID"
// A refused claim keeps its row on Home (Astra review: a retry from Home that the server refuses
// goes back to Home before the answer; without the row the user had no way to try again).
// Onboarding shows a refusal on Customize your profile and Welcome to Valu Wallet; Home comes after.
// offer:        no ID: the user skipped Create a Valu@ address in onboarding (profileLook idOffer).
//               A tap opens the tall Valu ID sheet (Max, 2026-12-18), whose button opens Create a
//               Valu@ address.
// Tap (Max, 2026-12-18, valuIdRowOpens): offer, registering and taking longer open the tall Valu ID
// sheet (three slides, home/ValuIdSheet.js); ready, failed and not available keep the small sheet.
// No row: no ID and no offer, registered and seen.
// Search (state/valuIdSearch.js, a restored or recovered profile with no ID record): looking,
// waiting, choose (valuIdSearchRow); one found is a registered record with `found` (title "Valu ID
// found"), none is the offer row. The server's answer (owner rule 2026-12-18): making and has, the
// registering and taking-longer rows without a name.
// Sheet buttons (DESIGN.md): at most one filled white button; registering and taking longer have
// none (the app reads the state by itself).

import {ROW_CLOSE} from './rowClose';

export const TAKING_LONGER_MS = 10 * 60 * 1000;

export const VALU_ID_ROW = Object.freeze({
  REGISTERING: 'registering',
  TAKING_LONGER: 'takingLonger',
  READY: 'ready',
  FAILED: 'failed',
  NOT_AVAILABLE: 'notAvailable',
  OFFER: 'offer',
  // The chain search of a restored or recovered profile (state/valuIdSearch.js).
  LOOKING: 'looking',
  WAITING: 'waiting',
  CHOOSE: 'choose',
});

// The row after Skip (mockup v2; line of Max, 2026-12-18): it opens the tall Valu ID sheet.
export const VALU_ID_OFFER_ROW = Object.freeze({
  state: VALU_ID_ROW.OFFER,
  title: 'Create your Valu ID',
  line: 'Free. No more passwords.',
  fqn: null,
  sheet: null,
});

// The Valu ID row of a profile look ({valuId, idOffer} of state/profileLook.js) or null.
export const valuIdRowOfLook = (look, now = Date.now()) => {
  const id = look?.valuId ?? null;
  if (id) return valuIdRowFor(id, now);
  return look?.idOffer === true ? VALU_ID_OFFER_ROW : null;
};

const CHOOSE = {label: 'Choose another Valu ID', action: 'choose'};

// "Started 2 min ago." (nothing without a claim time).
export const startedText = (claimedAt, now) => {
  if (claimedAt == null || !Number.isFinite(claimedAt)) return '';
  const min = Math.floor(Math.max(0, now - claimedAt) / 60000);
  if (min < 1) return 'Started just now. ';
  if (min < 120) return `Started ${min} min ago. `;
  const hours = Math.floor(min / 60);
  return `Started ${hours} hours ago. `;
};

// id: the ID record (valuIdOf form) or null. Returns {state, title, line, fqn, sheet: {title, body,
// primary?}} or null (no row).
export const valuIdRowFor = (id, now = Date.now()) => {
  if (!id?.fqn) return null;
  switch (id.status) {
    case 'claiming':
    case 'registering': {
      const late = id.server === 'none' || (id.claimedAt != null && now - id.claimedAt >= TAKING_LONGER_MS);
      return late
        ? {
            state: VALU_ID_ROW.TAKING_LONGER,
            title: 'Your Valu ID is taking longer',
            // The full ID (Max, 2026-12-17: Home shows it first); the sheet says no action is needed.
            line: id.fqn,
            fqn: id.fqn,
            sheet: {title: 'Taking longer than usual', body: `${startedText(id.claimedAt, now)}We keep trying. You can close the app.`},
          }
        : {
            state: VALU_ID_ROW.REGISTERING,
            title: 'Making your Valu ID',
            // The full ID shows first here (Max, 2026-12-17: the Valu ID step shows only the name).
            // The sheet says how long it takes.
            line: id.fqn,
            fqn: id.fqn,
            sheet: {title: 'Making your Valu ID', body: `${startedText(id.claimedAt, now)}It usually takes about 5 minutes. You can close the app.`},
          };
    }
    case 'registered': {
      // An ID the chain search found (state/valuIdSearch.js): "Valu ID found", the same row.
      const title = id.found ? 'Valu ID found' : 'Your Valu ID is ready';
      return id.seen
        ? null
        : {
            state: VALU_ID_ROW.READY,
            title,
            line: id.fqn,
            fqn: id.fqn,
            sheet: {title, body: 'It now shows on your profile.', primary: {label: 'Done', action: 'done'}},
            close: ROW_CLOSE.DISMISS,
          };
    }
    case 'refused':
      if (id.refusal === 'unavailable') {
        return {
          state: VALU_ID_ROW.NOT_AVAILABLE,
          title: 'Choose a new Valu ID name',
          line: 'Your first choice is not available.',
          fqn: id.fqn,
          sheet: {title: 'Name not available', body: 'This name is not available. Choose another Valu ID. It is free.', primary: CHOOSE},
        };
      }
    // Any other refusal: not made.
    // falls through
    case 'failed':
      return {
        state: VALU_ID_ROW.FAILED,
        title: 'Your Valu ID was not made',
        line: 'Something went wrong.',
        fqn: id.fqn,
        sheet: {
          title: 'Your Valu ID was not made',
          body: 'Something went wrong. Choose another Valu ID. It is free.',
          primary: CHOOSE,
        },
      };
    default:
      return null;
  }
};

// The rows of the chain search (state/valuIdSearch.js), for a profile with no ID record:
//   looking:  the search runs (or is about to): a busy row, no tap
//   waiting:  no answer (offline, an error): a tap opens "No connection" with "Try again"
//   choose:   several IDs: a tap opens the pick list
//   one found that could not be stored (unsaved): the "Try again" pattern of the waiting row, with
//             its own words; creation stays closed (last review, 2026-12-18: the busy row had no
//             way on once the search had ended)
//   none:     the offer row of Skip (look.idOffer, set by the search), only when the server also
//             said no ID and no request (valuIdSearch.js homeAnswer)
//   making:   the chain has none yet and the server says the wallet's ID is being made: the
//             registering row without a name (no button; the search goes on quietly)
//   has:      the chain has none and the server says the wallet has an ID: the taking-longer row
//             without a name (the least alarming row; no button, the search goes on quietly)
//   While a quiet search runs over making or has, that row stays.
export const VALU_ID_LOOKING_ROW = Object.freeze({
  state: VALU_ID_ROW.LOOKING,
  title: 'Looking for your Valu ID',
  line: 'This takes a few seconds.',
  fqn: null,
  sheet: null,
  busy: true,
});
export const VALU_ID_WAITING_ROW = Object.freeze({
  state: VALU_ID_ROW.WAITING,
  title: 'Looking for your Valu ID',
  line: 'Waiting for a connection.',
  fqn: null,
  sheet: {title: 'No connection', body: 'We look for your Valu ID again when you are online.', primary: {label: 'Try again', action: 'retry'}},
});
export const VALU_ID_UNSAVED_ROW = Object.freeze({
  state: VALU_ID_ROW.WAITING,
  title: 'Valu ID found',
  line: 'Not saved on this phone yet.',
  fqn: null,
  sheet: {title: 'Valu ID not saved', body: 'We found your Valu ID, but this phone could not save it.', primary: {label: 'Try again', action: 'retry'}},
});
// The server's rows (no name: the server's answer carries none).
export const VALU_ID_MAKING_ROW = Object.freeze({
  state: VALU_ID_ROW.REGISTERING,
  title: 'Making your Valu ID',
  line: 'It usually takes about 5 minutes.',
  fqn: null,
  sheet: {title: 'Making your Valu ID', body: 'It usually takes about 5 minutes. You can close the app.'},
});
export const VALU_ID_HAS_ROW = Object.freeze({
  state: VALU_ID_ROW.TAKING_LONGER,
  title: 'Your Valu ID is taking longer',
  line: 'No action needed.',
  fqn: null,
  sheet: {title: 'Taking longer than usual', body: 'We keep trying. You can close the app.'},
});
export const valuIdChooseRow = count => ({
  state: VALU_ID_ROW.CHOOSE,
  title: 'Choose your Valu ID',
  line: `We found ${count}. A profile uses one.`,
  fqn: null,
  count,
  sheet: {
    title: 'Choose your Valu ID',
    body: `We found ${count} for this profile. A profile uses one. The others stay yours.`,
    choose: true,
  },
});

// The row of a search state ({status, ids, quiet} of valuIdSearch.js) for a profile with no ID
// record, or undefined (the search says nothing: the look decides). A quiet search (after an earlier
// "none") keeps the offer row.
export const valuIdSearchRow = search => {
  switch (search?.status) {
    case 'searching':
      if (search.prev?.status === 'making' || search.prev?.status === 'has') return valuIdSearchRow(search.prev);
      return search.quiet ? undefined : VALU_ID_LOOKING_ROW;
    case 'making':
      return VALU_ID_MAKING_ROW;
    case 'has':
      return VALU_ID_HAS_ROW;
    case 'one':
      if (search.unsaved) return VALU_ID_UNSAVED_ROW;
      return search.quiet ? undefined : VALU_ID_LOOKING_ROW;
    case 'unknown':
      return search.quiet ? undefined : VALU_ID_WAITING_ROW;
    case 'several':
      return valuIdChooseRow(search.ids?.length ?? 0);
    default:
      return undefined;
  }
};

// The screen reader text of the row: one element, the title and the status line.
export const valuIdRowLabel = row => (row ? `${row.title}, ${row.line}` : '');

// Auto-clear of the ready row (Max, 2026-12-16), pure parts. Home keeps the ID it has shown in this
// visit (kept: its fqn, cleared when Home loses focus or the row is closed).
// The Valu ID row Home shows: as valuIdRowOfLook, and the ready row of the kept ID although it is
// stored as seen (it was first shown in this visit).
// search (optional): the chain search state of the profile (state/valuIdSearch.js); it counts only
// while the profile has no ID record.
export const homeValuIdRow = (look, now = Date.now(), kept = null, search = null) => {
  const id = look?.valuId ?? null;
  if (id?.status === 'registered' && id.seen && kept != null && kept === id.fqn) return valuIdRowFor({...id, seen: false}, now);
  if (!id) {
    const row = valuIdSearchRow(search);
    if (row !== undefined) return row;
  }
  return valuIdRowOfLook(look, now);
};

// The ID to store as seen now: a ready row on a focused Home, not stored yet. Else null.
export const valuIdToMarkSeen = (row, id, focused) =>
  focused && row?.state === VALU_ID_ROW.READY && id?.status === 'registered' && !id.seen && id.fqn === row.fqn ? row.fqn : null;

// The change for writeValuId (state/profileLook.js): seen, for this ID only (undefined: no write).
export const markValuIdSeen = fqn => cur => (cur && cur.status === 'registered' && cur.fqn === fqn && !cur.seen ? {...cur, seen: true} : undefined);

// The Activity row of a ready ID ("Valu ID ready", the ID), or null. at: when it was ready, else
// when it was claimed.
export const valuIdActivityRow = id => {
  if (id?.status !== 'registered' || !id.fqn) return null;
  const at = Number.isFinite(id.readyAt) ? id.readyAt : Number.isFinite(id.claimedAt) ? id.claimedAt : null;
  if (at == null) return null;
  return {key: 'valuId', title: id.found ? 'Valu ID found' : 'Valu ID ready', body: id.fqn, at, avatar: 'valuId'};
};

// What a tap on the Valu ID row opens (Max, 2026-12-18): 'tall' (the Valu ID sheet with the three
// slides, home/ValuIdSheet.js) or 'sheet' (the small sheet of the row). null: no row.
const TALL = [VALU_ID_ROW.OFFER, VALU_ID_ROW.REGISTERING, VALU_ID_ROW.TAKING_LONGER];
export const valuIdRowOpens = row => (row ? (TALL.includes(row.state) ? 'tall' : 'sheet') : null);

// The three slides of the tall Valu ID sheet (Max, 2026-12-18; exact texts). art: the drawing of
// home/ValuIdSlideArt.js.
export const VALU_ID_SLIDES = Object.freeze([
  Object.freeze({key: 'age', art: 'age', title: "Share only what's needed", line: 'Prove you are over 18. Your birthday stays private.'}),
  Object.freeze({key: 'login', art: 'login', title: 'No more passwords', line: "Scan, approve, you're in."}),
  Object.freeze({key: 'money', art: 'money', title: 'Money finds you', line: 'Share your Valu ID. No long address.'}),
]);

// The screen reader text of a slide (one element) and of the pager.
export const valuIdSlideLabel = slide => `${slide.title}, ${slide.line}`;
export const valuIdPageText = (index, count = VALU_ID_SLIDES.length) => `${index + 1} of ${count}`;

// The fixed bottom part of the tall Valu ID sheet, from the profile look ({valuId, idOffer}):
//   {kind: 'offer', button}: no ID yet: one white button that opens Create a Valu@ address.
//   {kind: 'status', label, detail}: being made (the moving bar under it); no "Started N min ago".
//   {kind: 'ready', label, fqn, button}: made (also once it is stored as seen): "Done".
//   {kind: 'failed', label, detail, button}: not made, or refused, while the sheet was open: the
//     title and text of the row's own sheet and its "Choose another Valu ID".
//   null: nothing to show (no ID and no offer).
// search (optional): the search state of a restored or recovered profile with no ID record
// (state/valuIdSearch.js, as homeValuIdRow takes it). The server's rows of that search (making, has:
// VALU_ID_MAKING_ROW, VALU_ID_HAS_ROW, no name) give the status of the same words as a claim of this
// phone; the offer shows only while the search says nothing (none, or a quiet search after it);
// another search row (looking, waiting, found, choose) gives null, so the open sheet keeps its last
// bottom part.
export const VALU_ID_SHEET_TEXT = Object.freeze({
  create: 'Create your free Valu ID',
  making: 'Making your Valu ID',
  makingDetail: 'Usually about 5 minutes. You can close the app.',
  longer: 'Taking longer than usual',
  longerDetail: 'We keep trying. You can close the app.',
  ready: 'Your Valu ID is ready',
  done: 'Done',
});
export const valuIdSheetBottom = (look, now = Date.now(), search = null) => {
  const id = look?.valuId ?? null;
  if (!id) {
    const searchRow = valuIdSearchRow(search);
    if (searchRow?.state === VALU_ID_ROW.REGISTERING) return {kind: 'status', label: VALU_ID_SHEET_TEXT.making, detail: VALU_ID_SHEET_TEXT.makingDetail};
    if (searchRow?.state === VALU_ID_ROW.TAKING_LONGER) return {kind: 'status', label: VALU_ID_SHEET_TEXT.longer, detail: VALU_ID_SHEET_TEXT.longerDetail};
    if (searchRow !== undefined) return null;
  }
  if (!id?.fqn) return look?.idOffer === true ? {kind: 'offer', button: {label: VALU_ID_SHEET_TEXT.create, action: 'create'}} : null;
  const row = valuIdRowFor(id.status === 'registered' ? {...id, seen: false} : id, now);
  switch (row?.state) {
    case VALU_ID_ROW.REGISTERING:
      return {kind: 'status', label: VALU_ID_SHEET_TEXT.making, detail: VALU_ID_SHEET_TEXT.makingDetail};
    case VALU_ID_ROW.TAKING_LONGER:
      return {kind: 'status', label: VALU_ID_SHEET_TEXT.longer, detail: VALU_ID_SHEET_TEXT.longerDetail};
    case VALU_ID_ROW.READY:
      return {kind: 'ready', label: VALU_ID_SHEET_TEXT.ready, fqn: row.fqn, button: {label: VALU_ID_SHEET_TEXT.done, action: 'done'}};
    case VALU_ID_ROW.FAILED:
    case VALU_ID_ROW.NOT_AVAILABLE:
      return {kind: 'failed', label: row.sheet.title, detail: row.sheet.body, button: row.sheet.primary};
    default:
      return null;
  }
};

// The bottom part the open sheet shows (kept: the one it showed last; current: valuIdSheetBottom
// now). A new one replaces it; null keeps it while the look reloads or the search looks. An offer
// is never kept over a new answer (a slow re-check that ends with several IDs, no answer or an
// unsaved find; the offer no longer shown, Rule 3 of state/oneIdPerApp.js): null, and the sheet
// closes (Home shows the answer). look: the stored look (null while it loads); shownLook: the look
// the sheet shows (state/oneIdPerApp.js shownLook); ready: the rules are read (useOneIdPerApp);
// search: the search state.
export const valuIdSheetShown = (kept, current, {look = null, shownLook = null, ready = true, search = null} = {}) => {
  if (current) return current;
  if (kept?.kind !== 'offer') return kept ?? null;
  const row = look?.valuId ? undefined : valuIdSearchRow(search);
  if (row !== undefined) return row?.state === VALU_ID_ROW.LOOKING ? kept : null;
  return ready && look != null && !shownLook?.valuId && shownLook?.idOffer !== true ? null : kept;
};

// The "Making your Valu ID" page (Max, 2026-12-18, idea A): after Continue on the name screen of the
// identity check path (onboarding/screens/MakingValuId.js, route MAKING_VALU_ID_ROUTE in the Home
// stack). Its title, line and ready title are the words of the Valu ID sheet above; only the two
// buttons are new.
export const MAKING_VALU_ID_ROUTE = 'RedesignMakingValuId';
export const VALU_ID_MAKING_PAGE = Object.freeze({next: 'Next: identity check', home: 'Back to Home'});

// What the page shows for the profile look and the ID it was opened for (fqn): {phase: 'making' |
// 'ready' | 'failed', hex: the ValuIdHex state, title, detail}. Until the look has that ID (the claim
// writes it a moment after Continue) the page is in the making state.
export const valuIdMakingPage = (look, fqn, now = Date.now()) => {
  const own = fqn && look?.valuId?.fqn === fqn ? look : null;
  const bottom = own ? valuIdSheetBottom(own, now) : null;
  const id = own?.valuId;
  const row = id ? valuIdRowFor(id.status === 'registered' ? {...id, seen: false} : id, now) : null;
  switch (bottom?.kind) {
    case 'ready':
      return {phase: 'ready', hex: VALU_ID_ROW.READY, title: bottom.label, detail: row.sheet.body};
    case 'failed':
      return {phase: 'failed', hex: row.state, title: bottom.label, detail: bottom.detail};
    case 'status':
      return {phase: 'making', hex: row.state, title: bottom.label, detail: bottom.detail};
    default:
      return {phase: 'making', hex: VALU_ID_ROW.REGISTERING, title: VALU_ID_SHEET_TEXT.making, detail: VALU_ID_SHEET_TEXT.makingDetail};
  }
};

// The screen reader text of the bottom part (one element; the bar is decorative).
export const valuIdSheetBottomLabel = bottom =>
  !bottom ? '' : bottom.kind === 'ready' ? `${bottom.label}, ${bottom.fqn}` : bottom.detail ? `${bottom.label}, ${bottom.detail}` : '';

// Section 4 (Max, 2026-12-18): the identity check is linked to the Valu ID. A profile that skipped
// both steps (no ID record, the offer is on Home) gets "First, create your Valu ID" when it taps the
// identity check row, in a state that would start the check (not started, not finished, check
// again). An ID in any state (claiming, registering, registered, and also refused or failed: those
// rows do not change) lets the row work as before.
export const IDENTITY_NEEDS_VALU_ID = Object.freeze({
  title: 'First, create your Valu ID',
  body: 'Your identity check is linked to your Valu ID. It is free.',
  button: 'Create your free Valu ID',
});
export const identityNeedsValuId = (look, identityState, canVerify = []) =>
  !!look && !look.valuId && look.idOffer === true && canVerify.includes(identityState);
