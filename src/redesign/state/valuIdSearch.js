// Find the Valu ID of a restored or recovered profile on the chain (Max, 2026-12-18, direction B of
// the handoff "Getting the Valu ID back after a restore"). The ID record (state/profileLook.js) lived
// only on the old phone and is not in the backup; the ID itself (`<label>.valuid@`, a VerusID whose
// one primary address is the profile's address) is still on the chain. Nothing new is stored in the
// backup.
// The search: the address index of the open profile's network (identityLinking.js
// discoverLinkableIdentities: getinfo checks the server's chain, getidentitieswithaddress per wallet
// address, revoked and locked IDs left out, an RPC error throws), then only the IDs that pass the
// rule of a claimed free Valu ID (freeValuId.js idRegistration, read again with getidentity: active,
// parent the network's ValuID@ namespace, minimumsignatures 1, the profile's address the only primary
// address, the label's derived address). Result: 'one', 'several', 'none' (the chain answered and no
// ID matched) or 'unknown' (offline, a timeout, any error; never taken as none).
// Newest first: by the height of the ID's first definition (getidentityhistory, its first entry: the
// registration); when the history does not read, the height of the current definition (getidentity
// blockheight, the same for an ID never updated).
// When it runs: at Creating once a restored or recovered profile exists (it runs under the identity
// check step), and on Home for any open profile with no ID record and no offer: at app start, on each
// Home focus (at most every SEARCH_GAP_MS while the answer is unknown), when the connection returns
// (NetInfo), and by "Try again". Never for a new-user profile (welcome kind 'created': its claim or
// Skip owns the record), never while a claim runs, never for a profile with an ID record in any
// state, never while signed out (a lock).
// After "none" (and the server's none, see below): the offer of a Valu ID is set (Home shows "Create
// your Valu ID", as after Skip) with idOfferFrom 'search'. Such a profile is searched again, silently (the offer row stays while it
// runs; an unknown answer shows "Waiting for a connection.", never the offer row): at each app start, on a Home focus and when the app comes
// back to the foreground, at most every RECHECK_GAP_MS (no timer), and before the offer row opens the
// Valu ID step (searchBeforeOffer). An ID still being registered when the profile was restored (it
// takes about 5 minutes) then shows up without a restart, and the user does not make a second one.
// A Skip offer is never searched.
// One found: the ID record is written as registered (found: true) for the profile the search started
// for, only while that profile and session are still open and it has no record (in the write queue,
// so a claim and the search never both write one), then linked with the claim's link step
// (valuIdClaim.js linkToProfile; a failed link is done again by the chain re-check). Several: Home
// offers the pick list; "Use this ID" checks the chosen ID again on the chain and writes it the same
// way. A profile switch, a lock or removal during the search drops its result.
// The search state lives in memory, per account hash (the answer is on the chain).
// Two rules keep a stored state from outliving what made it (second review, 2026-12-18):
// - A state counts only for the wallet and the run that made it. Each state carries its wallet; a
//   state of another wallet counts as none. The "searching" marker carries its run and the state it
//   covers (prev): a marker of another session's run counts as what it covers, and a run changes the
//   stored state on its own end only while the marker is still its own. Removing the profile
//   (profileLook.js clearProfileLook) forgets its state.
// - A found answer (one or several, stored or not) is replaced only by a definitive chain answer
//   (one, several, none) or by the profile's ID record. No "searching" marker covers it, and no
//   answer ("unknown", a time limit, a dropped run, a storage read that fails) leaves it as it is.
// The server answer (owner rule, 2026-12-18: one wallet never gets a second free Valu ID, and a user
// who has one, or one being made, never sees "Create your Valu ID"). An ID still being registered
// (about 5 minutes) is not on the chain yet, so the chain alone says "none". The same search also asks
// the Valu server (askServerForValuId: the status read the claim uses, ValuApi checkAttestationStatus,
// for the account of the signed-in wallet, on the network and session of the search): has (the job
// registered, or an ID linked), making (the job committed), none (not linked, and no job or a failed
// one) or unknown (offline, an error, HTTP 429, SERVER_LIMIT_MS, any other form). homeAnswer holds
// the table: found on the chain wins;
// else making is "Making your Valu ID"; has (the chain says none or does not answer) is "Making your
// Valu ID" too in the first MAKING_WINDOW_MS after the profile was restored here (its welcome record's
// time, else the first search of this run), then "Your Valu ID is taking longer"; "Create your Valu ID" only when the chain says none and the server says none;
// any other is "Waiting for a connection." with "Try again". When either answer is unknown there is
// no Create row, also for a profile whose offer row was set earlier (review 2026-12-18: the server
// may have said "committed" since).
// Only a profile with the welcome kind 'restored' or 'imported' asks the server; for another one
// (an old profile, or a creation stopped before its welcome record) the chain alone decides, and its
// "none" shows no row (no offer, no "Waiting").
// How often (the server limits sign-in challenges per internet address): at most once per run, in
// parallel with the chain, and never while a found answer is kept; not again in this app run after
// has; after none or making with the quiet search (at most every RECHECK_GAP_MS: a request started on
// another phone shows before it is registered, review 2026-12-18); after no answer on the next
// trigger (the gaps of an unknown answer). On the press of the offer row only when it costs no new
// sign-in (ValuApi hasSession: a login of this profile in memory); else the chain alone. The
// answer is kept in memory per profile and wallet, only by a run that still owns the profile.
import {useCallback, useEffect, useRef, useSyncExternalStore} from 'react';
import {AppState} from 'react-native';
import NetInfo from '@react-native-community/netinfo';
import {useFocusEffect} from '@react-navigation/native';
import {useSelector, useStore} from 'react-redux';
import {freeIdAddress, freeIdFqn, idRegistration} from '../credentials/freeValuId';
import {valuNetworkOf} from '../credentials/devNetworkGuard';
import {captureSessionScope, sessionScopeIsCurrent} from '../../actions/actions/updates/sessionRequests';
import {getIdentity} from '../../utils/api/channels/verusid/callCreators';
import {claimRunning, holdValuIdCheck, linkToProfile} from './valuIdClaim';
import {markValuIdRegistered, onProfileLookCleared, readValuIdOfferStrict, readValuIdStrict, setValuIdOffer, writeValuId} from './profileLook';
import {readWelcome} from './welcomeState';
import {writeOneIdMarks} from './oneIdMarks';
import {IDENTITY, identityStateOf} from '../credentials/proofOfPersonhoodStatus';
import ValuProvider from '../../utils/services/ValuProvider';

