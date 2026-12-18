// The HumanPass offer on Home (Phase 3, S7). Once the identity check is approved and a VerusID is
// linked (PROOF_READY), the wallet asks Valu for the HumanPass (POST /get-attestation with
// {credential: "humanpass"}). The reply is a verus:// deeplink of a signed offer request. The wallet
// checks it as the Receive sheet does (checkOfferRequest: request signature, hash, MMR, issuer
// signature, recipient, expiry). An offer of a fetch of this app run that the pinned Valu identity
// signed (VALU_HUMANPASS_ISSUER) is then stored at once, with the last checks of Accept (Max,
// 2026-12-18: no Receive sheet, no Accept); Home shows "Your HumanPass is ready". A HumanPass offer
// kept from an earlier app run (an open request row of an earlier version, or of a scan) stays an
// open request row, as before: its Receive sheet has Accept. Scans and deeplinks never come here.
//
// Each /get-attestation call makes a new record on the server, so the call is rare: at most one
// successful fetch per profile per app run, only while no HumanPass is stored and no offer card is
// open. The offer of that fetch is kept in memory: when its card went (Dismiss, Decline, lock) it
// comes back at a later Home focus without a new call, and a check that could not finish (no
// connection) is tried again on the same offer. A new call happens only after a failed fetch or a
// refused offer, with a growing gap: at a later Home focus, or by itself while Home stays in front.
// While the profile's Valu ID is still being made the gap is short and does not grow (ID_WAIT_MS),
// and the moment it is ready Home tries at once (Max, 2026-12-18: no long wait).
// The open card is kept for the profile with the other open requests (credentialRequests.js), so
// after an app restart it is the kept offer (keepHumanPassOffer). No server text is ever shown.
import {DEEPLINK_PROTOCOL_URL_STRING, GenericRequest, VERUS_MOBILE_GENERIC_REQUEST_HANDLER_ID} from 'verus-typescript-primitives';
import {hasProof, isOfferDeeplink, isProofEntry} from './proofOfPersonhoodStatus';
import {HUMANPASS_NAME, HUMANPASS_TYPE, isHumanPassCard} from './credentialFormat';
import {classifyRequest, OFFER_PROBLEM, readOffer, REQUEST_KIND} from './credentialOffer';
import {openRequests, parseRequestHex, rememberRequest, ROUTE_FOR_KIND, withTimeLimit} from './credentialRequests';
import {blocksMainnetInDev} from './devNetworkGuard';
import {acceptRefusal, buildStoreEntry, saveCredentialOnce} from './credentialStore';
import {isTestProfile} from '../../utils/deeplink/requestAccounts';

// The body of POST /get-attestation that asks for the HumanPass.
export const HUMANPASS_REQUEST = Object.freeze({credential: 'humanpass'});

// The Valu identity that signs the HumanPass, per network (the i-address of the checked issuer
// signature, signatureData.identityID). Home stores a fetched HumanPass by itself only when the
// identity of the open profile's network signed it; any other signer is refused. Source: the Valu
// API server code (routes/account.js, branch Staging1) and a chain lookup of each name (2026-12-18).
export const VALU_HUMANPASS_ISSUER = Object.freeze({
  VRSCTEST: 'iRausUgB2qZBkGg9ooE1VmbDApvGLi7AZg', // ValuAttestation.VRSCTEST@
  VRSC: 'i8mq7inkLvNRwYQNTtt3uaaJCs5YkKxjGg', // ValuLogin.VRSC@
});
export const valuIssuerFor = account => VALU_HUMANPASS_ISSUER[isTestProfile(account) ? 'VRSCTEST' : 'VRSC'];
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
// While the profile's Valu ID is still being made (Max, 2026-12-18; the app's own ID record, not
// the server text: Home passes waitingId), the server answers "no offer" until the chain has the ID
// and the app links it. Then each try comes ID_WAIT_MS after the last, with no growth, for at most
// ID_WAIT_TRIES tries (10 minutes); then the gaps above. The moment the ID is ready, Home tries at
// once (resetHumanPassWait). A try sends one signed request and no new sign-in challenge.
export const ID_WAIT_MS = 15 * 1000;
export const ID_WAIT_TRIES = 40;
const gapOf = last => (last.soon ? ID_WAIT_MS : retryGap(last.failures, last.quick));

