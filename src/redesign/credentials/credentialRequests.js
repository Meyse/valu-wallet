// Credential requests that reached the wallet by scan or deeplink: they open the redesigned sheets,
// and Home lists the ones still open ("Requests & Credentials") and the shares sent (Activity).
// In memory for the open session, and kept per profile (Max 2026-12-17: "that should indeed
// survive"; see "Kept per profile" below), so an app restart shows them again. No server or push
// channel exists for them.
import {useEffect, useRef, useState} from 'react';
import {useSelector, useStore} from 'react-redux';
import createHash from 'create-hash';
import {GenericRequest} from 'verus-typescript-primitives';
import {classifyRequest, REQUEST_KIND} from './credentialOffer';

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

// owner: the account hash of the profile the caller (a sheet, the HumanPass offer) works for. A
// result that arrives after another profile or a lock took over goes nowhere: not into the memory
// of the next profile, not into its kept copy. null: no owner known (unit tests, no store).
const ownerIsCurrent = owner => {
  if (owner == null) return true;
  const a = lastScope?.getState?.()?.authentication;
  if (!a) return true;
  return a.signedIn === true && a.activeAccount?.accountHash === owner && (!keptScope || keptScope.accountHash === owner);
};

// summary: {title, body, kind} as Home shows it; the sheet fills it once it knows the issuer.
export function rememberRequest(hex, summary = {}, owner = null) {
  if (!ownerIsCurrent(owner)) return;
  const existing = open.find(r => r.hex === hex);
  const kind = summary.kind ?? existing?.kind;
  const entry = {...existing, ...summary, kind, hex, receivedAt: existing?.receivedAt ?? Date.now()};
  open = [entry, ...open.filter(r => r.hex !== hex)];
  closed.delete(hex);
  emit();
  // Kept only once the sheet's check named it (a request still being checked has no row).
  if (entry.title) keep(doc => ({...doc, open: [keptOpenOf(entry), ...doc.open.filter(r => r.hex !== hex)]}));
}

export function closeRequest(hex) {
  open = open.filter(r => r.hex !== hex);
  closed.add(hex);
  emit();
  keep(doc => ({...doc, open: doc.open.filter(r => r.hex !== hex)}));
}

// Shares answered, for Home activity ({key, title, at, signedOnly, itemName}); signedOnly: the
// request gave no response address. itemName: the name of the shared credential or pass
// ("HumanPass"), or null. Only the words of the row: never a shared value, never the response.
let shared = [];
const sharedListeners = new Set();
const emitShared = () => sharedListeners.forEach(l => l(shared));
export function rememberShare(hex, requester, signedOnly = false, itemName = null, owner = null) {
  if (!ownerIsCurrent(owner)) return;
  // A signed-only row says "Signed", never the item: its name is not kept.
  const name = !signedOnly && typeof itemName === 'string' && itemName ? itemName : null;
  const at = Date.now();
  const ref = requestRef(hex);
  const entry = {key: `share-${ref}-${at}`, title: requester || 'The requester', at, signedOnly: signedOnly === true, itemName: name};
  shared = [entry, ...shared];
  answered.set(ref, at);
  open = open.filter(r => r.hex !== hex);
  closed.add(hex);
  emitShared();
  emit();
  // One write: the Activity entry, the answered mark and the end of the open request.
  keep(doc => ({
    ...doc,
    open: doc.open.filter(r => r.hex !== hex),
    shared: [entry, ...doc.shared.filter(e => e.key !== entry.key)],
    answered: [{ref, at}, ...doc.answered.filter(a => a.ref !== ref)],
  }));
}

// The response address says the request has an answer already (HTTP 409): it is marked answered and
// leaves Home, without an Activity row (this wallet did not deliver it now).
export function markAnswered(hex, owner = null) {
  if (!ownerIsCurrent(owner)) return;
  const at = Date.now();
  const ref = requestRef(hex);
  answered.set(ref, at);
  open = open.filter(r => r.hex !== hex);
  closed.add(hex);
  emit();
  keep(doc => ({...doc, open: doc.open.filter(r => r.hex !== hex), answered: [{ref, at}, ...doc.answered.filter(a => a.ref !== ref)]}));
}

// The share request was answered from this wallet (this session, or kept for the profile): the
// Share sheet offers no second Send.
export const requestAnswered = hex => {
  try {
    return answered.has(requestRef(hex));
  } catch (e) {
    return false;
  }
};