// MAKING, HAS: the chain found none (or did not answer, for MAKING) and the server says the wallet's
// ID is being made, or exists (homeAnswer).
export const SEARCH = Object.freeze({ONE: 'one', SEVERAL: 'several', NONE: 'none', UNKNOWN: 'unknown', SEARCHING: 'searching', MAKING: 'making', HAS: 'has'});
// The server answer (askServerForValuId).
export const SERVER = Object.freeze({HAS: 'has', MAKING: 'making', NONE: 'none', UNKNOWN: 'unknown'});
// The longest the server read may take (inside SEARCH_LIMIT_MS: the two run side by side).
export const SERVER_LIMIT_MS = 15000;
// The least time between two searches started by a Home focus while the answer is unknown.
export const SEARCH_GAP_MS = 30000;
// The least time between two quiet searches of a profile that has the answer "none" (Home focus, the
// app back in front): an ID made late shows up without a restart, and the chain is not asked each
// time Home shows.
export const RECHECK_GAP_MS = 2 * 60 * 1000;
// How long after the profile was restored on this phone the server's "has" with no ID on the chain yet
// still shows "Making your Valu ID" (the server marks the ID registered before the chain search sees
// it); later it shows "Your Valu ID is taking longer" (homeAnswer).
export const MAKING_WINDOW_MS = 15 * 60 * 1000;
// The press on the offer row "Create your Valu ID": searches first when the last search is older
// than OFFER_CHECK_FRESH_MS, and waits at most OFFER_CHECK_WAIT_MS for the answer.
export const OFFER_CHECK_FRESH_MS = 30000;
export const OFFER_CHECK_WAIT_MS = 8000;
// The longest a search (or the chain check of "Use this ID") waits for the chain. The RPC layer has
// no request timeout: after this the run ends with no answer ("Waiting for a connection." and "Try
// again" on Home, or the offer row for a quiet search) and its late answer is not used.
export const SEARCH_LIMIT_MS = 20000;

// accountHash -> {status, ids, at, quiet, wallet, unsaved, run, prev}. ids: [{fqn, label,
// identityAddress, network, height}], newest first. quiet: a search after an earlier "none" (Home
// keeps the offer row). unsaved: a found answer with no record yet that is not being written (the
// record could not be stored, the run was dropped, the chosen ID got no answer): the answer stays, it
// is searched again as an unknown one, and creation stays closed (reviews 2026-12-18). run, prev: the
// "searching" marker's run and the state it covers.
// wallet: the network and the owner address the answer is for (walletOf). Account hashes come from
// profile names, and a name can be used again for another wallet (Astra review): an answer counts
// only for the same wallet on the same network.
const states = new Map();
// accountHash -> {wallet, answer, at}: the last server answer kept by a run (askServerForValuId).
const serverAnswers = new Map();
// accountHash -> time of the first search of this app run (the start of the MAKING_WINDOW_MS window
// for a profile whose welcome record has no time).
const firstSearches = new Map();
const serverAnswerOf = (accountHash, wallet) => {
  const cur = serverAnswers.get(accountHash);
  return cur && cur.wallet === wallet ? cur : null;
};
// The network and the owner address of an account ("VRSCTEST|R..."), or null.
export const walletOf = account => {
  const network = valuNetworkOf(account);
  const owner = account?.keys?.[network]?.vrpc?.addresses?.[0] ?? null;
  return owner ? `${network}|${owner}` : null;
};
const listeners = new Set();
const notify = () => listeners.forEach(fn => fn());
const setState = (accountHash, next) => {
  if (next == null) states.delete(accountHash);
  else states.set(accountHash, next);
  notify();
};
// The search state of a profile; with wallet, only an answer for that wallet.
export const valuIdSearchOf = (accountHash, wallet) => {
  const cur = accountHash ? states.get(accountHash) ?? null : null;
  return cur && (wallet === undefined || cur.wallet === wallet) ? cur : null;
};
// The search running per profile, wallet and session ("hash|wallet|epoch"): a second caller gets it.
const running = new Map();
const runningFor = accountHash => [...running.keys()].some(k => k.startsWith(`${accountHash}|`));
// One or several IDs found (stored or not).
const isFound = cur => cur?.status === SEARCH.ONE || cur?.status === SEARCH.SEVERAL;
// The server says the wallet's ID exists or is being made (the chain did not find it).
const isServerKnown = cur => cur?.status === SEARCH.MAKING || cur?.status === SEARCH.HAS;
// No claim may start: an ID found, or one the server knows (a running search: what it covers).
const holdsClaim = cur => isFound(cur) || isServerKnown(cur) || (cur?.status === SEARCH.SEARCHING && isServerKnown(cur.prev));
// Profiles (hash|wallet) with an offer of the search that were searched again in this app run.
const searchedAgain = new Set();

