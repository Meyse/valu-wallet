// Credential requests that reached the wallet by scan or deeplink: they open the redesigned sheets,
// and Home lists the ones still open ("Requests & Credentials") and the shares sent (Activity).
// In memory for the open session, and kept per profile (Max 2026-12-17: "that should indeed
// survive"; see "Kept per profile" below), so an app restart shows them again. No server or push
// channel exists for them.
import {useEffect, useMemo, useRef, useState} from 'react';
import {AppState} from 'react-native';
import {useSelector, useStore} from 'react-redux';
import createHash from 'create-hash';
import {GenericRequest} from 'verus-typescript-primitives';
import {REQUEST_KIND} from './credentialOffer';

export const ROUTE_FOR_KIND = {
  [REQUEST_KIND.offer]: 'RedesignReceiveCredential',
  [REQUEST_KIND.share]: 'RedesignShareRequest',
};

export const parseRequestHex = hex => {
  const request = new GenericRequest();
  request.fromBuffer(Buffer.from(hex, 'hex'), 0);
  return request;
};

// The registry of the request types (late import: it draws, and this file is also used without UI).
const registry = () => require('../requests/registry');

// The redesign route for a request kept as bytes (hex of a GenericRequest, or of the older link named by
// `link`), or null for the old screens (requests/registry.js).
export const redesignRouteFor = (hex, link = null) => registry().routeForSource({hex, link});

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
// link: the deeplink id of an older link (no GenericRequest). A request that holds a key that spends is
// never remembered (requests/registry.js, `secret`).
export function rememberRequest(hex, summary = {}, owner = null) {
  if (!ownerIsCurrent(owner)) return;
  if (registry().holdsSecret({hex, link: summary.link})) return;
  const existing = open.find(r => r.hex === hex);
  const kind = summary.kind ?? existing?.kind;
  const entry = {...existing, ...summary, kind, hex, receivedAt: existing?.receivedAt ?? Date.now()};
  open = [entry, ...open.filter(r => r.hex !== hex)];
  closed.delete(requestRef(hex));
  emit();
  // Kept only once the sheet's check named it (a request still being checked has no row).
  if (entry.title) keep(doc => ({...doc, open: [keptOpenOf(entry), ...doc.open.filter(r => r.hex !== hex)]}));
}

// The user left a request before its check had named it: it has no row, and a kept copy stays.
export function dropUnnamedRequest(hex) {
  if (!open.some(r => r.hex === hex && !r.title)) return;
  open = open.filter(r => r.hex !== hex);
  emit();
}

export function closeRequest(hex) {
  open = open.filter(r => r.hex !== hex);
  closed.add(requestRef(hex));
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
  // A signed-only row says "Signed", never the item: its name is not kept.
  const name = !signedOnly && typeof itemName === 'string' && itemName ? itemName : null;
  rememberActivity(hex, {title: requester || 'The requester', signedOnly: signedOnly === true, itemName: name}, owner);
}

// A request of another type is answered (requests/RequestSheet.js). line: the words of its Activity row,
// or null for no row. repeats: it may be answered again (a standing QR code): no answered mark.
// tx: the transactions that went out for it ([{txid, systemId}]): a later look at the same request can name them.
export function rememberAnswered(hex, {requester, line, repeats = false, tx = []}, owner = null) {
  // The same transactions have their row already: this look only finished an earlier one.
  const had = tx.length > 0 && JSON.stringify(sentFor(hex)) === JSON.stringify(tx);
  if (!line || had) return markAnswered(hex, owner, repeats, tx);
  return rememberActivity(hex, {title: requester || 'The requester', signedOnly: false, itemName: null, line}, owner, repeats, tx);
}

// The transactions that went out for this very request the last time ([{txid, systemId}]), by the hash of its bytes, or
// null. Apart from the Activity rows, which leave the list as new ones come.
const sentTx = new Map(); // ref -> {at, tx}
export const sentFor = hex => sentTx.get(requestRef(hex))?.tx ?? null;
// When they went out (ms), or null.
export const sentAt = hex => sentTx.get(requestRef(hex))?.at ?? null;
// Notes them in memory; returns the same change for the kept copy.
const noteSent = (ref, at, tx) => {
  if (!tx.length) return doc => doc.sent ?? [];
  sentTx.set(ref, {at, tx});
  return doc => [{ref, at, tx}, ...(doc.sent ?? []).filter(s => s.ref !== ref)];
};

