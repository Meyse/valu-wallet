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
// comes back at a later Home focus without a new call. A new call happens only after a failed fetch
// or a failed check, at a later Home focus, with a growing gap. Nothing here is stored, and no server
// text is ever shown.
import {DEEPLINK_PROTOCOL_URL_STRING, GenericRequest, VERUS_MOBILE_GENERIC_REQUEST_HANDLER_ID} from 'verus-typescript-primitives';
import {HUMANPASS_NAME, HUMANPASS_TYPE, isOfferDeeplink} from './proofOfPersonhoodStatus';
import {classifyRequest, readOffer, REQUEST_KIND} from './credentialOffer';
import {openRequests, parseRequestHex, rememberRequest, ROUTE_FOR_KIND, withTimeLimit} from './credentialRequests';
import {blocksMainnetInDev} from './devNetworkGuard';

// The body of POST /get-attestation that asks for the HumanPass.
export const HUMANPASS_REQUEST = Object.freeze({credential: 'humanpass'});
export {HUMANPASS_NAME, HUMANPASS_TYPE};

// A described card (credentialFormat.describeCredential) or a stored entry is the HumanPass: its
// name or its type says so.
export const isHumanPassCard = card => card?.name === HUMANPASS_NAME || card?.type === HUMANPASS_TYPE;

// After a failed fetch or check: the next try waits at least this long (doubled each time, at most
// RETRY_MAX_MS), and only at a later Home focus.
export const RETRY_MIN_MS = 60 * 1000;
export const RETRY_MAX_MS = 30 * 60 * 1000;
const retryGap = failures => Math.min(RETRY_MIN_MS * 2 ** Math.max(0, failures - 1), RETRY_MAX_MS);

// accountHash -> {phase: 'inFlight' | 'offered' | 'failed', hex?, failures, at}. Memory of this
// app run only.
const memory = new Map();
// Tests: a new app start.
export const resetHumanPassMemory = () => memory.clear();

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
 * deps (tests): valu, check, linkedIds, dev, now.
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
  const kept = last?.phase === 'offered' ? last.hex : null;
  if (!kept && last?.phase === 'failed' && now() - last.at < retryGap(last.failures)) return 'wait';

  memory.set(accountHash, {...last, phase: 'inFlight'});
  const failures = last?.phase === 'failed' ? last.failures : 0;
  const fail = () => {
    memory.set(accountHash, {phase: 'failed', failures: failures + 1, at: now()});
    return 'failed';
  };
  let hex = kept;
  try {
    if (!hex) {
      const {default: ValuProvider} = deps.valu ? {default: deps.valu} : require('../../utils/services/ValuProvider');
      hex = await fetchHumanPassOffer({scope, guard}, ValuProvider);
    }
  } catch (e) {
    if (e?.code === 'SESSION_CHANGED') {
      memory.set(accountHash, last ?? {phase: 'failed', failures: 0, at: 0});
      return 'stale';
    }
    return fail();
  }
  // From here the offer exists on the server: it is kept for this profile, also when the profile
  // changed meanwhile (it is shown only once this profile is open again, after its own check).
  const keep = () => memory.set(accountHash, {phase: 'offered', hex, failures: 0, at: now()});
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
    const next = await withTimeLimit(check({hex, offer, ownIdentityIds, accountIsTestnet: isTestProfile(account)}));
    if (!current()) {
      keep();
      return 'stale';
    }
    // A refused offer is never shown; the next try fetches a new one. The offer must be the
    // HumanPass (the reply of this request is nothing else).
    if (next?.phase !== 'ready' || !isHumanPassCard(next.result?.card)) return fail();
    const card = next.result.card;
    const {rememberIdentityName} = require('./identityNames');
    rememberIdentityName(next.result.signatureData?.systemID, card.issuer?.iAddress, card.issuer?.name);
    rememberRequest(hex, {
      kind: card.kind,
      title: card.issuer?.name || card.name,
      body: card.name,
      route: ROUTE_FOR_KIND[REQUEST_KIND.offer],
      humanPassOf: accountHash,
    });
    keep();
    return 'shown';
  } catch (e) {
    return fail();
  }
}
