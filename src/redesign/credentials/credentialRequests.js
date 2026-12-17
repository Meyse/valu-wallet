// Credential requests that reached the wallet by scan or deeplink in this session: they open the
// redesigned sheets, and Home lists the ones still open ("Requests & Credentials"). Memory only:
// nothing of a request is written to storage. No server or push channel exists for them.
import {useEffect, useState} from 'react';
import {GenericRequest} from 'verus-typescript-primitives';
import {classifyRequest, REQUEST_KIND} from './credentialOffer';
import {isHumanPassCard, isIdentityCredentialCard} from './credentialFormat';

// The field of a Home row that marks it as this profile's offer of the identity check (the value is
// the profile's accountHash): Home fetches no second offer of that item while the row is open
// (humanPassOffer.js).
export const OFFER_MARKER = Object.freeze({humanPass: 'humanPassOf', identity: 'identityCredentialOf'});
export const offerMarkerOf = (card, accountHash) =>
  !accountHash
    ? null
    : isHumanPassCard(card)
      ? {[OFFER_MARKER.humanPass]: accountHash}
      : isIdentityCredentialCard(card)
        ? {[OFFER_MARKER.identity]: accountHash}
        : null;

// Home's order of the open rows (Max, 2026-12-17): the HumanPass first, then the identity
// credential, then the rest as they came (newest first).
const offerRank = r => (r[OFFER_MARKER.humanPass] ? 0 : r[OFFER_MARKER.identity] ? 1 : 2);
export const orderedRequests = list => [...list].sort((a, b) => offerRank(a) - offerRank(b));

export const ROUTE_FOR_KIND = {
  [REQUEST_KIND.offer]: 'RedesignReceiveCredential',
  [REQUEST_KIND.share]: 'RedesignShareRequest',
};

export const parseRequestHex = hex => {
  const request = new GenericRequest();
  request.fromBuffer(Buffer.from(hex, 'hex'), 0);
  return request;
};

// The redesign route for a parsed request (hex of a GenericRequest), or null for the old screens.
export function redesignRouteFor(hex) {
  try {
    return ROUTE_FOR_KIND[classifyRequest(parseRequestHex(hex))] ?? null;
  } catch (e) {
    return null;
  }
}

let open = [];
const listeners = new Set();
const emit = () => listeners.forEach(l => l(open));

// summary: {title, body, kind} as Home shows it; the sheet fills it once it knows the issuer.
export function rememberRequest(hex, summary = {}) {
  const existing = open.find(r => r.hex === hex);
  const kind = summary.kind ?? existing?.kind;
  open = [{...existing, ...summary, kind, hex, receivedAt: existing?.receivedAt ?? Date.now()}, ...open.filter(r => r.hex !== hex)];
  emit();
}

export function closeRequest(hex) {
  open = open.filter(r => r.hex !== hex);
  emit();
}

// Shares answered in this session, for Home activity ({key, title, at, signedOnly, itemName}); signedOnly: the request gave no response address. Memory only, like the open
// requests: nothing is stored, and the list clears with them (lock, account change). itemName: the
// name of the shared credential or pass ("HumanPass"), or null.
let shared = [];
const sharedListeners = new Set();
export function rememberShare(hex, requester, signedOnly = false, itemName = null) {
  const name = typeof itemName === 'string' && itemName ? itemName : null;
  shared = [{key: `share-${hex.slice(-16)}-${Date.now()}`, title: requester || 'The requester', at: Date.now(), signedOnly, itemName: name}, ...shared];
  sharedListeners.forEach(l => l(shared));
}

export function useSharedActivity() {
  const [list, setList] = useState(shared);
  useEffect(() => {
    sharedListeners.add(setList);
    setList(shared);
    return () => sharedListeners.delete(setList);
  }, []);
  return list;
}

export function clearRequests() {
  open = [];
  shared = [];
  emit();
  sharedListeners.forEach(l => l(shared));
}