// Tests: a new app start.
export const resetValuIdSearch = () => {
  states.clear();
  serverAnswers.clear();
  firstSearches.clear();
  running.clear();
  searchedAgain.clear();
  notify();
};
// The runs of runValuIdSearch, numbered.
let runCount = 0;
// The stored state of a profile for this wallet, with a "searching" marker of another session's run
// taken as the state it covers (called where no run of this session is running).
const settledState = (accountHash, wallet) => {
  const cur = states.get(accountHash) ?? null;
  if (!cur || cur.wallet !== wallet) return null;
  return cur.status === SEARCH.SEARCHING ? cur.prev ?? null : cur;
};
// A removed profile (its records cleared): its answer is gone too. A profile restored under the same
// name is searched afresh.
onProfileLookCleared(accountHash => {
  [...searchedAgain].forEach(k => k.startsWith(`${accountHash}|`) && searchedAgain.delete(k));
  serverAnswers.delete(accountHash);
  if (states.has(accountHash)) setState(accountHash, null);
});
// The promise, or fallback after SEARCH_LIMIT_MS (a function: its value then). The timer is cleared
// when it settles.
const withLimit = (promise, fallback, ms = SEARCH_LIMIT_MS) => {
  let timer;
  const limit = new Promise(resolve => {
    timer = setTimeout(() => resolve(typeof fallback === 'function' ? fallback() : fallback), ms);
  });
  return Promise.race([promise, limit]).finally(() => clearTimeout(timer));
};

// The label of a full name from the address index ("bob_4821.ValuID.VRSCTEST@" -> "bob_4821"). A
// Verus name has no ".", so the label is the part before the first one.
const labelOf = fqn => {
  const label = String(fqn ?? '').split('.')[0];
  return /^[A-Za-z0-9_-]+$/.test(label) ? label : null;
};

// The height of the ID's registration (see the top of the file), or the fallback. Never throws.
async function registeredHeight(systemId, identityAddress, fallback, deps) {
  try {
    const history = deps.identityHistory
      ? await deps.identityHistory(systemId, identityAddress)
      : await require('../../utils/vrpc/vrpcInterface').default.getEndpoint(systemId).getIdentityHistory(identityAddress);
    const first = history?.result?.history?.[0];
    if (first?.identity?.identityaddress === identityAddress && Number.isSafeInteger(first.height)) return first.height;
  } catch (e) {
    // The fallback below.
  }
  return Number.isSafeInteger(fallback) ? fallback : 0;
}

// The Valu server's answer for the account of the open profile's wallet (see the top of the file):
// SERVER.HAS, MAKING, NONE or UNKNOWN. sessionScope: the profile and session of the search (the read
// and any sign-in stay with them; ValuApi reuses its session, else signs in with the wallet key).
// network: the open profile's network; a ValuApi context of another network is not asked. seen
// (optional): gets hasCheck (boolean) when the reply reads: the same reply's identity check state is
// past "not started" (one identity check per app, Rule 2 of state/oneIdPerApp.js; no other field is
// kept). Never throws; logs nothing.
export async function askServerForValuId(sessionScope, network, seen = null) {
  try {
    if (ValuProvider.network !== network) return SERVER.UNKNOWN;
    const read = Promise.resolve(ValuProvider.checkAttestationStatus({sessionScope})).catch(() => null);
    const res = await withLimit(read, null, SERVER_LIMIT_MS);
    const reply = res?.reply;
    if (seen && reply?.success === true && reply.data && typeof reply.data === 'object') {
      seen.hasCheck = identityStateOf(reply.data) !== IDENTITY.NOT_STARTED;
    }
    const identity = reply?.success === true && reply.data && typeof reply.data === 'object' ? reply.data.identity : null;
    if (!identity || typeof identity !== 'object') return SERVER.UNKNOWN;
    if (identity.linked === true) return SERVER.HAS;
    if (!('provisioning' in identity)) return SERVER.UNKNOWN;
    const job = identity.provisioning;
    const state = job === null ? null : typeof job === 'string' ? job : job && typeof job === 'object' ? job.status ?? job.state : undefined;
    if (state === 'registered') return SERVER.HAS;
    if (state === 'committed') return SERVER.MAKING;
    // None only when the server says not linked (review 2026-12-18: linked missing or of another form
    // is no answer).
    return (state === null || state === 'failed') && identity.linked === false ? SERVER.NONE : SERVER.UNKNOWN;
  } catch (e) {
    return SERVER.UNKNOWN;
  }
}

// The table (owner rule, 2026-12-18), in one place: the search status Home shows for the chain's
// answer (SEARCH.ONE, SEVERAL, NONE, UNKNOWN) and the server's (SERVER).
// since, now: the start of the window and the time (ms); in the first MAKING_WINDOW_MS the server's
// "has" with no ID on the chain is still "making" (owner rule, 2026-12-18).
export const homeAnswer = (chain, server, {since, now} = {}) => {
  if (chain === SEARCH.ONE || chain === SEARCH.SEVERAL) return chain;
  if (server === SERVER.MAKING) return SEARCH.MAKING;
  // The server answer is known: the chain not answering does not make it "Waiting" (review 2026-12-18).
  if (server === SERVER.HAS) {
    return Number.isFinite(since) && Number.isFinite(now) && now - since < MAKING_WINDOW_MS ? SEARCH.MAKING : SEARCH.HAS;
  }
  if (chain === SEARCH.NONE && server === SERVER.NONE) return SEARCH.NONE;
  return SEARCH.UNKNOWN;
};

