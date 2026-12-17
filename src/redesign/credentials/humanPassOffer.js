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
// refused offer, with a growing gap: at a later Home focus, or by itself while Home stays in front.
// The open card is kept for the profile with the other open requests (credentialRequests.js), so
// after an app restart it is the kept offer (keepHumanPassOffer). No server text is ever shown.
import {DEEPLINK_PROTOCOL_URL_STRING, GenericRequest, VERUS_MOBILE_GENERIC_REQUEST_HANDLER_ID} from 'verus-typescript-primitives';
import {hasProof, isOfferDeeplink} from './proofOfPersonhoodStatus';
import {HUMANPASS_NAME, HUMANPASS_TYPE, isHumanPassCard} from './credentialFormat';
import {classifyRequest, readOffer, REQUEST_KIND} from './credentialOffer';
import {openRequests, parseRequestHex, rememberRequest, ROUTE_FOR_KIND, withTimeLimit} from './credentialRequests';
import {blocksMainnetInDev} from './devNetworkGuard';

// The body of POST /get-attestation that asks for the HumanPass.
export const HUMANPASS_REQUEST = Object.freeze({credential: 'humanpass'});
export {HUMANPASS_NAME, HUMANPASS_TYPE, isHumanPassCard};

// After a failed fetch or check: the next try waits at least this long (doubled each time, at most
// RETRY_MAX_MS). Home tries again by itself while it stays in front (useHumanPassOffer.js).
export const RETRY_MIN_MS = 60 * 1000;
export const RETRY_MAX_MS = 30 * 60 * 1000;
// A fetch that brought no offer made no record on the server. The usual cause: the Valu ID was just
// registered and the chain does not show this wallet as its owner yet ("identity not ready"). The
// first RETRY_QUICK_COUNT such tries come close together (5 s, 10 s, 20 s, 40 s), then the gaps above.
export const RETRY_QUICK_MS = 5 * 1000;
export const RETRY_QUICK_COUNT = 4;
const retryGap = (failures, quick = false) => {
  if (quick && failures <= RETRY_QUICK_COUNT) return RETRY_QUICK_MS * 2 ** Math.max(0, failures - 1);
  const n = quick ? failures - RETRY_QUICK_COUNT : failures;
  return Math.min(RETRY_MIN_MS * 2 ** Math.max(0, n - 1), RETRY_MAX_MS);
};

// For Home: in how many ms the next try may run by itself after a failure (0: now); RETRY_QUICK_MS
// while a run is in flight (asked again then); null when no try is due without a new Home focus: an
// offer is kept or shown, nothing ran yet, or a refused offer (its fetch made a record: the next
// fetch waits for a later Home focus, as before).
export function humanPassRetryIn(accountHash, now = Date.now()) {
  const last = memory.get(accountHash);
  if (last?.phase === 'inFlight') return RETRY_QUICK_MS;
  if (last?.phase !== 'failed' || (!last.quick && !last.hex)) return null;
  return Math.max(0, last.at + retryGap(last.failures, last.quick) - now);
}

// accountHash -> {phase: 'inFlight' | 'offered' | 'failed', hex (the kept offer, or null), failures,
// at}. Memory of this app run only.
const memory = new Map();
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
  memory.delete(accountHash);
  generations.set(accountHash, (generations.get(accountHash) ?? 0) + 1);
};

// A HumanPass offer kept for the profile from an earlier app run (credentialRequests.js, kept
// requests) is the offer of this profile: after a Dismiss it comes back at a later Home focus after
// its check, as the offer of a fetch in this run does, and no new one is fetched (no new record on
// the server) while it may still pass. An offer of this run that is known already stays.
export const keepHumanPassOffer = (accountHash, hex) => {
  if (!accountHash || typeof hex !== 'string' || memory.has(accountHash)) return;
  memory.set(accountHash, {phase: 'offered', hex, failures: 0, at: Date.now()});
};

// Check results that say "could not check" (ReceiveCredential.js RETRYABLE): the offer is kept.
const CHECK_NOT_FINISHED = new Set(['unverified', 'download', 'network', 'timeout']);

// The open HumanPass card of this profile, if any.
const cardOpenFor = accountHash => openRequests().some(r => r.humanPassOf === accountHash && r.title);
export const humanPassCardOpen = cardOpenFor;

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