// The newest Activity row of this very request ({at, line}), by the hash of its bytes, or null.
export const lastActivityOf = hex => shared.find(e => e.key.startsWith(`share-${requestRef(hex)}-`)) ?? null;

function rememberActivity(hex, words, owner, repeats = false, tx = []) {
  if (!ownerIsCurrent(owner)) return;
  const at = Date.now();
  const ref = requestRef(hex);
  const entry = {key: `share-${ref}-${at}`, at, ...words};
  shared = [entry, ...shared];
  const withSent = noteSent(ref, at, tx);
  if (!repeats) answered.set(ref, at);
  endProgress(ref);
  open = open.filter(r => r.hex !== hex);
  closed.add(requestRef(hex));
  emitShared();
  emit();
  // One write: the Activity entry, the answered mark and the end of the open request.
  keep(doc => ({
    ...doc,
    open: doc.open.filter(r => r.hex !== hex),
    shared: [entry, ...doc.shared.filter(e => e.key !== entry.key)],
    answered: repeats ? doc.answered : withAnswered(doc, ref, at),
    progress: withoutProgress(doc, ref),
    sent: withSent(doc),
  }));
}

// The response address says the request has an answer already (HTTP 409): it is marked answered and
// leaves Home, without an Activity row (this wallet did not deliver it now). tx: what went out for it before.
export function markAnswered(hex, owner = null, repeats = false, tx = []) {
  if (!ownerIsCurrent(owner)) return;
  const at = Date.now();
  const ref = requestRef(hex);
  const withSent = noteSent(ref, at, tx);
  if (!repeats) answered.set(ref, at);
  endProgress(ref);
  open = open.filter(r => r.hex !== hex);
  closed.add(requestRef(hex));
  emit();
  keep(doc => ({
    ...doc,
    open: doc.open.filter(r => r.hex !== hex),
    answered: repeats ? doc.answered : withAnswered(doc, ref, at),
    progress: withoutProgress(doc, ref),
    sent: withSent(doc),
  }));
}

// ---- A request that sent a transaction and is not answered yet (requests/runRequest.js) ----------
// {ref, at, data}: data = {identityKey, steps: {[step key]: {done, choice, state, value}}} says which
// steps are done, which broadcast and what they returned (a txid), never a key. It is written BEFORE a
// broadcast and again after it, so neither a retry, nor a second look at the request, nor an app restart
// sends the transaction twice. In the kept copy of the profile, as the open requests. It has no age and
// no count limit, and the answered mark of such a request (`tx`) has none either: a mark that goes away
// would let a payment go out again.
const progress = new Map(); // ref -> data
// Refs whose progress ended in this session. A read of the kept copy that began before the end still has it, and must
// not bring it back: the request would then finish a second time (a claimed link has no answered mark that stops it).
const ended = new Set();
const endProgress = ref => {
  progress.delete(ref);
  ended.add(ref);
};
const withoutProgress = (doc, ref) => (doc.progress || []).filter(p => p.ref !== ref);
const withAnswered = (doc, ref, at) => [
  {ref, at, ...((doc.progress || []).some(p => p.ref === ref) || doc.answered.some(a => a.ref === ref && a.tx) ? {tx: true} : null)},
  ...doc.answered.filter(a => a.ref !== ref),
];

export const progressOf = hex => progress.get(requestRef(hex)) ?? null;

// A result that could not be written stays in the memory of the session: it counts over the file.
const newerProgress = (stored, memory) => {
  if (!stored) return null;
  const steps = {...stored.steps};
  for (const [key, step] of Object.entries(memory?.steps ?? {})) if (step.state === 'sent' && steps[key]?.state !== 'sent') steps[key] = step;
  return {...stored, steps};
};

