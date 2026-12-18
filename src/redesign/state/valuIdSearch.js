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
// state.
// After "none": the offer of a Valu ID is set (Home shows "Create your Valu ID", as after Skip) with
// idOfferFrom 'search'. Such a profile is searched once more at each app start, silently (the offer
// row stays while it runs; an unknown answer changes nothing): an ID still being registered when the
// old phone was lost then shows up, and the user does not make a second one. A Skip offer is never
// searched.
// One found: the ID record is written as registered (found: true) for the profile the search started
// for, only while that profile and session are still open and it has no record (in the write queue,
// so a claim and the search never both write one), then linked with the claim's link step
// (valuIdClaim.js linkToProfile; a failed link is done again by the chain re-check). Several: Home
// offers the pick list; "Use this ID" checks the chosen ID again on the chain and writes it the same
// way. A profile switch, a lock or removal during the search drops its result.
// The search state lives in memory, per account hash (the answer is on the chain).
import {useCallback, useEffect, useRef, useSyncExternalStore} from 'react';
import NetInfo from '@react-native-community/netinfo';
import {useFocusEffect} from '@react-navigation/native';
import {useSelector, useStore} from 'react-redux';
import {freeIdAddress, freeIdFqn, idRegistration} from '../credentials/freeValuId';
import {valuNetworkOf} from '../credentials/devNetworkGuard';
import {captureSessionScope, sessionScopeIsCurrent} from '../../actions/actions/updates/sessionRequests';
import {getIdentity} from '../../utils/api/channels/verusid/callCreators';
import {claimRunning, linkToProfile} from './valuIdClaim';
import {markValuIdRegistered, readValuIdOfferStrict, readValuIdStrict, setValuIdOffer, writeValuId} from './profileLook';
import {readWelcome} from './welcomeState';

export const SEARCH = Object.freeze({ONE: 'one', SEVERAL: 'several', NONE: 'none', UNKNOWN: 'unknown', SEARCHING: 'searching'});
// The least time between two searches started by a Home focus while the answer is unknown.
export const SEARCH_GAP_MS = 30000;

// accountHash -> {status, ids, at, quiet}. ids: [{fqn, label, identityAddress, network, height}],
// newest first. quiet: a search after an earlier "none" (Home keeps the offer row).
const states = new Map();
const listeners = new Set();
const notify = () => listeners.forEach(fn => fn());
const setState = (accountHash, next) => {
  if (next == null) states.delete(accountHash);
  else states.set(accountHash, next);
  notify();
};
export const valuIdSearchOf = accountHash => (accountHash ? states.get(accountHash) ?? null : null);
// The search running per profile: a second caller gets it.
const running = new Map();
// Profiles with an offer of the search that were searched again in this app run.
const searchedAgain = new Set();

