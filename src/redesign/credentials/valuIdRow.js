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
// Onboarding shows a refusal on Customize your profile and Welcome to ValuMe; Home comes after.
// offer:        no ID: the user skipped Create a Valu@ address in onboarding (profileLook idOffer).
//               A tap opens Create a Valu@ address (no sheet).
// No row: no ID and no offer, registered and seen.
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
});

// The row after Skip (mockup v2): it opens Create a Valu@ address.
export const VALU_ID_OFFER_ROW = Object.freeze({
  state: VALU_ID_ROW.OFFER,
  title: 'Create your Valu ID',
  line: 'Choose your address any time.',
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
    case 'registered':
      return id.seen
        ? null
        : {
            state: VALU_ID_ROW.READY,
            title: 'Your Valu ID is ready',
            line: id.fqn,
            fqn: id.fqn,
            sheet: {title: 'Your Valu ID is ready', body: 'It now shows on your profile.', primary: {label: 'Done', action: 'done'}},
            close: ROW_CLOSE.DISMISS,
          };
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

// The screen reader text of the row: one element, the title and the status line.
export const valuIdRowLabel = row => (row ? `${row.title}, ${row.line}` : '');

// Auto-clear of the ready row (Max, 2026-12-16), pure parts. Home keeps the ID it has shown in this
// visit (kept: its fqn, cleared when Home loses focus or the row is closed).
// The Valu ID row Home shows: as valuIdRowOfLook, and the ready row of the kept ID although it is
// stored as seen (it was first shown in this visit).
export const homeValuIdRow = (look, now = Date.now(), kept = null) => {
  const id = look?.valuId ?? null;
  if (id?.status === 'registered' && id.seen && kept != null && kept === id.fqn) return valuIdRowFor({...id, seen: false}, now);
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
  return {key: 'valuId', title: 'Valu ID ready', body: id.fqn, at, avatar: 'valuId'};
};