// Changes it in one write under the file lock. change({data, answered}) gets what the file holds NOW
// (also what this session never read) and returns the new data, or null for none; it throws to refuse,
// and then nothing is written. Resolves to {ok, data} or {ok: false, error}. Not ok: the caller must not
// broadcast. sent: for a result that is a fact already, the data the session keeps when the write fails.
export async function changeProgress(hex, change, owner = null, {sent = null} = {}) {
  const scope = keptScope;
  if (!ownerIsCurrent(owner) || !scope || !scopeIsCurrent(scope)) return {ok: false, error: new Error('No open profile.')};
  const ref = requestRef(hex);
  let data = null;
  let found = null;
  try {
    const {updateAttestationTypeForUser} = require('../../actions/actions/attestations/dispatchers/attestations');
    await updateAttestationTypeForUser(scope.accountHash, KEPT_REQUESTS_TYPE, stored => {
      const doc = prunedKept(stored);
      const now = (doc.progress || []).find(p => p.ref === ref)?.data ?? null;
      found = newerProgress(now, progress.get(ref));
      data = change({data: found, answered: doc.answered.some(a => a.ref === ref)});
      return prunedKept({...doc, progress: [...(data ? [{ref, at: Date.now(), data}] : []), ...withoutProgress(doc, ref)]});
    });
  } catch (error) {
    // What the file holds is known from now on, also when this session had not read it.
    if (scopeIsCurrent(scope) && (sent || found)) progress.set(ref, sent ?? found);
    return {ok: false, error};
  }
  if (!scopeIsCurrent(scope)) return {ok: false, error: new Error('The profile changed.')};
  if (data) {
    progress.set(ref, data);
    ended.delete(ref);
  } else endProgress(ref);
  return {ok: true, data};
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
  progress.clear();
  ended.clear();
  sentTx.clear();
  closed.clear();
  keptScope = null;
  emit();
  emitShared();
  setKeptRead(null);
}

// The time (ms) a request expires, or null.
const expiryOf = ({hex, link}) => {
  if (link) return null;
  try {
    const times = parseRequestHex(hex).details.map(d => (d.data?.hasExpiryTime?.() ? d.data.expiryTime.toNumber() * 1000 : null)).filter(Number.isFinite);
    return times.length ? Math.min(...times) : null;
  } catch (e) {
    return null;
  }
};

export const openRequests = (now = Date.now()) =>
  open.filter(r => {
    const expires = expiryOf(r);
    return expires == null || expires > now;
  });