// Whether the server is asked in this run (see the top of the file). cached: the kept answer.
// session(): the read needs no new sign-in.
const serverDue = (cached, reason, now, session) => {
  if (reason === 'press') return session();
  if (!cached || cached.answer === SERVER.UNKNOWN) return true;
  if (cached.answer === SERVER.MAKING || cached.answer === SERVER.NONE) return !Number.isFinite(cached.at) || now - cached.at >= RECHECK_GAP_MS;
  return false;
};
// The Valu server has a session of the search's profile on its network: a read with no new sign-in.
// Never throws.
const hasValuSession = (sessionScope, network) => {
  try {
    return ValuProvider.network === network && ValuProvider.hasSession(network, sessionScope) === true;
  } catch (e) {
    return false;
  }
};

// Newest first; the same height: by name.
export const newestFirst = ids => [...ids].sort((a, b) => b.height - a.height || a.fqn.localeCompare(b.fqn));

// The claim's rule on the ID's current definition (idRegistration: status, parent, signatures,
// primary addresses), and not locked or revoked by its flags (the definition may have changed since
// the address index was read; Astra review). Resolves to {answer, blockheight}.
async function checkFreeId(id, owner, deps) {
  let def = null;
  let blockheight = null;
  const readIdentity = async (systemId, address) => {
    const res = await (deps.getIdentity ?? getIdentity)(systemId, address);
    def = res?.result?.identity ?? null;
    blockheight = res?.result?.blockheight ?? null;
    return res;
  };
  const answer = await idRegistration(id, owner, {getIdentity: readIdentity, ...(deps.findCoin ? {findCoin: deps.findCoin} : {})});
  // 0x8000 revoked, 0x2 locked.
  if (answer === 'registered' && (Number(def?.flags) & 0x8002) !== 0) return {answer: 'absent', blockheight};
  return {answer, blockheight};
}

// The free Valu IDs of the open profile on its network. Resolves to {result, ids} (ids newest first).
// Never throws: any error is 'unknown'. IDs verified before a later step fails are kept (last
// review, 2026-12-18): a failed read of another candidate leaves them found, and progress.found (when
// given) holds them for a run that ends at its time limit.
export async function findProfileValuIds({getState}, deps = {}, progress = {}) {
  const unknown = {result: SEARCH.UNKNOWN, ids: []};
  try {
    const account = getState().authentication.activeAccount;
    const network = valuNetworkOf(account);
    const owner = account?.keys?.[network]?.vrpc?.addresses?.[0] ?? null;
    if (!owner || !FREE_PARENT_OK(network)) return unknown;
    // The wallet, network and session of this search; discovery stops when one of them changes.
    // Required here: the identity-linking module loads the store and the RPC layer.
    const linking = deps.capture && deps.discover ? null : require('../../utils/identityLinking/identityLinking');
    const context = (deps.capture ?? linking.captureIdentityLinkContext)(network);
    if (context?.chain !== network) return unknown;
    const rows = await (deps.discover ?? linking.discoverLinkableIdentities)(context);
    if (!Array.isArray(rows)) return unknown;
    // The profile's one key alone controls it, and it is the label's ID in ValuID@ of this network.
    const candidates = rows
      .filter(row => row && row.minimumSignatures === 1 && Array.isArray(row.ownedAddresses) && row.ownedAddresses.length === 1 && row.ownedAddresses[0] === owner)
      .map(row => ({row, label: labelOf(row.fullyQualifiedName)}))
      .filter(({row, label}) => label && freeIdAddress(label, network) === row.identityAddress);
    const found = [];
    progress.found = found;
    let missed = false;
    for (const {row, label} of candidates) {
      const id = {identityAddress: row.identityAddress, network, label};
      const {answer, blockheight} = await checkFreeId(id, owner, deps);
      // An ID the chain did not answer for: with no other verified, the count is not known.
      if (answer === 'unknown') missed = true;
      if (answer === 'registered') found.push({fqn: freeIdFqn(label), label, identityAddress: row.identityAddress, network, height: blockheight});
    }
    if (found.length === 0) return missed ? unknown : {result: SEARCH.NONE, ids: []};
    if (found.length === 1) return {result: SEARCH.ONE, ids: found};
    const systemId = context.systemId;
    const dated = [];
    for (const id of found) dated.push({...id, height: await registeredHeight(systemId, id.identityAddress, id.height, deps)});
    return {result: SEARCH.SEVERAL, ids: newestFirst(dated)};
  } catch (e) {
    return unknown;
  }
}
// The network has a ValuID@ namespace.
const FREE_PARENT_OK = network => network === 'VRSC' || network === 'VRSCTEST';

// Whether a search is due now. cur: the search state of the profile (or null). reason: 'start' (app
// start or the first Home focus), 'focus' (Home focus), 'foreground' (the app is back in front while
// Home shows), 'online' (the connection returned), 'retry' ("Try again"), 'restore' (Creating),
// 'press' (the offer row was pressed). A profile with no answer yet, or an unknown one, is searched
// (a focus waits SEARCH_GAP_MS after the last search). A profile with the answer "none" is searched
// again on start, focus and foreground, RECHECK_GAP_MS after the last search, and at a press. A
// profile whose ID the server knows (making, has) is searched again quietly in the same way, never at
// a press.
export const searchDue = (cur, reason, now) => {
  if (!cur) return reason !== 'foreground';
  if (cur.status === SEARCH.NONE || isServerKnown(cur)) {
    if (reason === 'press') return cur.status === SEARCH.NONE;
    if (reason !== 'start' && reason !== 'focus' && reason !== 'foreground') return false;
    return !Number.isFinite(cur.at) || now - cur.at >= RECHECK_GAP_MS;
  }
  if (cur.status !== SEARCH.UNKNOWN && !cur.unsaved) return false;
  if (reason === 'focus' || reason === 'foreground') return !Number.isFinite(cur.at) || now - cur.at >= SEARCH_GAP_MS;
  return true;
};

