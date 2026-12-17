// The HumanPass offer on Home (Phase 3, S7). Once the identity check is approved and a VerusID is
// linked (PROOF_READY), the wallet asks Valu for the HumanPass (POST /get-attestation with
// {credential: "humanpass"}). The reply is a verus:// deeplink of a signed offer request. The wallet
// checks it as the Receive sheet does (checkOfferRequest: request signature, hash, MMR, issuer
// signature, recipient, expiry) and only then shows it as an open request card on Home; "See more"
// opens the Receive sheet, which has Accept.
//
// Each /get-attestation call makes a new record on the server, so the call is rare: at most one
// successful fetch per profile per app run, only while no HumanPass is stored and no offer card is
// open. The offer of that fetch is kept in memory: when its card went (Dismiss, Decline, lock) it
// comes back at a later Home focus without a new call, and a check that could not finish (no
// connection) is tried again on the same offer. A new call happens only after a failed fetch or a
// refused offer, at a later Home focus, with a growing gap. Nothing here is stored, and no server
// text is ever shown.
//
// Two offers (Max, 2026-12-17): the HumanPass and the full identity credential of the same check
// ("Valu Proof of Personhood", /get-attestation without `credential`). Each follows the rules above
// on its own (its own memory, row, back-off and stored item). The identity credential is fetched
// only once the HumanPass offer of this run is there (or a HumanPass is stored), so a new user sees
// the HumanPass first; it does not wait for the HumanPass to be accepted. Home lists the HumanPass
// row first (HomeRequests.js orderedRequests).
import {DEEPLINK_PROTOCOL_URL_STRING, GenericRequest, VERUS_MOBILE_GENERIC_REQUEST_HANDLER_ID} from 'verus-typescript-primitives';
import {hasHumanPass, hasIdentityCredential, isOfferDeeplink} from './proofOfPersonhoodStatus';
import {HUMANPASS_NAME, HUMANPASS_TYPE, isHumanPassCard, isIdentityCredentialCard, shownName} from './credentialFormat';
import {classifyRequest, readOffer, REQUEST_KIND} from './credentialOffer';
import {OFFER_MARKER, openRequests, parseRequestHex, rememberRequest, ROUTE_FOR_KIND, withTimeLimit} from './credentialRequests';
import {blocksMainnetInDev} from './devNetworkGuard';

// The body of POST /get-attestation that asks for the HumanPass. The identity credential is asked
// with no body (no `credential` field), as the old UI asks for it.
export const HUMANPASS_REQUEST = Object.freeze({credential: 'humanpass'});
export const IDENTITY_CREDENTIAL_REQUEST = undefined;
export {HUMANPASS_NAME, HUMANPASS_TYPE, isHumanPassCard};

// The two offers of the identity check. body: the request body; matches: the checked card is this
// item (the reply of the request is nothing else); stored: the item is in this profile's store;
// marker: the field of its Home row that names the profile (credentialRequests.js OFFER_MARKER).
export const OFFER = Object.freeze({humanPass: 'humanPass', identity: 'identity'});
const OFFERS = {
  [OFFER.humanPass]: {body: HUMANPASS_REQUEST, matches: isHumanPassCard, stored: () => hasHumanPass(), marker: OFFER_MARKER.humanPass},
  [OFFER.identity]: {body: IDENTITY_CREDENTIAL_REQUEST, matches: isIdentityCredentialCard, stored: () => hasIdentityCredential(), marker: OFFER_MARKER.identity},
};

// After a failed fetch or check: the next try waits at least this long (doubled each time, at most
// RETRY_MAX_MS), and only at a later Home focus.
export const RETRY_MIN_MS = 60 * 1000;
export const RETRY_MAX_MS = 30 * 60 * 1000;
const retryGap = failures => Math.min(RETRY_MIN_MS * 2 ** Math.max(0, failures - 1), RETRY_MAX_MS);

// `${offer}:${accountHash}` -> {phase: 'inFlight' | 'offered' | 'failed', hex (the kept offer, or
// null), failures, at}. Memory of this app run only.
const memory = new Map();
const keyOf = (offer, accountHash) => `${offer}:${accountHash}`;
// accountHash -> a number raised by clearHumanPassMemory: a run that began before it writes nothing.
const generations = new Map();
// Tests: a new app start.
export const resetHumanPassMemory = () => {
  memory.clear();
  generations.clear();
};
// The profile was removed, or its name (and so its hash) is used for a new profile: nothing of the
// old one stays (state/identityState.js clearIdentityRecord).
export const clearHumanPassMemory = accountHash => {
  Object.values(OFFER).forEach(offer => memory.delete(keyOf(offer, accountHash)));
  generations.set(accountHash, (generations.get(accountHash) ?? 0) + 1);
};