// Tests: a new app start.
export const resetValuIdSearch = () => {
  states.clear();
  running.clear();
  searchedAgain.clear();
  notify();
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

// Newest first; the same height: by name.
export const newestFirst = ids => [...ids].sort((a, b) => b.height - a.height || a.fqn.localeCompare(b.fqn));

// The free Valu IDs of the open profile on its network. Resolves to {result, ids} (ids newest first).
// Never throws: any error is 'unknown'.
export async function findProfileValuIds({getState}, deps = {}) {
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
    for (const {row, label} of candidates) {
      let blockheight = null;
      const readIdentity = async (systemId, address) => {
        const res = await (deps.getIdentity ?? getIdentity)(systemId, address);
        blockheight = res?.result?.blockheight ?? null;
        return res;
      };
      const id = {identityAddress: row.identityAddress, network, label};
      // The claim's rule, on the ID's current definition: status, parent, signatures, primary addresses.
      const answer = await idRegistration(id, owner, {getIdentity: readIdentity, ...(deps.findCoin ? {findCoin: deps.findCoin} : {})});
      // One ID the chain did not answer for: the count is not known.
      if (answer === 'unknown') return unknown;
      if (answer === 'registered') found.push({fqn: freeIdFqn(label), label, identityAddress: row.identityAddress, network, height: blockheight});
    }
    if (found.length === 0) return {result: SEARCH.NONE, ids: []};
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
// start or the first Home focus), 'focus' (Home focus), 'online' (the connection returned), 'retry'
// ("Try again"), 'restore' (Creating). Only a profile with no answer yet, or an unknown one, is
// searched; a focus waits SEARCH_GAP_MS after the last search.
export const searchDue = (cur, reason, now) => {
  if (!cur) return true;
  if (cur.status !== SEARCH.UNKNOWN) return false;
  if (reason === 'focus') return !Number.isFinite(cur.at) || now - cur.at >= SEARCH_GAP_MS;
  return true;
};

// Whether the profile may be searched: no ID record in any state, no claim running, not a new-user
// profile, no offer of Skip, and an offer of the search only once per app run. Resolves to
// {ok, quiet}. A storage read that fails: no search (never on a guess).
async function eligibility(accountHash, deps) {
  try {
    if (await readValuIdStrict(accountHash)) return {ok: false};
    if (claimRunning(accountHash)) return {ok: false};
    const welcome = await (deps.readWelcome ?? readWelcome)(accountHash);
    if (welcome?.kind === 'created') return {ok: false};
    const offer = await readValuIdOfferStrict(accountHash);
    if (offer.idOffer && offer.idOfferFrom !== 'search') return {ok: false};
    if (offer.idOffer && searchedAgain.has(accountHash)) return {ok: false};
    return {ok: true, quiet: offer.idOffer};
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
  const busy = running.get(accountHash);
  if (busy) return busy;
  const now = ctx.now ?? Date.now;
  if (!searchDue(states.get(accountHash), reason, now())) return Promise.resolve(states.get(accountHash)?.status ?? null);
  const run = searchOnce(accountHash, {getState: ctx.getState, now}, deps)
    .catch(() => null)
    .finally(() => running.delete(accountHash));
  running.set(accountHash, run);
  return run;
}

async function searchOnce(accountHash, {getState, now}, deps) {
  const start = getState();
  const scope = captureSessionScope(start);
  const network = valuNetworkOf(start.authentication.activeAccount);
  const same = () => sessionScopeIsCurrent(getState(), scope) && valuNetworkOf(getState().authentication.activeAccount) === network;
  const {ok, quiet} = await eligibility(accountHash, deps);
  if (!ok || !same()) {
    // An ID record, a claim or an offer decides the row now.
    if (!ok && states.has(accountHash)) setState(accountHash, null);
    return null;
  }
  if (quiet) searchedAgain.add(accountHash);
  setState(accountHash, {status: SEARCH.SEARCHING, ids: [], at: now(), quiet});
  const {result, ids} = await findProfileValuIds({getState}, deps);
  // Another profile or session, or another network: the answer is not this profile's. Dropped.
  if (!same()) {
    setState(accountHash, null);
    return null;
  }
  if (result === SEARCH.UNKNOWN) {
    // After an earlier "none" the offer stays (nothing new is known).
    setState(accountHash, {status: quiet ? SEARCH.NONE : SEARCH.UNKNOWN, ids: [], at: now(), quiet});
    return quiet ? SEARCH.NONE : SEARCH.UNKNOWN;
  }
  if (result === SEARCH.NONE) {
    if (!quiet) {
      await setValuIdOffer(accountHash, {from: 'search', when: async () => same() && !(await readValuIdStrict(accountHash))});
    }
    setState(accountHash, {status: SEARCH.NONE, ids: [], at: now(), quiet});
    return SEARCH.NONE;
  }
  if (result === SEARCH.SEVERAL) {
    setState(accountHash, {status: SEARCH.SEVERAL, ids, at: now(), quiet});
    return SEARCH.SEVERAL;
  }
  setState(accountHash, {status: SEARCH.ONE, ids, at: now(), quiet});
  const used = await applyFoundId(accountHash, ids[0], {getState, now, scope, same}, deps);
  if (!used) {
    // Not written (the profile changed, a claim or a record came first): nothing of it stays.
    setState(accountHash, null);
    return null;
  }
  return SEARCH.ONE;
}

// Writes the found ID as the profile's registered ID, then links it. Resolves to true when the record
// was written for this profile. Never throws.
async function applyFoundId(accountHash, id, {getState, now, scope, same}, deps) {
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
    return false;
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
    const cur = valuIdSearchOf(accountHash);
    const id = cur?.status === SEARCH.SEVERAL ? cur.ids.find(i => i.identityAddress === identityAddress) : null;
    if (!id || running.has(accountHash)) return null;
    const scope = captureSessionScope(state);
    const network = valuNetworkOf(state.authentication.activeAccount);
    if (id.network !== network) return null;
    const same = () => sessionScopeIsCurrent(getState(), scope) && valuNetworkOf(getState().authentication.activeAccount) === network;
    const owner = state.authentication.activeAccount?.keys?.[network]?.vrpc?.addresses?.[0] ?? null;
    if (!owner) return null;
    const run = (async () => {
      const answer = await idRegistration(id, owner, {...(deps.getIdentity ? {getIdentity: deps.getIdentity} : {}), ...(deps.findCoin ? {findCoin: deps.findCoin} : {})});
      if (!same()) return null;
      if (answer === 'unknown') {
        setState(accountHash, {...cur, status: SEARCH.UNKNOWN, ids: [], at: now()});
        return SEARCH.UNKNOWN;
      }
      if (answer !== 'registered') {
        // It changed on the chain since the search: search again.
        setState(accountHash, null);
        return null;
      }
      setState(accountHash, {...cur, status: SEARCH.ONE, ids: [id], at: now()});
      if (await applyFoundId(accountHash, id, {getState, now, scope, same}, deps)) return SEARCH.ONE;
      setState(accountHash, null);
      return null;
    })()
      .catch(() => null)
      .finally(() => running.delete(accountHash));
    running.set(accountHash, run);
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
  const subscribe = useCallback(fn => {
    listeners.add(fn);
    return () => listeners.delete(fn);
  }, []);
  return useSyncExternalStore(subscribe, () => valuIdSearchOf(accountHash));
}

// Home: the search of the open profile at app start, on each focus (at most every SEARCH_GAP_MS
// while unknown) and when the connection returns. Returns the search state and retry().
export function useValuIdSearch({netInfo = NetInfo} = {}) {
  const store = useStore();
  const accountHash = useSelector(state => state.authentication.activeAccount?.accountHash ?? null);
  const storeRef = useRef(store);
  storeRef.current = store;
  const started = useRef(new Set());
  const search = useValuIdSearchState(accountHash);
  const run = useCallback(reason => runValuIdSearch({getState: storeRef.current.getState}, {reason}), []);
  useFocusEffect(
    useCallback(() => {
      if (!accountHash) return undefined;
      const first = !started.current.has(accountHash);
      started.current.add(accountHash);
      run(first ? 'start' : 'focus');
      return undefined;
    }, [accountHash, run]),
  );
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