// Whether the profile may be searched: no ID record in any state, no claim running, not a new-user
// profile, no offer of Skip, and an offer of the search once per app run (again only by "Try again",
// the connection's return, or while that search has no answer). Resolves to {ok, quiet, decided,
// server}: decided, the profile's records decide its row (the search state is dropped); server, the
// Valu server may be asked: only for the welcome kind 'restored' or 'imported' (review 2026-12-18: a
// profile with no welcome record, such as a new wallet whose creation stopped before the record was
// written, signs in to nothing). A storage read that fails: no search (never on a guess), and the
// search state stays.
async function eligibility(accountHash, again, reason, deps, recheck) {
  try {
    if (await readValuIdStrict(accountHash)) return {ok: false, decided: true};
    if (claimRunning(accountHash)) return {ok: false, decided: true};
    const welcome = await (deps.readWelcome ?? readWelcome)(accountHash);
    if (welcome?.kind === 'created') return {ok: false, decided: true};
    const offer = await readValuIdOfferStrict(accountHash);
    if (offer.idOffer && offer.idOfferFrom !== 'search') return {ok: false, decided: true};
    // A profile with the answer "none" is searched again by the gap in searchDue, not once per run.
    if (offer.idOffer && !recheck && searchedAgain.has(again) && reason !== 'retry' && reason !== 'online' && reason !== 'press') return {ok: false};
    return {ok: true, quiet: offer.idOffer, server: welcome?.kind === 'restored' || welcome?.kind === 'imported', since: welcome?.at};
  } catch (e) {
    return {ok: false};
  }
}

// Searches the chain for the open profile's Valu ID when due, and acts on the answer (see the top of
// the file). Resolves to the status after it, or null when nothing ran. Never throws.
// ctx: {getState, now}. Single flight per profile.
export function runValuIdSearch(ctx, {reason = 'focus'} = {}, deps = {}) {
  let accountHash;
  try {
    accountHash = ctx.getState().authentication.activeAccount?.accountHash ?? null;
  } catch (e) {
    return Promise.resolve(null);
  }
  if (!accountHash) return Promise.resolve(null);
  const state = ctx.getState();
  // Signed in only: a lock signs out first and drops the account later (review 2026-12-18: a search
  // in that gap asked the server for a closed session).
  if (state.authentication.signedIn !== true) return Promise.resolve(null);
  const wallet = walletOf(state.authentication.activeAccount);
  if (!wallet) return Promise.resolve(null);
  // An answer for another wallet under this hash (a removed profile's name used again): gone.
  if (states.has(accountHash) && states.get(accountHash).wallet !== wallet) setState(accountHash, null);
  const key = `${accountHash}|${wallet}|${state.authentication.sessionEpoch || 0}`;
  const busy = running.get(key);
  if (busy) return busy;
  // No run of this session: a "searching" marker is another session's (a profile switch and back
  // while it ran). It counts as the state it covers (second review, 2026-12-18).
  const settled = settledState(accountHash, wallet);
  if (states.get(accountHash) !== settled) setState(accountHash, settled);
  const now = ctx.now ?? Date.now;
  if (!searchDue(settled, reason, now())) return Promise.resolve(settled?.status ?? null);
  let dropped = false;
  const recheck = settled?.status === SEARCH.NONE || isServerKnown(settled);
  const run = searchOnce(accountHash, wallet, reason, {getState: ctx.getState, now, recheck, onDrop: () => (dropped = true)}, deps)
    .catch(() => null)
    .finally(() => {
      running.delete(key);
      // Dropped by a new session of the same profile (a lock and unlock during the search): the
      // open session gets its own search (Astra review: none started until the next focus).
      const after = ctx.getState().authentication;
      if (dropped && after.signedIn === true && after.activeAccount?.accountHash === accountHash) {
        setTimeout(() => runValuIdSearch(ctx, {reason: 'retry'}, deps), 0);
      }
    });
  running.set(key, run);
  return run;
}