// One signed POST /get-attestation for the HumanPass, for the profile and session of `scope`
// ({sessionScoped, accountHash, sessionEpoch}); guard() throws once another is active, before the
// request leaves and after the reply. Resolves to the offer hex; throws on any other reply
// ({error, success: false}, no deeplink, not an offer). The reply text is never shown.
export async function fetchHumanPassOffer({scope, guard}, valu) {
  guard();
  const reply = await valu.getValuAttestationStatus(HUMANPASS_REQUEST, {valuSessionScope: scope, valuGuard: guard});
  guard();
  if (!reply || reply.success === false || !isOfferDeeplink(reply.data)) throw new Error('no offer');
  return offerHexOf(reply.data);
}

const linkedIdsOfStore = async () => {
  const {requestServiceStoredData} = require('../../utils/auth/authBox');
  const {VERUSID_SERVICE_ID} = require('../../utils/constants/services');
  const {flattenLinkedIds} = require('./useLinkedIdentities');
  const data = await requestServiceStoredData(VERUSID_SERVICE_ID);
  return flattenLinkedIds(data?.linked_ids).map(i => i.iAddress);
};

/**
 * Shows the HumanPass offer card on Home when the rules above allow it. Call it at each Home focus
 * while the state is PROOF_READY and no HumanPass is stored (hasPass). Resolves to what it did:
 * 'shown', 'open' (a card is open), 'busy' (a fetch runs), 'wait' (after a failure, too soon),
 * 'stale' (the profile or session changed), 'failed', 'blocked' (dev mainnet guard), 'none'.
 * deps (tests): valu, check, linkedIds, hasProof, dev, now.
 */
export async function offerHumanPass({getState, hasPass = false}, deps = {}) {
  const now = deps.now ?? Date.now;
  const auth = getState().authentication;
  const account = auth?.activeAccount;
  const accountHash = account?.accountHash ?? null;
  if (!auth?.signedIn || !accountHash || hasPass) return 'none';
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

  const last = memory.get(accountHash);
  if (last?.phase === 'inFlight') return 'busy';
  if (cardOpenFor(accountHash)) return 'open';
  if (last?.phase === 'failed' && now() - last.at < retryGap(last.failures, last.quick)) return 'wait';
  // The offer of the last fetch, kept while it may still pass: shown again (after its check)
  // without a new record.
  const kept = last?.hex ?? null;

  // Writes for this profile only while its memory was not cleared meanwhile (profile removed, or
  // its name used again: clearHumanPassMemory).
  const generation = generations.get(accountHash) ?? 0;
  const write = entry => {
    if ((generations.get(accountHash) ?? 0) === generation) memory.set(accountHash, entry);
  };
  write({...last, phase: 'inFlight'});
  const failures = last?.phase === 'failed' ? last.failures : 0;
  let hex = kept;
  // keepHex: the check could not finish (connection, time limit): the same offer is checked again
  // next time, no new record. A refused offer is dropped: the next try fetches a new one.
  // quick: the fetch brought no offer (no record on the server): the first tries come soon.
  const fail = (keepHex = false, quick = false) => {
    write({phase: 'failed', hex: keepHex ? hex : null, failures: failures + 1, at: now(), quick});
    return 'failed';
  };
  try {
    if (!hex) {
      const {default: ValuProvider} = deps.valu ? {default: deps.valu} : require('../../utils/services/ValuProvider');
      hex = await fetchHumanPassOffer({scope, guard}, ValuProvider);
    }
  } catch (e) {
    if (e?.code === 'SESSION_CHANGED') {
      write(last ?? {phase: 'failed', hex: null, failures: 0, at: 0});
      return 'stale';
    }
    return fail(false, true);
  }
  // From here the offer exists on the server: it is kept for this profile (memory keyed by the
  // profile), also when the session changed meanwhile. It is shown only in a session of this
  // profile, after a full check against that session's linked IDs.
  const keep = () => write({phase: 'offered', hex, failures: 0, at: now()});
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
    // The offer must be the HumanPass (the reply of this request is nothing else).
    if (!isHumanPassCard(next.result?.card)) return fail();
    // Accepted or opened elsewhere meanwhile (a scan of the same pass): no second card.
    if ((await (deps.hasProof ?? hasProof)()) || cardOpenFor(accountHash)) {
      keep();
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
      title: card.issuer?.name || card.name,
      body: card.name,
      route: ROUTE_FOR_KIND[REQUEST_KIND.offer],
      humanPassOf: accountHash,
    }, accountHash);
    keep();
    return 'shown';
  } catch (e) {
    return fail();
  }
}
