// One free Valu ID and one identity check per app (Max, 2026-12-19). Pure: the rules in one place;
// state/useOneIdPerApp.js reads what the phone knows. Hide only: the app hides an offer; no server
// is asked for these rules. The one thing stored for them: two booleans per profile from the restore
// search (state/oneIdMarks.js), so they count after an app restart.
//   Rule 1: no Valu ID, no identity check. A profile with no Valu ID (none saved, none being made,
//           none found by the restore search) shows no entry that starts the check (not started,
//           not finished, try again). An ID being made counts as one. The status of a check it has
//           (in review, verified, rejected) stays.
//   Rule 2: one identity check per app. When another profile of the same network has a check
//           (a HumanPass, verified, in review, not finished), this profile shows no "Verify your
//           identity". The profile that owns a check keeps its rows.
//   Rule 3: one free Valu ID per app. "Create your Valu ID" (the Home row and the sheet behind it)
//           only while no profile of the same network has a Valu ID or one being made. A profile
//           made with Add profile gets the offer too. A profile's own ID always shows.
// Per network: a VRSCTEST profile and a VRSC profile do not count for each other.
// What the phone knows of a profile (no key, no decrypted data): its ID record
// (state/profileLook.js), a claim that runs (state/valuIdClaim.js claimStartOf), its chain search in
// this run (state/valuIdSearch.js) and its stored marks (state/oneIdMarks.js: found or known to the
// server; the server's identity check state), the identity check state shown in this run and the
// stored "Verify now was pressed", set when a check starts (state/identityState.js). A HumanPass in
// another profile's encrypted store is not read: it counts through the check that made it on this
// phone, or through the mark of the server's state.

// The ID record statuses of an ID made or being made (profileLook.js VALU_ID_SHOWN; not imported:
// this module stays pure).
const ID_SHOWN = ['claiming', 'registering', 'registered'];
// The search answers of an ID found on the chain (also not saved) or known to the Valu server.
const SEARCH_HAS = ['one', 'several', 'making', 'has'];
// credentials/proofOfPersonhoodStatus.js IDENTITY.NOT_STARTED and CAN_VERIFY.
const NOT_STARTED = 'notStarted';
const CONTINUE = ['started', 'retry'];

// valuId: the ID record or null; claim: the record of a claim that started (claimStartOf) or null;
// search: the chain search state or null; marked: the stored mark hasId (state/oneIdMarks.js).
export const profileHasValuId = ({valuId = null, claim = null, search = null, marked = false} = {}) =>
  (!!valuId && ID_SHOWN.includes(valuId.status)) ||
  !!claim ||
  marked === true ||
  SEARCH_HAS.includes(search?.status) ||
  (search?.status === 'searching' && SEARCH_HAS.includes(search.prev?.status));

// lastState: the check state shown in this run (null: not read); started: Verify now was pressed
// and the check started (stored); marked: the stored mark hasCheck (state/oneIdMarks.js, the server's
// state read by the restore search). A state read wins: "not started" after a press is no check.
export const profileHasCheck = ({lastState = null, started = false, marked = false} = {}) =>
  lastState ? lastState !== NOT_STARTED : started === true || marked === true;

// open: {network, hasId} of the open profile. others: [{network, hasId, hasCheck}] of the other
// profiles on this phone, or null while they are not read (then nothing new is offered).
// Returns {offerValuId (Rule 3), startCheck (Rules 1 and 2: "Verify your identity"), continueCheck
// (Rule 1: the profile's own check, not finished or try again)}.
export const appRules = ({network, hasId}, others) => {
  const same = Array.isArray(others) ? others.filter(p => p.network === network) : null;
  return {
    offerValuId: !hasId && !!same && !same.some(p => p.hasId),
    startCheck: !!hasId && !!same && !same.some(p => p.hasCheck),
    continueCheck: !!hasId,
  };
};

// Whether the identity check row (or another entry) of this state shows. Other states are the
// status of a check: always.
export const identityRowAllowed = (state, rules) => {
  if (state === NOT_STARTED) return rules.startCheck;
  if (CONTINUE.includes(state)) return rules.continueCheck;
  return true;
};

// The look ({valuId, idOffer} of profileLook.js) that Home and the Valu ID sheet show:
// - a claim that started shows as its record until the record is stored (Continue on "Choose your
//   Valu ID": "Making your Valu ID" at once, never the old offer or "not made" row);
// - the offer: the stored one (Skip, the restore search's none) or a profile made with Add profile
//   (welcome kind 'created', no ID record), and only by Rule 3 (rules.offerValuId).
// look: null when the profile has no records. welcomeKind: state/welcomeState.js kind, or null.
export const shownLook = (look, {claim = null, welcomeKind = null, rules}) => {
  const own = look?.valuId ?? null;
  // A new claim after a refused or failed one shows over that record too.
  const valuId = claim && !(own && ID_SHOWN.includes(own.status)) ? claim : own;
  const offered = look?.idOffer === true || (welcomeKind === 'created' && !look?.valuId);
  const idOffer = !valuId && offered && rules.offerValuId === true;
  if (!look && !valuId && !idOffer) return null;
  return {name: null, icon: null, photo: null, idOfferFrom: null, ...look, valuId, idOffer};
};