async function searchOnce(accountHash, wallet, reason, {getState, now, recheck, onDrop}, deps) {
  const start = getState();
  const scope = captureSessionScope(start);
  const network = valuNetworkOf(start.authentication.activeAccount);
  const same = () =>
    sessionScopeIsCurrent(getState(), scope) &&
    valuNetworkOf(getState().authentication.activeAccount) === network &&
    walletOf(getState().authentication.activeAccount) === wallet;
  const again = `${accountHash}|${wallet}`;
  const {ok, quiet, decided, server: serverOk, since: welcomeAt} = await eligibility(accountHash, again, reason, deps, recheck);
  if (!ok || !same()) {
    // An ID record, a claim or an offer decides the row now.
    if (decided && states.has(accountHash)) setState(accountHash, null);
    return null;
  }
  const run = ++runCount;
  const start0 = now();
  // What the marker covers; a found answer is never covered (it stays while the search runs).
  const prev = settledState(accountHash, wallet);
  const found = isFound(prev) ? prev : null;
  // After a "none" with no row (a profile the server is not asked for), no busy row either.
  if (!found) setState(accountHash, {status: SEARCH.SEARCHING, ids: [], at: now(), quiet: quiet || prev?.status === SEARCH.NONE, wallet, run, prev});
  // The stored state is still the one this run set or kept (no other session's run or a removal
  // replaced it).
  const own = () => (found ? states.get(accountHash) === found : states.get(accountHash)?.run === run);
  // At the time limit, the IDs already verified count, in the order of their known heights (a hung
  // history read for "newest" does not drop them).
  const progress = {};
  // The server, side by side with the chain (not for a found answer kept: the chain decides it).
  const cachedServer = serverAnswerOf(accountHash, wallet);
  const asking = !found && serverOk && serverDue(cachedServer, reason, now(), () => hasValuSession(scope, network));
  // The identity check of the same server reply (askServerForValuId seen.hasCheck).
  const seen = {};
  const [{result, ids}, asked] = await Promise.all([
    withLimit(findProfileValuIds({getState}, deps, progress), () => {
      const verified = progress.found ?? [];
      if (verified.length === 0) return {result: SEARCH.UNKNOWN, ids: []};
      return {result: verified.length === 1 ? SEARCH.ONE : SEARCH.SEVERAL, ids: newestFirst(verified)};
    }),
    asking ? askServerForValuId(scope, network, seen) : null,
  ]);
  // Another profile or session, or another network: the answer is not this profile's. Dropped;
  // what the marker covered is back, unless a newer run or a removal changed it.
  if (!same()) {
    if (!found && states.get(accountHash)?.run === run) setState(accountHash, prev);
    // Not searched in effect: the next Home focus searches again (review 2026-12-18).
    searchedAgain.delete(again);
    onDrop();
    return null;
  }
  // One identity check per app (Rule 2 of state/oneIdPerApp.js): the profile's check, as the
  // server said, kept for the other profiles (state/oneIdMarks.js).
  if (typeof seen.hasCheck === 'boolean') writeOneIdMarks(accountHash, {hasCheck: seen.hasCheck});
  if (!own()) return null;
  if (!serverOk && result === SEARCH.NONE) {
    // No server answer can come (see eligibility): no offer, no Create row and no "Waiting" row (the
    // look decides); searched again quietly like a "none".
    setState(accountHash, {status: SEARCH.NONE, ids: [], at: now(), quiet: true, wallet});
    return SEARCH.NONE;
  }
  // Kept only by a run that still owns the profile (a late answer of an ended run writes nothing).
  if (asking) serverAnswers.set(accountHash, {wallet, answer: asked, at: now()});
  const server = asking ? asked : cachedServer?.answer ?? SERVER.UNKNOWN;
  if (!firstSearches.has(accountHash)) firstSearches.set(accountHash, start0);
  const since = Number.isFinite(welcomeAt) ? welcomeAt : firstSearches.get(accountHash);
  const shown = homeAnswer(result, server, {since, now: now()});
  // One free Valu ID per app (Rule 3 of state/oneIdPerApp.js): found, or known to the server, is
  // kept for the other profiles after a restart (state/oneIdMarks.js); a real "none" removes it
  // (below, with the offer).
  if (shown === SEARCH.ONE || shown === SEARCH.SEVERAL || isServerKnown({status: shown})) writeOneIdMarks(accountHash, {hasId: true});
  if (result === SEARCH.UNKNOWN && found) {
    // No chain answer: a found answer stays (searched again on the next trigger, creation closed).
    if (quiet) searchedAgain.delete(again);
    keepUnsaved(accountHash, {...found, at: now()});
    return found.status;
  }
  if (isServerKnown({status: shown})) {
    // The wallet's ID exists or is being made: no offer, no Create row; searched again quietly.
    if (quiet) searchedAgain.add(again);
    setState(accountHash, {status: shown, ids: [], at: now(), quiet: false, wallet});
    return shown;
  }
  if (shown === SEARCH.UNKNOWN) {
    // No answer from the chain, or "none" with no server answer: no Create row, also after an
    // earlier "none" (review 2026-12-18): "Waiting for a connection." The search tries again (focus,
    // the connection's return): an ID registered meanwhile must not be missed (Astra review).
    if (quiet) searchedAgain.delete(again);
    setState(accountHash, {status: SEARCH.UNKNOWN, ids: [], at: now(), quiet: false, wallet});
    return SEARCH.UNKNOWN;
  }
  if (quiet) searchedAgain.add(again);
  if (result === SEARCH.NONE) {
    if (!quiet) {
      const saved = await setValuIdOffer(accountHash, {from: 'search', when: async () => same() && !(await readValuIdStrict(accountHash))});
      // "None" is kept only with its offer saved, by a run that still owns the profile (a switch
      // during the write, a failed write): else what the marker covered is back, and the next
      // trigger searches again (last review, 2026-12-18).
      if (!saved || !same() || !own()) {
        if (!found && states.get(accountHash)?.run === run) setState(accountHash, prev);
        searchedAgain.delete(again);
        if (!same()) onDrop();
        return null;
      }
    }
    writeOneIdMarks(accountHash, {hasId: false});
    setState(accountHash, {status: SEARCH.NONE, ids: [], at: now(), quiet, wallet});
    return SEARCH.NONE;
  }
  if (result === SEARCH.SEVERAL) {
    setState(accountHash, {status: SEARCH.SEVERAL, ids, at: now(), quiet, wallet});
    return SEARCH.SEVERAL;
  }
  const answer = {status: SEARCH.ONE, ids, at: now(), quiet, wallet};
  setState(accountHash, answer);
  const used = await applyFoundId(accountHash, ids[0], {getState, now, scope, same}, deps);
  if (used === UNSAVED || (!used && !same())) {
    // Not stored (a storage failure, or the profile closed before the write): the answer stays.
    keepUnsaved(accountHash, {...answer, at: now()});
    return SEARCH.ONE;
  }
  if (!used) {
    // Not written (a claim or a record came first): the record decides the row.
    setState(accountHash, null);
    return null;
  }
  return SEARCH.ONE;
}