// Check results that say "could not check" (ReceiveCredential.js RETRYABLE): the offer is kept.
const CHECK_NOT_FINISHED = new Set(['unverified', 'download', 'network', 'timeout']);

// The open row of this offer for this profile, if any.
const rowOpenFor = (offer, accountHash) => openRequests().some(r => r[OFFERS[offer].marker] === accountHash && r.title);
export const humanPassCardOpen = accountHash => rowOpenFor(OFFER.humanPass, accountHash);

// The HumanPass offer of this run passed its check for the profile (kept in memory): the identity
// credential may be fetched. An offer whose check could not finish does not count, so the
// identity credential never shows before the HumanPass.
const humanPassFetched = accountHash => {
  const entry = memory.get(keyOf(OFFER.humanPass, accountHash));
  return !!entry?.hex && entry.checked === true;
};

// The deeplink of the reply as the hex of its GenericRequest (as the deeplink saga parses it: the
// internal handler scheme reads as verus://). Throws unless it is one credential offer.
export function offerHexOf(deeplink) {
  if (!isOfferDeeplink(deeplink)) throw new Error('not an offer');
  const internal = `${DEEPLINK_PROTOCOL_URL_STRING}${VERUS_MOBILE_GENERIC_REQUEST_HANDLER_ID}://`;
  const uri = deeplink.startsWith(internal) ? deeplink.replace(internal, `${DEEPLINK_PROTOCOL_URL_STRING}://`) : deeplink;
  const request = GenericRequest.fromWalletDeeplinkUri(uri);
  if (classifyRequest(request) !== REQUEST_KIND.offer) throw new Error('not an offer');
  return request.toBuffer().toString('hex');
}

// One signed POST /get-attestation for the offer (OFFER), for the profile and session of `scope`
// ({sessionScoped, accountHash, sessionEpoch}); guard() throws once another is active, before the
// request leaves and after the reply. Resolves to the offer hex; throws on any other reply
// ({error, success: false}, no deeplink, not an offer). The reply text is never shown.
export async function fetchOffer(offer, {scope, guard}, valu) {
  guard();
  const reply = await valu.getValuAttestationStatus(OFFERS[offer].body, {valuSessionScope: scope, valuGuard: guard});
  guard();
  if (!reply || reply.success === false || !isOfferDeeplink(reply.data)) throw new Error('no offer');
  return offerHexOf(reply.data);
}
export const fetchHumanPassOffer = (args, valu) => fetchOffer(OFFER.humanPass, args, valu);

const linkedIdsOfStore = async () => {
  const {requestServiceStoredData} = require('../../utils/auth/authBox');
  const {VERUSID_SERVICE_ID} = require('../../utils/constants/services');
  const {flattenLinkedIds} = require('./useLinkedIdentities');
  const data = await requestServiceStoredData(VERUSID_SERVICE_ID);
  return flattenLinkedIds(data?.linked_ids).map(i => i.iAddress);
};

/**
 * Shows the HumanPass offer row on Home when the rules above allow it. Call it at each Home focus
 * while the state is PROOF_READY and no HumanPass is stored (hasPass); keptOnly (state DONE, the
 * identity credential was accepted first): only the kept offer of this run shows again, nothing is
 * fetched. Resolves to what it did: 'shown', 'open' (a row is open), 'busy' (a fetch runs), 'wait'
 * (after a failure, too soon), 'stale' (the profile or session changed), 'failed', 'blocked' (dev
 * mainnet guard), 'none'. deps (tests): valu, check, linkedIds, hasStored, dev, now.
 */
export const offerHumanPass = ({getState, hasPass = false, keptOnly = false}, deps = {}) =>
  offerItem(OFFER.humanPass, {getState, stored: hasPass, keptOnly}, deps);

/**
 * The identity credential's row, by the same rules, at PROOF_READY or DONE while no identity
 * credential is stored (hasCredential). Fetched only once the HumanPass offer of this run is there
 * or a HumanPass is stored (hasPass); else 'later'.
 */
export function offerIdentityCredential({getState, hasCredential = false, hasPass = false}, deps = {}) {
  const accountHash = getState().authentication?.activeAccount?.accountHash ?? null;
  if (!hasCredential && accountHash && !hasPass && !humanPassFetched(accountHash)) return Promise.resolve('later');
  return offerItem(OFFER.identity, {getState, stored: hasCredential}, deps);
}