export const sharedActivity = () => shared;

export function useSharedActivity() {
  const [list, setList] = useState(shared);
  useEffect(() => {
    sharedListeners.add(setList);
    setList(shared);
    return () => sharedListeners.delete(setList);
  }, []);
  return list;
}

// The memory of the session ends (lock, sign-out, account change). The kept copy of the profile
// stays; the next session of that profile reads it again.
export function clearRequests() {
  open = [];
  shared = [];
  answered.clear();
  closed.clear();
  keptScope = null;
  emit();
  emitShared();
  setKeptRead(null);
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

// ---- Kept per profile -------------------------------------------------------------------------
// Where: one data type (KEPT_REQUESTS_TYPE) of the profile's entry in the encrypted attestation
// file, the store of the accepted credentials (utils/nativeStore/attestationDataStorage.js). It is
// encrypted with the profile password, written under the file lock only while that profile is open
// (updateAttestationTypeForUser), re-encrypted at a password change, and removed with the profile
// and when its name is used for a new one. A locked app reads nothing. Plain AsyncStorage is not
// used: a request names the user's IDs and the Activity says whom they shared with.
// What:
//   open:     [{hex, kind, title, body, receivedAt, humanPass}]: the request as it came (to open it
//             again; every check of the sheet runs again then, as for a new scan) and the row's words.
//   shared:   [{key, title, at, signedOnly, itemName}]: the Activity row's words only.
//   answered: [{ref, at}]: a hash of each share request answered, so a copy offers no second Send.
// Bounds: the newest KEEP_SHARED_MAX shares and KEEP_ANSWERED_MAX marks (KEEP_ANSWERED_MAX_AGE_MS);
// the newest KEEP_OPEN_MAX open requests, none older than KEEP_OPEN_MAX_AGE_MS or past its own
// expiry. A read or write that fails changes nothing on screen: the rows of the session stay.
export const KEPT_REQUESTS_TYPE = 'valu_redesign_requests';
export const KEEP_SHARED_MAX = 50;
export const KEEP_OPEN_MAX = 20;
export const KEEP_OPEN_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;
export const KEEP_ANSWERED_MAX = 200;
export const KEEP_ANSWERED_MAX_AGE_MS = 90 * 24 * 60 * 60 * 1000;
// A deeplink request can be longer than a scan (MAX_SCAN_TEXT_LENGTH); a larger one is not kept.
const KEEP_HEX_MAX = 64 * 1024;

// ref -> time answered; hex of requests closed in this session (a later read of the kept copy, which
// may not have the close yet, does not bring them back).
const answered = new Map();
const closed = new Set();
// The open profile session the kept copy belongs to ({accountHash, sessionEpoch, getState}), set by
// useKeptRequests on Home. Without it nothing is read or written.
let keptScope = null;
// The last bound session: its getState tells whether a late result's profile is still open.
let lastScope = null;
// The session whose kept copy was read (or could not be read): until then Home fetches no HumanPass
// offer, as a kept one may be in that copy.
let keptRead = null;
const readListeners = new Set();
const setKeptRead = scope => {
  keptRead = scope;
  readListeners.forEach(l => l());
};

export const requestRef = hex => createHash('sha256').update(Buffer.from(String(hex), 'hex')).digest('hex').slice(0, 32);

const HEX_RE = /^[0-9a-f]+$/i;
const KINDS = ['offer', 'pass', 'credential', 'share'];
const keptText = (v, max = 200) => (typeof v === 'string' && v ? v.slice(0, max) : null);
const time = v => (Number.isFinite(v) && v > 0 ? v : null);

const keptOpenOf = r => ({
  hex: r.hex,
  kind: r.kind,
  title: keptText(r.title),
  body: keptText(r.body),
  receivedAt: r.receivedAt,
  humanPass: !!r.humanPassOf,
});

// The request's own expiry (no network): an expired request is not kept.
const requestTimesHold = hex => {
  try {
    assertRequestTimesValid(parseRequestHex(hex));
    return true;
  } catch (e) {
    return false;
  }
};

// The stored copy in the kept form: unknown fields and broken entries dropped, the bounds applied.
export function prunedKept(doc, now = Date.now()) {
  const d = doc && typeof doc === 'object' ? doc : {};
  const list = v => (Array.isArray(v) ? v : []);
  const answeredList = list(d.answered)
    .filter(a => typeof a?.ref === 'string' && /^[0-9a-f]{32}$/.test(a.ref) && time(a.at) && now - a.at < KEEP_ANSWERED_MAX_AGE_MS)
    .map(a => ({ref: a.ref, at: a.at}))
    .sort((a, b) => b.at - a.at)
    .slice(0, KEEP_ANSWERED_MAX);
  const answeredRefs = new Set(answeredList.map(a => a.ref));
  const sharedList = list(d.shared)
    .filter(e => typeof e?.key === 'string' && keptText(e.title) && time(e.at))
    .map(e => ({key: e.key.slice(0, 80), title: keptText(e.title), at: e.at, signedOnly: e.signedOnly === true, itemName: keptText(e.itemName)}))
    .sort((a, b) => b.at - a.at)
    .slice(0, KEEP_SHARED_MAX);
  const seen = new Set();
  const openList = list(d.open)
    .filter(r => typeof r?.hex === 'string' && r.hex.length <= KEEP_HEX_MAX && HEX_RE.test(r.hex) && KINDS.includes(r.kind) && keptText(r.title))
    .filter(r => time(r.receivedAt) && now - r.receivedAt < KEEP_OPEN_MAX_AGE_MS)
    .filter(r => !seen.has(r.hex) && seen.add(r.hex))
    .filter(r => !answeredRefs.has(requestRef(r.hex)) && redesignRouteFor(r.hex) && requestTimesHold(r.hex))
    .map(r => ({hex: r.hex, kind: r.kind, title: keptText(r.title), body: keptText(r.body), receivedAt: r.receivedAt, humanPass: r.humanPass === true}))
    .sort((a, b) => b.receivedAt - a.receivedAt)
    .slice(0, KEEP_OPEN_MAX);
  return {v: 1, open: openList, shared: sharedList, answered: answeredList};
}

const scopeIsCurrent = scope => {
  const a = scope?.getState?.()?.authentication;
  return !!a?.signedIn && a.activeAccount?.accountHash === scope.accountHash && (a.sessionEpoch || 0) === scope.sessionEpoch;
};

// Changes the kept copy of the open profile from the copy as it is stored now (under the file
// lock). Never throws; a failure keeps the session's rows as they are.
function keep(change) {
  const scope = keptScope;
  if (!scope || !scopeIsCurrent(scope)) return;
  try {
    const {updateAttestationTypeForUser} = require('../../actions/actions/attestations/dispatchers/attestations');
    Promise.resolve(updateAttestationTypeForUser(scope.accountHash, KEPT_REQUESTS_TYPE, stored => prunedKept(change(prunedKept(stored))))).catch(() => {});
  } catch (e) {
    // Not kept: the session's rows stay.
  }
}

// The profile's kept copy, read from the encrypted file itself (not from the Redux copy, which a
// profile switch fills only later in the sign-in) and decrypted with the password of this session.
// Throws when the file or the entry cannot be read.
async function readKeptCopy(scope) {
  const {loadAttestationData} = require('../../utils/nativeStore/attestationDataStorage');
  const {requestPassword} = require('../../utils/auth/authBox');
  const {decryptkey} = require('../../utils/seedCrypt');
  const all = await loadAttestationData();
  const encrypted = all?.[scope.accountHash]?.[KEPT_REQUESTS_TYPE];
  if (encrypted == null) return {};
  if (typeof encrypted !== 'string') throw new Error('unreadable');
  const password = await requestPassword({sessionScoped: true, accountHash: scope.accountHash, sessionEpoch: scope.sessionEpoch});
  const text = decryptkey(password, encrypted);
  if (text === false) throw new Error('unreadable');
  return JSON.parse(text);
}

// The kept copy of the open profile, merged into the session's lists (a request closed or answered
// in this session stays so). Resolves to true when it was read.
export async function loadKeptRequests(scope) {
  if (!scopeIsCurrent(scope)) return false;
  let doc;
  try {
    doc = await readKeptCopy(scope);
  } catch (e) {
    return false;
  }
  // The profile or the session changed during the read: nothing of it is shown.
  if (keptScope !== scope || !scopeIsCurrent(scope)) return false;
  const kept = prunedKept(doc);
  for (const a of kept.answered) if (!answered.has(a.ref)) answered.set(a.ref, a.at);
  const sharedKeys = new Set(shared.map(e => e.key));
  const addShared = kept.shared.filter(e => !sharedKeys.has(e.key));
  if (addShared.length) {
    shared = [...shared, ...addShared].sort((a, b) => b.at - a.at);
    emitShared();
  }
  const openHex = new Set(open.map(r => r.hex));
  const addOpen = kept.open
    .filter(r => !openHex.has(r.hex) && !closed.has(r.hex) && !answered.has(requestRef(r.hex)))
    .map(({humanPass, ...r}) => ({...r, route: redesignRouteFor(r.hex), ...(humanPass ? {humanPassOf: scope.accountHash} : null)}));
  if (addOpen.length) {
    open = [...open, ...addOpen].sort((a, b) => (b.receivedAt ?? 0) - (a.receivedAt ?? 0));
    emit();
    // A kept HumanPass offer is this profile's offer: Home checks it again when it shows it after
    // a Dismiss, and fetches no new one (no new record on the server) while it may still pass.
    const pass = addOpen.find(r => r.humanPassOf);
    if (pass) require('./humanPassOffer').keepHumanPassOffer(scope.accountHash, pass.hex);
  }
  // The kept copy drops what has expired or grown past the bounds.
  if (doc && Object.keys(doc).length > 0 && JSON.stringify(kept) !== JSON.stringify(doc)) keep(d => d);
  setKeptRead(scope);
  return true;
}

// Reads the kept copy of the bound session; a read that fails is tried again (KEEP_READ_TRIES, a
// short wait between). Only after that does the session count as read without it (Home then goes on:
// a kept copy that cannot be read must not hold the HumanPass offer back for good).
export const KEEP_READ_TRIES = 3;
export const KEEP_READ_RETRY_MS = 2000;
export function startKeptLoad(scope) {
  const run = (async () => {
    for (let i = 0; i < KEEP_READ_TRIES; i++) {
      if (keptScope !== scope || !scopeIsCurrent(scope)) return false;
      if (await loadKeptRequests(scope).catch(() => false)) return true;
      if (i < KEEP_READ_TRIES - 1) await new Promise(r => setTimeout(r, KEEP_READ_RETRY_MS));
    }
    if (keptScope === scope && scopeIsCurrent(scope)) setKeptRead(scope);
    return false;
  })();
  scope.loading = run;
  return run;
}

// Settles when the read of the bound session's kept copy has ended (the answered marks are known
// then). No bound session: at once.
export const keptRequestsSettled = () => Promise.resolve(keptScope?.loading).catch(() => {});

// True once the kept copy of this profile's open session was read (or could not be read after its tries).
export function useKeptRequestsRead(accountHash) {
  const [, setTick] = useState(0);
  useEffect(() => {
    const l = () => setTick(t => t + 1);
    readListeners.add(l);
    return () => readListeners.delete(l);
  }, []);
  return !!keptRead && keptRead.accountHash === accountHash && keptRead === keptScope;
}

// Binds the kept copy to a profile session ({accountHash, sessionEpoch, getState}); returns the unbind.
export function bindKeptRequests(scope) {
  keptScope = scope;
  lastScope = scope;
  return () => {
    if (keptScope === scope) keptScope = null;
  };
}

// Home: binds the kept copy to the open profile session and reads it when it changes (also after
// the attestation file of the profile is loaded at sign-in).
export function useKeptRequests() {
  const store = useStore();
  const signedIn = useSelector(s => s.authentication.signedIn === true);
  const accountHash = useSelector(s => s.authentication.activeAccount?.accountHash ?? null);
  const sessionEpoch = useSelector(s => s.authentication.sessionEpoch || 0);
  const encrypted = useSelector(s => s.attestation?.[KEPT_REQUESTS_TYPE] ?? null);
  const [scope, setScope] = useState(null);
  useEffect(() => {
    if (!signedIn || !accountHash) return undefined;
    const next = {accountHash, sessionEpoch, getState: store.getState};
    const unbind = bindKeptRequests(next);
    startKeptLoad(next);
    setScope(next);
    return unbind;
  }, [signedIn, accountHash, sessionEpoch, store]);
  // Read again when the kept copy changes (a write of this session).
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    if (scope && keptScope === scope) startKeptLoad(scope);
  }, [scope, encrypted]);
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