// The press on the offer row "Create your Valu ID" of a profile whose search found none: an ID made
// late may be on the chain by now, so the profile is searched once before the Valu ID step opens
// (a second ID would be a mistake). Searches when the last answer is older than OFFER_CHECK_FRESH_MS
// (a search that runs now is waited for instead), and waits at most OFFER_CHECK_WAIT_MS. Resolves to
// 'found' (one or several IDs, or an ID the server says exists or is being made: Home shows its row
// or the pick list, the Valu ID step stays closed; the server is asked here only with a session, see
// the top of the file) or 'go' (none, no answer, too slow, nothing to search: open the Valu ID step as before).
// A profile with no search state (a new user, a Skip offer, not searched yet) is never searched here.
// Never throws.
export async function searchBeforeOffer({getState, now = Date.now}, deps = {}) {
  try {
    const account = getState().authentication.activeAccount;
    const accountHash = account?.accountHash;
    const wallet = walletOf(account);
    const cur = accountHash && wallet ? valuIdSearchOf(accountHash, wallet) : null;
    if (!cur) return 'go';
    if ((isFound(cur) && !cur.unsaved) || isServerKnown(cur)) return 'found';
    if (cur.status === SEARCH.NONE || cur.status === SEARCH.UNKNOWN) {
      if (Number.isFinite(cur.at) && now() - cur.at < OFFER_CHECK_FRESH_MS) return 'go';
    } else if (cur.status !== SEARCH.SEARCHING && !cur.unsaved) {
      return 'go';
    }
    let timer;
    const limit = new Promise(resolve => {
      timer = setTimeout(() => resolve(null), OFFER_CHECK_WAIT_MS);
    });
    try {
      // A running search is returned as it is (single flight); else a new quiet one starts.
      const result = await Promise.race([runValuIdSearch({getState, now}, {reason: 'press'}, deps), limit]);
      // Too slow, but an ID was found meanwhile (its link or the wallet refresh still runs): found.
      const after = valuIdSearchOf(accountHash, wallet);
      return result === SEARCH.ONE || result === SEARCH.SEVERAL || isServerKnown({status: result}) || isFound(after) || isServerKnown(after) ? 'found' : 'go';
    } finally {
      clearTimeout(timer);
    }
  } catch (e) {
    return 'go';
  }
}

// Before a fresh claim from Home (the Valu ID step opened by "Create your Valu ID"): whether the chain
// search of the open profile has found one or several IDs since the step opened (stored or not), or
// the server said the wallet's ID exists or is being made. Then no claim starts: Home shows the found
// ID, the pick list or the server's row. Synchronous: a profile with no search
// state (a new user) waits for nothing. A search still running does not hold the claim.
export const idFoundBeforeClaim = ({getState}) => {
  try {
    const account = getState().authentication.activeAccount;
    const wallet = walletOf(account);
    return !!(account?.accountHash && wallet && holdsClaim(valuIdSearchOf(account.accountHash, wallet)));
  } catch (e) {
    return false;
  }
};

// applyFoundId: the ID record could not be stored (a storage failure).
const UNSAVED = 'unsaved';
// A found answer that is not stored: kept and searched again on the next trigger (searchDue), with
// no once-per-run hold.
const keepUnsaved = (accountHash, next) => {
  searchedAgain.delete(`${accountHash}|${next.wallet}`);
  setState(accountHash, {...next, unsaved: true});
};

// Writes the found ID as the profile's registered ID, then links it. Resolves to true when the record
// was written for this profile, UNSAVED when the write failed, else false. Never throws. Held as the
// profile's chain check (valuIdClaim.js holdValuIdCheck): the re-check that a registered, not linked record starts waits for this link
// instead of linking the same ID a second time (Astra review).
function applyFoundId(accountHash, id, ctx, deps) {
  return holdValuIdCheck(accountHash, () => applyFoundIdNow(accountHash, id, ctx, deps)).catch(() => false);
}

async function applyFoundIdNow(accountHash, id, {getState, now, scope, same}, deps) {
  if (!id || claimRunning(accountHash) || !same()) return false;
  const record = {
    fqn: id.fqn,
    label: id.label,
    identityAddress: id.identityAddress,
    network: id.network,
    status: 'registered',
    linked: false,
    found: true,
    readyAt: now(),
  };
  let written;
  try {
    // In the write queue: only while no record exists, no claim runs and the profile is still open.
    written = await writeValuId(accountHash, cur => (cur || claimRunning(accountHash) || !same() ? undefined : record));
  } catch (e) {
    return UNSAVED;
  }
  if (!(written && written.found && written.identityAddress === id.identityAddress && written.status === 'registered')) return false;
  // The link is bound to the session of the search (linkVerusId refuses another one). A failed link
  // is done again by the chain re-check (valuIdClaim.js: a registered ID not linked).
  if (!same()) return true;
  const {linked, cleaned} = await (deps.linkToProfile ?? linkToProfile)(written, scope, deps);
  if (linked) await markValuIdRegistered(accountHash, id.identityAddress, {linked: true, cleanup: !cleaned});
  return true;
}