async function offerItem(offerKind, {getState, stored = false, keptOnly = false}, deps = {}) {
  const def = OFFERS[offerKind];
  const now = deps.now ?? Date.now;
  const auth = getState().authentication;
  const account = auth?.activeAccount;
  const accountHash = account?.accountHash ?? null;
  if (!auth?.signedIn || !accountHash || stored) return 'none';
  const cardOpenFor = hash => rowOpenFor(offerKind, hash);
  const key = keyOf(offerKind, accountHash);
  // A dev or QA build sends no mainnet request (devNetworkGuard.js); release builds do.
  if (blocksMainnetInDev(account, deps.dev)) return 'blocked';
  const scope = {sessionScoped: true, accountHash, sessionEpoch: auth.sessionEpoch || 0};
  const current = () => {
    const a = getState().authentication;
    return !!a?.signedIn && a.activeAccount?.accountHash === accountHash && (a.sessionEpoch || 0) === scope.sessionEpoch;
  };
  const guard = () => {
    if (!current()) {
      const e = new Error('The profile changed.');
      e.code = 'SESSION_CHANGED';
      throw e;
    }
  };

  const last = memory.get(key);
  if (last?.phase === 'inFlight') return 'busy';
  if (cardOpenFor(accountHash)) return 'open';
  if (last?.phase === 'failed' && now() - last.at < retryGap(last.failures)) return 'wait';
  // The offer of the last fetch, kept while it may still pass: shown again (after its check)
  // without a new record.
  const kept = last?.hex ?? null;
  if (keptOnly && !kept) return 'none';

  // Writes for this profile only while its memory was not cleared meanwhile (profile removed, or
  // its name used again: clearHumanPassMemory).
  const generation = generations.get(accountHash) ?? 0;
  const write = entry => {
    if ((generations.get(accountHash) ?? 0) === generation) memory.set(key, entry);
  };
  write({...last, phase: 'inFlight'});
  const failures = last?.phase === 'failed' ? last.failures : 0;
  let hex = kept;
  // keepHex: the check could not finish (connection, time limit): the same offer is checked again
  // next time, no new record. A refused offer is dropped: the next try fetches a new one.
  const fail = (keepHex = false) => {
    write({phase: 'failed', hex: keepHex ? hex : null, checked: keepHex && hex === kept && last?.checked === true, failures: failures + 1, at: now()});
    return 'failed';
  };
  try {
    // A new record only for a profile whose store holds no such item (also an entry the card list
    // cannot read, such as an old UI proof).
    if (!hex && (await (deps.hasStored ?? def.stored)())) {
      write(last ?? {phase: 'failed', hex: null, failures: 0, at: 0});
      return 'none';
    }
    if (!hex) {
      const {default: ValuProvider} = deps.valu ? {default: deps.valu} : require('../../utils/services/ValuProvider');
      hex = await fetchOffer(offerKind, {scope, guard}, ValuProvider);
    }
  } catch (e) {
    if (e?.code === 'SESSION_CHANGED') {
      write(last ?? {phase: 'failed', hex: null, failures: 0, at: 0});
      return 'stale';
    }
    return fail();
  }
  // From here the offer exists on the server: it is kept for this profile (memory keyed by the
  // profile), also when the session changed meanwhile. It is shown only in a session of this
  // profile, after a full check against that session's linked IDs.
  // checked: the offer passed its full check in this run (set by the shown path below).
  const keep = (checked = last?.checked === true && hex === kept) => write({phase: 'offered', hex, checked, failures: 0, at: now()});
  if (!current()) {
    keep();
    return 'stale';
  }
  try {
    const {isTestProfile} = require('../../utils/deeplink/requestAccounts');
    const ownIdentityIds = await (deps.linkedIds ?? linkedIdsOfStore)();
    if (!current()) {
      keep();
      return 'stale';
    }
    const check = deps.check ?? require('./ReceiveCredential').checkOfferRequest;
    const offer = readOffer(parseRequestHex(hex));
    let next;
    try {
      next = await withTimeLimit(check({hex, offer, ownIdentityIds, accountIsTestnet: isTestProfile(account)}));
    } catch (e) {
      return fail(true);
    }
    if (!current()) {
      keep();
      return 'stale';
    }
    if (next?.phase !== 'ready') return fail(CHECK_NOT_FINISHED.has(next?.problem));
    // The offer must be the item asked for (the reply of this request is nothing else).
    if (!def.matches(next.result?.card)) return fail();
    // Accepted or opened elsewhere meanwhile (a scan of the same item): no second row.
    if ((await (deps.hasStored ?? def.stored)()) || cardOpenFor(accountHash)) {
      keep(true);
      return 'none';
    }
    if (!current()) {
      keep();
      return 'stale';
    }
    const card = next.result.card;
    const {rememberIdentityName} = require('./identityNames');
    rememberIdentityName(next.result.signatureData?.systemID, card.issuer?.iAddress, card.issuer?.name);
    rememberRequest(hex, {
      kind: card.kind,
      title: card.issuer?.name || shownName(card),
      body: shownName(card),
      route: ROUTE_FOR_KIND[REQUEST_KIND.offer],
      [def.marker]: accountHash,
    });
    keep(true);
    return 'shown';
  } catch (e) {
    return fail();
  }
}