export const openRequests = () => open;

export function useOpenRequests() {
  const [list, setList] = useState(open);
  useEffect(() => {
    listeners.add(setList);
    setList(open);
    return () => listeners.delete(setList);
  }, []);
  return list;
}

// The longest text a QR code holds (version 40, alphanumeric). A scan cannot be longer, and Paste
// takes no more than a scan: a longer text is refused before any parsing. (The deeplink saga's
// MAX_DEEPLINK_STRING_LENGTH of 2046 is disabled there because real requests can be longer.)
export const MAX_SCAN_TEXT_LENGTH = 4296;

// What a scanned or pasted text is: a wallet deeplink the parser takes, too long, or something else.
export function classifyScan(text) {
  if (typeof text === 'string' && text.length > MAX_SCAN_TEXT_LENGTH) return {kind: 'tooLong'};
  const value = String(text ?? '').trim();
  // verus:// requests and the older verus://x-callback-url links; the deeplink saga parses both.
  // (verus1:// and other handler schemes are not taken here.)
  if (/^verus:\/\/\S+$/i.test(value)) {
    return {kind: 'deeplink', value};
  }
  return {kind: 'unknown'};
}

// The checks the old DeepLink screen makes before it shows a generic request: the request network
// fits the open account, then validateGenericRequest (request signature, detail validators).
// Throws with the reason. Late imports: these modules use the Redux store and the network.
export async function validateIncomingRequest(request) {
  const store = require('../../store').default;
  const {assertRequestNetworkMatchesAccount} = require('../../utils/deeplink/requestAccounts');
  const {validateGenericRequest} = require('../../utils/deeplink/validator/envelopeValidator');
  assertRequestNetworkMatchesAccount(store.getState().authentication.activeAccount, request.isTestnet());
  await validateGenericRequest(request);
}

// The request's own time checks (the Authentication detail's expiry), the same ones the review
// makes. Run again at Accept and at Send: a request can expire while its sheet is open. Throws with
// the review's message.
export function assertRequestTimesValid(request) {
  const {assertAuthenticationRequestsNotExpired} = require('../../utils/deeplink/validator/authenticationRequestValidator');
  assertAuthenticationRequestsNotExpired(request);
}

// The longest a sheet waits for its check (request signature, download, issuer lookup).
export const CHECK_TIME_LIMIT_MS = 20000;

// Rejects with code TIMEOUT when the promise has not settled within ms. The check itself is not
// weakened: a late result is ignored, and the sheet offers Try again.
export function withTimeLimit(promise, ms = CHECK_TIME_LIMIT_MS) {
  let timer;
  const limit = new Promise((_, reject) => {
    timer = setTimeout(() => reject(Object.assign(new Error('The check took too long.'), {code: 'TIMEOUT'})), ms);
  });
  return Promise.race([promise, limit]).finally(() => clearTimeout(timer));
}

// "Could not check" rather than "checked and refused": a failure of the connection or of the server
// (no answer, a time-out, HTTP 408, 429 or 5xx), not of the request. The sheet offers Try again for
// these; Try again runs the whole check again, so only a check that completes and passes enables
// Accept or Continue.
const TRANSIENT_CODES = new Set(['TIMEOUT', 'ECONNABORTED', 'ERR_NETWORK', 'ETIMEDOUT', 'ECONNRESET', 'ECONNREFUSED', 'ENOTFOUND', 'EAI_AGAIN']);
const transientStatus = status => status === 408 || status === 429 || (status >= 500 && status <= 599);
export const isNetworkFailure = e => {
  if (!e) return false;
  if (TRANSIENT_CODES.has(e.code)) return true;
  if (transientStatus(Number(e.response?.status))) return true;
  // axios: a request sent that got no answer.
  if (e.isAxiosError === true && !e.response) return true;
  return /network (error|request failed)|timeout|timed out|status code (5\d\d|408|429)\b/i.test(e.message || '');
};