// The open requests that have not expired; one that expires while Home shows it leaves by itself.
export function useOpenRequests() {
  const [list, setList] = useState(open);
  useEffect(() => {
    listeners.add(setList);
    setList(open);
    return () => listeners.delete(setList);
  }, []);
  const times = useMemo(() => list.map(expiryOf), [list]);
  // The clock moves at the next expiry and when the app comes to the front (a timer stops behind).
  const [now, setNow] = useState(() => Date.now());
  const next = times.reduce((soonest, t) => (t != null && t > now && (soonest == null || t < soonest) ? t : soonest), null);
  useEffect(() => {
    if (next == null) return undefined;
    const tick = () => setNow(Date.now());
    // setTimeout takes at most 2^31 - 1 ms; a later expiry waits in steps.
    const timer = setTimeout(tick, Math.min(Math.max(next - Date.now(), 0) + 1, 2 ** 31 - 1));
    const sub = AppState.addEventListener('change', state => state === 'active' && tick());
    return () => {
      clearTimeout(timer);
      sub.remove();
    };
  }, [next, now]);
  return useMemo(() => list.filter((r, i) => times[i] == null || times[i] > now), [list, times, now]);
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
//   shared:   [{key, title, at, signedOnly, itemName, line}]: the Activity row's words only.
//   sent:     [{ref, at, tx}]: the transactions that went out for a request (tx: [{txid, systemId}]), by a hash of it,
//             never the request itself: a later look names them. The newest KEEP_SENT_MAX.
//   answered: [{ref, at}]: a hash of each request answered, so a copy offers no second Send.
//   progress: [{ref, at, data}]: a request that sent a transaction and is not answered yet (above).
// Bounds: the newest KEEP_SHARED_MAX shares and KEEP_ANSWERED_MAX marks (KEEP_ANSWERED_MAX_AGE_MS);
// the newest KEEP_OPEN_MAX open requests, none older than KEEP_OPEN_MAX_AGE_MS or past its own
// expiry. A read or write that fails changes nothing on screen: the rows of the session stay.
export const KEPT_REQUESTS_TYPE = 'valu_redesign_requests';
export const KEEP_SHARED_MAX = 50;
export const KEEP_OPEN_MAX = 20;
export const KEEP_OPEN_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;
export const KEEP_ANSWERED_MAX = 200;
export const KEEP_SENT_MAX = 500;
export const KEEP_ANSWERED_MAX_AGE_MS = 90 * 24 * 60 * 60 * 1000;
// A deeplink request can be longer than a scan (MAX_SCAN_TEXT_LENGTH); a larger one is not kept.
const KEEP_HEX_MAX = 64 * 1024;

// ref -> time answered; hex of requests closed in this session (a later read of the kept copy, which
// may not have the close yet, does not bring them back).
const answered = new Map();
const closed = new Set(); // requestRef of each: the bytes can hold a key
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
const isKind = kind => KINDS.includes(kind) || registry().isRequestKind(kind);
const keptText = (v, max = 200) => (typeof v === 'string' && v ? v.slice(0, max) : null);
const keptTx = v => (Array.isArray(v) ? v : []).filter(t => /^[0-9a-f]{64}$/.test(t?.txid) && keptText(t.systemId)).map(({txid, systemId}) => ({txid, systemId}));
const time = v => (Number.isFinite(v) && v > 0 ? v : null);

const keptOpenOf = r => ({
  hex: r.hex,
  kind: r.kind,
  title: keptText(r.title),
  body: keptText(r.body),
  receivedAt: r.receivedAt,
  humanPass: !!r.humanPassOf,
  ...(r.link ? {link: r.link} : null),
  ...(r.skipBackup ? {skipBackup: true} : null),
});

// The request's own expiry (no network): an expired request is not kept.
export const requestTimesHold = (hex, link) => {
  try {
    const source = registry().openSource({hex, link});
    if (source.link) source.link.assertInTime(source.request);
    else assertRequestTimesValid(source.request);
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
    .filter(a => typeof a?.ref === 'string' && /^[0-9a-f]{32}$/.test(a.ref) && time(a.at) && (a.tx === true || now - a.at < KEEP_ANSWERED_MAX_AGE_MS))
    .map(a => ({ref: a.ref, at: a.at, ...(a.tx === true ? {tx: true} : null)}))
    .sort((a, b) => b.at - a.at)
    // The marks of a sent transaction are never dropped (`tx`).
    .filter((a, i, all) => a.tx || all.slice(0, i).filter(b => !b.tx).length < KEEP_ANSWERED_MAX);
  const answeredRefs = new Set(answeredList.map(a => a.ref));
  const sharedList = list(d.shared)
    .filter(e => typeof e?.key === 'string' && keptText(e.title) && time(e.at))
    .map(e => ({key: e.key.slice(0, 80), title: keptText(e.title), at: e.at, signedOnly: e.signedOnly === true, itemName: keptText(e.itemName), ...(keptText(e.line) ? {line: keptText(e.line)} : null)}))
    .sort((a, b) => b.at - a.at)
    .slice(0, KEEP_SHARED_MAX);
  const seen = new Set();
  const openList = list(d.open)
    .filter(r => typeof r?.hex === 'string' && r.hex.length <= KEEP_HEX_MAX && HEX_RE.test(r.hex) && isKind(r.kind) && keptText(r.title))
    .filter(r => time(r.receivedAt) && now - r.receivedAt < KEEP_OPEN_MAX_AGE_MS)
    .filter(r => !seen.has(r.hex) && seen.add(r.hex))
    .filter(r => !answeredRefs.has(requestRef(r.hex)) && redesignRouteFor(r.hex, r.link) && !registry().holdsSecret(r) && requestTimesHold(r.hex, r.link))
    .map(r => ({hex: r.hex, kind: r.kind, title: keptText(r.title), body: keptText(r.body), receivedAt: r.receivedAt, humanPass: r.humanPass === true, ...(typeof r.link === 'string' ? {link: r.link} : null), ...(r.skipBackup === true ? {skipBackup: true} : null)}))
    .sort((a, b) => b.receivedAt - a.receivedAt)
    .slice(0, KEEP_OPEN_MAX);
  // No count limit: a dropped entry could let a payment go out twice.
  const progressList = list(d.progress)
    .filter(p => typeof p?.ref === 'string' && /^[0-9a-f]{32}$/.test(p.ref) && time(p.at) && p.data && typeof p.data === 'object')
    .map(p => ({ref: p.ref, at: p.at, data: p.data}));
  const sentList = list(d.sent)
    .filter(s => typeof s?.ref === 'string' && /^[0-9a-f]{32}$/.test(s.ref) && time(s.at) && keptTx(s.tx).length)
    .map(s => ({ref: s.ref, at: s.at, tx: keptTx(s.tx)}))
    .sort((a, b) => b.at - a.at)
    .slice(0, KEEP_SENT_MAX);
  return {v: 1, open: openList, shared: sharedList, answered: answeredList, ...(progressList.length ? {progress: progressList} : null), ...(sentList.length ? {sent: sentList} : null)};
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
// Throws when the file or the entry cannot be read. type: another data type kept by the same rules
// (requests/newId/store.js).
export async function readKeptCopy(scope, type = KEPT_REQUESTS_TYPE) {
  const {loadAttestationData} = require('../../utils/nativeStore/attestationDataStorage');
  const {requestPassword} = require('../../utils/auth/authBox');
  const {decryptkey} = require('../../utils/seedCrypt');
  const all = await loadAttestationData();
  const encrypted = all?.[scope.accountHash]?.[type];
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
  for (const s of kept.sent || []) if (!(sentTx.get(s.ref)?.at >= s.at)) sentTx.set(s.ref, {at: s.at, tx: s.tx});
  for (const p of kept.progress || []) if (!progress.has(p.ref) && !ended.has(p.ref) && !answered.has(p.ref)) progress.set(p.ref, p.data);
  const sharedKeys = new Set(shared.map(e => e.key));
  const addShared = kept.shared.filter(e => !sharedKeys.has(e.key));
  if (addShared.length) {
    shared = [...shared, ...addShared].sort((a, b) => b.at - a.at);
    emitShared();
  }
  const openHex = new Set(open.map(r => r.hex));
  const addOpen = kept.open
    .filter(r => !openHex.has(r.hex) && !closed.has(requestRef(r.hex)) && !answered.has(requestRef(r.hex)))
    .map(({humanPass, ...r}) => ({...r, route: redesignRouteFor(r.hex, r.link), ...(humanPass ? {humanPassOf: scope.accountHash} : null)}));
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

// A signature names the newest block of the computer that made it. The server that this app asks can get that block some
// seconds later (9 s seen on 2026-12-31), and cannot check the signature until then. So: wait and check again.
// lacksBlock: for a check that hides the reason in its own error. assertSame throws when the wait must end.
const BLOCK_WAIT_MS = 2000;
const BLOCK_WAITS = 6;
const NO_BLOCK_YET = 'Block height out of range';
const saysNoBlock = message => String(message ?? '').toLowerCase().includes(NO_BLOCK_YET.toLowerCase());
export async function withNewestBlock(check, {lacksBlock, assertSame} = {}) {
  for (let left = BLOCK_WAITS; ; left--) {
    try {
      return await check();
    } catch (e) {
      if (!saysNoBlock(e?.message) && !(await lacksBlock?.())) throw e;
      if (!left) throw new Error(NO_BLOCK_YET);
      await new Promise(resolve => setTimeout(resolve, BLOCK_WAIT_MS));
      assertSame?.();
    }
  }
}

async function lacksBlockOf({signature}) {
  try {
    const client = require('../../utils/vrpc/vrpcInterface').default.getVerusIdInterface(signature.systemID.toIAddress());
    const {height} = await client.getSignatureInfo(signature.identityID.toIAddress(), signature.signatureAsVch.toString('base64'), signature.systemID.toIAddress());
    return saysNoBlock((await client.interface.getBlock(String(height))).error?.message);
  } catch (e) {
    return false;
  }
}

// The checks the old DeepLink screen makes before it shows a generic request: the request network
// fits the open account, then validateGenericRequest (request signature, detail validators).
// Throws with the reason. Resolves to {delegated}: a phone of a connected app signed it.
// Late imports: these modules use the Redux store and the network.
export async function validateIncomingRequest(request) {
  const store = require('../../store').default;
  const {assertRequestNetworkMatchesAccount} = require('../../utils/deeplink/requestAccounts');
  const {validateGenericRequest} = require('../../utils/deeplink/validator/envelopeValidator');
  assertRequestNetworkMatchesAccount(store.getState().authentication.activeAccount, request.isTestnet());
  const {captureSessionScope, sessionScopeIsCurrent} = require('../../actions/actions/updates/sessionRequests');
  const scope = captureSessionScope(store.getState());
  return withNewestBlock(() => validateGenericRequest(request), {
    lacksBlock: () => request.isSigned() && lacksBlockOf(request),
    // The wallet locked or the profile changed during the wait: this check was not for them.
    assertSame: () => {
      if (!sessionScopeIsCurrent(store.getState(), scope)) throw Object.assign(new Error('The profile changed.'), {code: 'SESSION_CHANGED'});
    },
  });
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
  return /network (error|request failed)|timeout|timed out|block height out of range|status code (5\d\d|408|429)\b/i.test(e.message || '');
};