// "Use this ID" in the pick list: the chosen ID of the open profile's "several" answer is read again
// on the chain with the same rule, then written and linked as one found. Resolves to 'one' (done),
// 'unknown' (the chain did not answer: Home waits for a connection), or null (not done: the profile
// changed, or the ID no longer passes; a new search runs). Never throws.
export async function chooseValuId({getState, now = Date.now}, identityAddress, deps = {}) {
  try {
    const state = getState();
    const accountHash = state.authentication.activeAccount?.accountHash;
    const wallet = walletOf(state.authentication.activeAccount);
    const cur = valuIdSearchOf(accountHash, wallet);
    const id = cur?.status === SEARCH.SEVERAL ? cur.ids.find(i => i.identityAddress === identityAddress) : null;
    if (!id || runningFor(accountHash)) return null;
    const scope = captureSessionScope(state);
    const network = valuNetworkOf(state.authentication.activeAccount);
    if (id.network !== network) return null;
    const same = () => sessionScopeIsCurrent(getState(), scope) && walletOf(getState().authentication.activeAccount) === wallet;
    const owner = state.authentication.activeAccount?.keys?.[network]?.vrpc?.addresses?.[0] ?? null;
    if (!owner) return null;
    const key = `${accountHash}|${wallet}|${state.authentication.sessionEpoch || 0}`;
    let searchAgain = false;
    const run = (async () => {
      const {answer} = await withLimit(checkFreeId(id, owner, deps), {answer: 'unknown'});
      if (!same()) return null;
      if (answer === 'unknown') {
        // No answer: the found IDs stay (the pick list), searched again on the next trigger
        // ("Try again", a Home focus); creation stays closed (second review, 2026-12-18).
        keepUnsaved(accountHash, {...cur, at: now()});
        return SEARCH.UNKNOWN;
      }
      if (answer !== 'registered') {
        // It changed on the chain since the search: a new search runs.
        setState(accountHash, null);
        searchAgain = true;
        return null;
      }
      setState(accountHash, {...cur, status: SEARCH.ONE, ids: [id], at: now()});
      const used = await applyFoundId(accountHash, id, {getState, now, scope, same}, deps);
      if (used === UNSAVED) keepUnsaved(accountHash, {...cur, status: SEARCH.ONE, ids: [id], at: now()});
      if (used) return SEARCH.ONE;
      // The profile closed before the write: the found IDs stay. Else a claim or a record came first.
      if (!same()) keepUnsaved(accountHash, {...cur, at: now()});
      else setState(accountHash, null);
      return null;
    })()
      .catch(() => null)
      .finally(() => {
        running.delete(key);
        if (searchAgain) runValuIdSearch({getState, now}, {reason: 'retry'}, deps);
      });
    running.set(key, run);
    return run;
  } catch (e) {
    return null;
  }
}

// The ID the "Your profile is ready" sheet shows (fqn) or null: only when the search has already
// found exactly one ID for the profile (its record, or the answer while the record is written).
export const readySheetValuId = (search, valuId) => {
  if (valuId?.status === 'registered' && valuId.found && valuId.fqn) return valuId.fqn;
  if (!valuId && search?.status === SEARCH.ONE && search.ids?.length === 1) return search.ids[0].fqn;
  return null;
};

// The search state of a profile, following changes.
export function useValuIdSearchState(accountHash) {
  const wallet = useSelector(state => (state.authentication.activeAccount?.accountHash === accountHash ? walletOf(state.authentication.activeAccount) : null));
  const subscribe = useCallback(fn => {
    listeners.add(fn);
    return () => listeners.delete(fn);
  }, []);
  return useSyncExternalStore(subscribe, () => (wallet ? valuIdSearchOf(accountHash, wallet) : null));
}

// Home: the search of the open profile at app start, on each focus (at most every SEARCH_GAP_MS
// while unknown, every RECHECK_GAP_MS after "none"), when the app comes back to the foreground while
// Home has focus (the same gaps) and when the connection returns. No timer. Returns the search state
// and retry().
export function useValuIdSearch({netInfo = NetInfo, appState = AppState} = {}) {
  const store = useStore();
  const accountHash = useSelector(state => state.authentication.activeAccount?.accountHash ?? null);
  const storeRef = useRef(store);
  storeRef.current = store;
  const started = useRef(new Set());
  const search = useValuIdSearchState(accountHash);
  const run = useCallback(reason => runValuIdSearch({getState: storeRef.current.getState}, {reason}), []);
  const focused = useRef(false);
  useFocusEffect(
    useCallback(() => {
      focused.current = true;
      if (!accountHash) return () => (focused.current = false);
      const first = !started.current.has(accountHash);
      started.current.add(accountHash);
      run(first ? 'start' : 'focus');
      return () => {
        focused.current = false;
      };
    }, [accountHash, run]),
  );
  // The app comes back to the front while Home shows: a profile with the answer "none" (or none yet)
  // is searched quietly, after the gap (searchDue).
  useEffect(() => {
    if (!accountHash || !appState?.addEventListener) return undefined;
    const sub = appState.addEventListener('change', next => {
      if (next === 'active' && focused.current) run('foreground');
    });
    return () => sub?.remove?.();
  }, [accountHash, appState, run]);
  // The connection returns: search again while the answer is unknown.
  useEffect(() => {
    if (!accountHash || !netInfo?.addEventListener) return undefined;
    let online = null;
    let unsubscribe;
    try {
      unsubscribe = netInfo.addEventListener(info => {
        const now = info?.isConnected !== false && info?.isInternetReachable !== false;
        if (now && online === false && valuIdSearchOf(accountHash)?.status === SEARCH.UNKNOWN) run('online');
        online = now;
      });
    } catch (e) {
      unsubscribe = null;
    }
    return () => {
      if (typeof unsubscribe === 'function') unsubscribe();
    };
  }, [accountHash, netInfo, run]);
  return {search, retry: () => run('retry')};
}

// Creating: the search starts once the restored or recovered profile is open. Never throws.
export const startValuIdSearch = (ctx, deps = {}) => runValuIdSearch(ctx, {reason: 'restore'}, deps);