// For Home: in how many ms the next try may run by itself after a failure (0: now); RETRY_QUICK_MS
// while a run is in flight (asked again then); null when no try is due without a new Home focus: an
// offer is kept or shown, nothing ran yet, or a refused offer (its fetch made a record: the next
// fetch waits for a later Home focus, as before).
export function humanPassRetryIn(accountHash, now = Date.now()) {
  const last = memory.get(accountHash);
  if (last?.phase === 'inFlight') return RETRY_QUICK_MS;
  if (last?.phase !== 'failed' || (!last.quick && !last.hex)) return null;
  return Math.max(0, last.at + gapOf(last) - now);
}

// The profile's Valu ID is ready now (Home, useHumanPassOffer.js): a wait after a fetch that
// brought no offer, or after an offer kept because the ID was not linked yet, ends; the next try
// runs at once and the gaps start again. A refused offer (its fetch made a record) still waits for
// a later Home focus, and a kept or shown offer stays as it is. Returns true when it ended a wait.
export function resetHumanPassWait(accountHash) {
  const last = memory.get(accountHash);
  if (last?.phase !== 'failed' || !(last.quick || last.idWait)) return false;
  memory.set(accountHash, {...last, failures: 0, idWaits: 0, soon: false, at: 0});
  return true;
}

// accountHash -> {phase: 'inFlight' | 'offered' | 'failed', hex (the kept offer, or null), own (hex
// came from a fetch of this app run: it may be stored by itself), failures, at, idWait (the last
// failure came while the Valu ID was being made: its wait ends when the ID is ready), soon (and
// the next try comes after ID_WAIT_MS), idWaits (such short tries so far)}. Memory of this app run only.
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
  if (reply?.success === false) {
    // The server answered and made no offer (for example the Valu ID is not on the chain yet).
    const e = new Error('no offer');
    e.code = 'NO_OFFER';
    throw e;
  }
  if (!reply || !isOfferDeeplink(reply.data)) throw new Error('no offer');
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
 * Gets the HumanPass on Home when the rules above allow it. Call it at each Home focus while the
 * state is PROOF_READY and no HumanPass is stored (hasPass). Resolves to what it did: 'stored' (the
 * fetched pass is in the wallet), 'shown' (a kept offer is an open request card again), 'open' (a
 * card is open), 'busy' (a fetch runs), 'wait' (after a failure, too soon), 'stale' (the profile or
 * session changed), 'failed', 'blocked' (dev mainnet guard), 'none'.
 * waitingId: the i-address of the profile's Valu ID while it is still being made, or not linked to
 * the profile yet (its record, state/profileLook.js), else null: a "no offer" answer, or an offer
 * for that ID, waits ID_WAIT_MS.
 * deps (tests): valu, check, linkedIds, hasProof, dev, now.
 */
export async function offerHumanPass({getState, hasPass = false, waitingId = null}, deps = {}) {
  const now = deps.now ?? Date.now;
  const auth = getState().authentication;
  const account = auth?.activeAccount;
  const accountHash = account?.accountHash ?? null;
  if (!auth?.signedIn || !accountHash || hasPass) return 'none';
  // A dev or QA build sends no mainnet request (devNetworkGuard.js); release builds do.
  if (blocksMainnetInDev(account, deps.dev)) return 'blocked';
  const scope = {sessionScoped: true, accountHash, sessionEpoch: auth.sessionEpoch || 0};
  // The memory of this profile at the start: a run that began before clearHumanPassMemory (profile
  // removed, or its name used again) writes nothing, in memory or in the store.
  const generation = generations.get(accountHash) ?? 0;
  const current = () => {
    const a = getState().authentication;
    return (
      !!a?.signedIn &&
      a.activeAccount?.accountHash === accountHash &&
      (a.sessionEpoch || 0) === scope.sessionEpoch &&
      (generations.get(accountHash) ?? 0) === generation
    );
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
  if (last?.phase === 'failed' && now() - last.at < gapOf(last)) return 'wait';
  // The offer of the last fetch, kept while it may still pass: shown again (after its check)
  // without a new record.
  const kept = last?.hex ?? null;

  // Writes for this profile only while its memory was not cleared meanwhile (profile removed, or
  // its name used again: clearHumanPassMemory).
  const write = entry => {
    if ((generations.get(accountHash) ?? 0) === generation) memory.set(accountHash, entry);
  };
  write({...last, phase: 'inFlight'});
  const failures = last?.phase === 'failed' ? last.failures : 0;
  const idWaits = (last?.phase === 'failed' && last.idWaits) || 0;
  let hex = kept;
  // own: the offer came from a fetch of this app run (not a kept request row of an earlier run).
  let own = kept ? last.own === true : true;
  // keepHex: the check could not finish (connection, time limit), or the store could not be read
  // or written: the same offer is tried again next time, no new record. A refused offer is
  // dropped: the next try fetches a new one.
  // quick: the fetch brought no offer (no record on the server): the first tries come soon.
  // idNotReady: the reply says the Valu ID is not ready, by the app's own record (waitingId): the
  // next try after ID_WAIT_MS, with no growth, for at most ID_WAIT_TRIES tries; the wait ends when
  // the ID is ready (resetHumanPassWait), also after those tries.
  const fail = (keepHex = false, quick = false, idNotReady = false) => {
    const idWait = idNotReady && !!waitingId;
    const soon = idWait && idWaits < ID_WAIT_TRIES;
    write({
      phase: 'failed',
      hex: keepHex ? hex : null,
      own: keepHex && own,
      failures: soon ? failures : failures + 1,
      idWaits: soon ? idWaits + 1 : idWaits,
      idWait,
      soon,
      at: now(),
      quick,
    });
    return 'failed';
  };
  try {
    if (!hex) {
      const {default: ValuProvider} = deps.valu ? {default: deps.valu} : require('../../utils/services/ValuProvider');
      hex = await fetchHumanPassOffer({scope, guard}, ValuProvider);
      own = true;
    }
  } catch (e) {
    if (e?.code === 'SESSION_CHANGED') {
      write(last ?? {phase: 'failed', hex: null, failures: 0, at: 0});
      return 'stale';
    }
    return fail(false, true, e?.code === 'NO_OFFER');
  }
  // From here the offer exists on the server: it is kept for this profile (memory keyed by the
  // profile), also when the session changed meanwhile. It is shown only in a session of this
  // profile, after a full check against that session's linked IDs.
  const keep = () => write({phase: 'offered', hex, own, failures: 0, at: now()});
  // The fetched HumanPass into the store, with the last checks of Accept (acceptRefusal) and the
  // entry of Accept, marked as stored by itself. "Not stored already" (a scan of the same pass, or a
  // pass from before) and the profile and session are checked again on the file itself, under its
  // lock (saveCredentialOnce). A store that cannot be read or written stores nothing and keeps the
  // offer for the next try. Written only for this profile and session.
  const storeOwn = async (result, recipientId) => {
    const card = result.card;
    // A card of it is open (a scan meanwhile): that sheet has Accept.
    if (cardOpenFor(accountHash)) {
      keep();
      return 'none';
    }
    if (acceptRefusal({hex, card})) return fail();
    let outcome;
    try {
      const entry = buildStoreEntry({...result, recipientId, auto: true});
      outcome = await saveCredentialOnce(entry, accountHash, {held: existing => Object.values(existing).some(isProofEntry), current});
    } catch (e) {
      return fail(true);
    }
    if (outcome !== 'stored') {
      keep();
      return outcome === 'held' ? 'none' : 'stale';
    }
    require('./identityNames').rememberIdentityName(result.signatureData?.systemID, card.issuer?.iAddress, card.issuer?.name);
    keep();
    return 'stored';
  };
  if (!current()) {
    keep();
    return 'stale';
  }
  try {
    let ownIdentityIds;
    try {
      ownIdentityIds = await (deps.linkedIds ?? linkedIdsOfStore)();
    } catch (e) {
      // The linked IDs could not be read: the same offer is checked again next time.
      return fail(true);
    }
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
    // An offer for the profile's new Valu ID that the app has not linked yet (the server saw the
    // chain first): kept, and checked again once the ID is linked, with no new record.
    if (next?.problem === OFFER_PROBLEM.notMine && waitingId && offer.requiredRecipient === waitingId) return fail(true, false, true);
    if (next?.phase !== 'ready') return fail(CHECK_NOT_FINISHED.has(next?.problem));
    // The offer must be the HumanPass (the reply of this request is nothing else).
    if (!isHumanPassCard(next.result?.card)) return fail();
    if (own) {
      // Stored by itself only when the Valu identity of this network signed it (the checked
      // signer). Any other signer is refused as a refused offer is.
      if (next.result.signatureData?.identityID !== valuIssuerFor(account)) return fail();
      return await storeOwn(next.result, offer.requiredRecipient);
    }
    const card = next.result.card;
    const {rememberIdentityName} = require('./identityNames');
    // Accepted or opened elsewhere meanwhile (a scan of the same pass): no second card.
    if ((await (deps.hasProof ?? hasProof)()) || cardOpenFor(accountHash)) {
      keep();
      return 'none';
    }
    if (!current()) {
      keep();
      return 'stale';
    }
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
