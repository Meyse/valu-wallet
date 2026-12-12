// Friendly on-chain names of identities (issuer, requester, recipient), looked up with the wallet's
// identity lookup (getidentity on the identity's own network) and kept in memory for this run of the
// app. The name never comes from the credential data. While the lookup runs, or when it fails, the
// caller shows the i-address.
// Issuer names are also kept on the device (identityNameStore.js: an encrypted cache record per
// account, readable only after unlock), so from the second time on the name shows in the first
// frame. A stored name is for display only, and it is checked
// again: the first screen in a run that shows it looks it up in the background, and the live answer
// replaces it (another name, no identity: the i-address, revoked: dropped from the store).
import {useEffect, useSyncExternalStore} from 'react';
import {convertFqnToDisplayFormat} from '../../utils/fullyqualifiedname';
import {
  __resetPlainCleanupForTests,
  changeStoredNames,
  dropPlainStoredNames,
  readStoredNames,
  removeStoredNames,
} from './identityNameStore';

const names = new Map(); // `${systemId}:${iAddress}` -> friendly name shown
const live = new Set(); // keys whose name a live lookup (or a live check) gave in this run
const dropped = new Set(); // keys a live lookup found no name for in this run
const pending = new Map(); // key -> Promise<string|null>
const persistWanted = new Set(); // keys a caller asked to keep on the device (issuers)
const looked = new Map(); // key -> {revoked}: what a live lookup of this run said
let scope = null; // account hash whose stored names are loaded
let stored = new Map(); // key -> name, as the store of `scope` holds it
// Whether `stored` is read for `scope`. Until then a live "no identity" or "revoked" answer removes
// the key from the store anyway (the record may hold it).
let storedLoaded = false;
const changedWhileLoading = new Set(); // keys a live answer changed before the read ended
// Counts loads and removals: a lookup writes to the store only when no account switch or removal
// came while it ran (a slow lookup of account A never writes into account B or a reused hash).
let loadToken = 0;

let version = 0;
const listeners = new Set();
const emit = () => {
  version += 1;
  listeners.forEach(l => l());
};
const subscribe = l => {
  listeners.add(l);
  return () => listeners.delete(l);
};
const useNamesVersion = () => useSyncExternalStore(subscribe, () => version);

const keyOf = (systemId, iAddress) => `${systemId}:${iAddress}`;
const isIAddress = v => typeof v === 'string' && /^i[1-9A-HJ-NP-Za-km-z]{33}$/.test(v);
const REVOKED = 0x8000; // identity flag (buildIdentityStateChange.js)

const store = (changes, token = loadToken) => {
  if (scope && token === loadToken) changeStoredNames(scope, changes);
};

// The open account's stored issuer names, read at sign-in and at an account switch (HomeShell).
// Stored names of the account before that no live lookup confirmed are no longer shown.
export async function loadStoredIdentityNames(accountHash) {
  const token = ++loadToken;
  dropPlainStoredNames();
  let changed = false;
  for (const key of stored.keys()) {
    if (!live.has(key) && names.delete(key)) changed = true;
  }
  stored = new Map();
  storedLoaded = false;
  changedWhileLoading.clear();
  scope = accountHash || null;
  if (changed) emit();
  if (!scope) return;
  const entries = await readStoredNames(scope);
  if (token !== loadToken) return;
  storedLoaded = true;
  for (const [key, e] of Object.entries(entries)) {
    // The read may be older than a live answer of this load: that answer already set the store.
    if (changedWhileLoading.has(key)) continue;
    stored.set(key, e.name);
    // A name only remembered from a signature check (no live lookup in this run): check it live.
    if (live.has(key) && !looked.has(key)) live.delete(key);
    // A live answer of this run wins over the store.
    if (!live.has(key) && !dropped.has(key) && !names.has(key)) {
      names.set(key, e.name);
      changed = true;
    }
  }
  if (changed) emit();
}

// Account removed (or its hash about to be reused): nothing more is written for it, its names leave
// memory, and its cache record is deleted. Called where the account's stored credentials are
// removed (redesign and old screens). A failed delete rejects, so clearAccountLeftovers stops the
// creation of a new account with this hash (as for its attestations).
export function forgetStoredIdentityNames(accountHash) {
  if (accountHash && accountHash === scope) {
    loadToken += 1;
    let changed = false;
    for (const key of stored.keys()) {
      if (!live.has(key) && names.delete(key)) changed = true;
    }
    stored = new Map();
    storedLoaded = false;
    scope = null;
    if (changed) emit();
  }
  return Promise.all([removeStoredNames(accountHash), dropPlainStoredNames()]).then(() => {});
}

// The password of these accounts changed: their cache records (sealed with the old password) are
// deleted, not re-encrypted. The open account keeps its names in memory; an issuer screen stores
// them again under the new password.
export function dropStoredIdentityNames(accountHashes) {
  const hashes = (accountHashes || []).filter(Boolean);
  if (scope && hashes.includes(scope)) {
    loadToken += 1; // a lookup or read of the old record writes nothing
    // Stored names no live lookup confirmed leave memory too: with `stored` empty, the next
    // account switch could no longer tell them apart, and would show them to that account.
    for (const key of stored.keys()) {
      if (!live.has(key)) names.delete(key);
    }
    stored = new Map();
    storedLoaded = true;
    emit();
  }
  // A failed delete is left: the old record no longer decrypts and is deleted at its next read.
  return Promise.all(hashes.map(hash => removeStoredNames(hash).catch(() => {}))).then(() => {});
}

// A name the wallet already checked on chain (for example the issuer of a verified signature).
export function rememberIdentityName(systemId, iAddress, name) {
  if (systemId && isIAddress(iAddress) && typeof name === 'string' && name && name !== iAddress) {
    const key = keyOf(systemId, iAddress);
    // A live answer of this run wins, also "no identity" (-5).
    if (live.has(key) || dropped.has(key)) return;
    // The name at the signature height: shown, never stored. A stored name of this identity is still
    // looked up live (it may be revoked now).
    names.set(key, name);
    if (!stored.has(key)) live.add(key);
    dropped.delete(key);
    emit();
  }
}

export const knownIdentityName = (systemId, iAddress) => names.get(keyOf(systemId, iAddress)) ?? null;

// Resolves to {name, revoked} (name null: the network has no identity with this address), or to
// null when the lookup failed (try again later).
async function defaultLookup(systemId, iAddress) {
  // Late imports: these modules pull in the Redux store and native modules.
  const VrpcProvider = require('../../utils/vrpc/vrpcInterface').default;
  const {CoinDirectory} = require('../../utils/CoinData/CoinDirectory');
  const {getSystemNameFromSystemId} = require('../../utils/CoinData/CoinData');
  const {getIdentity} = require('../../utils/api/channels/verusid/callCreators');
  const systemName = getSystemNameFromSystemId(systemId);
  if (!systemName) return null;
  const coin = CoinDirectory.getBasicCoinObj(systemName);
  VrpcProvider.initEndpoint(coin.system_id, coin.vrpc_endpoints[0]);
  const res = await getIdentity(coin.system_id, iAddress);
  // -5: the daemon has no such identity. An answer, not a failure: the stored name goes. Other
  // errors (also a reply getIdentity could not bind, -1) count as failures and keep it.
  if (res?.error?.code === -5) return {name: null, revoked: false};
  if (!res || res.error) return null;
  // getIdentity checks that the answer is for the identity asked for (validateLookupBinding).
  if (res.result?.identity?.identityaddress !== iAddress) return {name: null, revoked: false};
  const name = convertFqnToDisplayFormat(res.result.fullyqualifiedname || res.result.friendlyname) || null;
  const revoked = res.result.status === 'revoked' || (Number(res.result.identity.flags) & REVOKED) !== 0;
  return {name, revoked};
}

// The live answer for key: it replaces what memory and the store hold.
// token: loadToken when the lookup started; the store is changed only if it is still the same.
function applyLive(key, answer, token) {
  const result = typeof answer === 'string' ? {name: answer, revoked: false} : answer;
  const keep = persistWanted.delete(key);
  if (!result || typeof result !== 'object') return names.get(key) ?? null; // failed: keep the stored name
  const name = typeof result.name === 'string' && result.name ? result.name : null;
  const sameScope = token === loadToken;
  if (sameScope && !storedLoaded) changedWhileLoading.add(key);
  if (!name) {
    // No identity with this address: the screen shows the i-address, the store forgets the name.
    dropped.add(key);
    looked.delete(key);
    if (names.delete(key)) emit();
    if (sameScope && (stored.delete(key) || !storedLoaded)) store({[key]: null}, token);
    return null;
  }
  names.set(key, name);
  live.add(key);
  looked.set(key, {revoked: !!result.revoked});
  dropped.delete(key);
  if (!sameScope) {
    // Another account (or none) is open now: its store is not this lookup's.
  } else if (result.revoked) {
    // Shown as the live lookup gives it (as before), never kept on the device.
    if (stored.delete(key) || !storedLoaded) store({[key]: null}, token);
  } else if (stored.has(key) ? stored.get(key) !== name : keep && scope) {
    stored.set(key, name);
    store({[key]: {name, at: Date.now()}}, token);
  }
  emit();
  return name;
}

// Resolves to the friendly name, or null when the lookup fails (a failure is not kept, so a later
// screen tries again). persist: keep the name on the device for the open account (issuers only).
export function lookupIdentityName(systemId, iAddress, lookup = defaultLookup, {persist = false} = {}) {
  if (!systemId || !isIAddress(iAddress)) return Promise.resolve(null);
  const key = keyOf(systemId, iAddress);
  if (live.has(key)) {
    // Looked up live already in this run (for example as a signer filter): an issuer is kept now.
    const name = names.get(key);
    if (persist && name && looked.get(key)?.revoked === false && scope && !stored.has(key)) {
      stored.set(key, name);
      store({[key]: {name, at: Date.now()}});
    }
    return Promise.resolve(name ?? null);
  }
  if (persist) persistWanted.add(key);
  if (!pending.has(key)) {
    const token = loadToken;
    pending.set(
      key,
      Promise.resolve()
        .then(() => lookup(systemId, iAddress))
        .then(
          answer => {
            pending.delete(key);
            return applyLive(key, answer, token);
          },
          () => {
            pending.delete(key);
            return applyLive(key, null, token);
          },
        ),
    );
  }
  return pending.get(key);
}

const needsCheck = (systemId, iAddress) => !!systemId && isIAddress(iAddress) && !live.has(keyOf(systemId, iAddress));
// An issuer looked up live in this run (for example as a signer filter) but not stored yet.
const needsStore = (systemId, iAddress) => {
  const key = keyOf(systemId, iAddress);
  return !!scope && live.has(key) && looked.get(key)?.revoked === false && !stored.has(key);
};

// The friendly name of iAddress on systemId, or iAddress until (or unless) the lookup gives one.
// A value that is not an i-address (already a name) is returned as it is. A stored name shows at
// once and is looked up again in the background.
export function useIdentityName(iAddress, systemId, {persist = false} = {}) {
  useNamesVersion();
  const check = needsCheck(systemId, iAddress) || (persist && !!systemId && isIAddress(iAddress) && needsStore(systemId, iAddress));
  useEffect(() => {
    if (check) lookupIdentityName(systemId, iAddress, undefined, {persist});
  }, [iAddress, systemId, check, persist]);
  return (isIAddress(iAddress) && knownIdentityName(systemId, iAddress)) || iAddress;
}

// The same for a list of i-addresses: returns a function iAddress -> shown name.
export function useIdentityNames(iAddresses, systemId) {
  useNamesVersion();
  const missingKey = (iAddresses || []).filter(a => needsCheck(systemId, a)).join(',');
  useEffect(() => {
    if (missingKey) missingKey.split(',').forEach(a => lookupIdentityName(systemId, a));
  }, [missingKey, systemId]);
  return a => (isIAddress(a) ? knownIdentityName(systemId, a) ?? a : a);
}

// The same for identities on several networks: entries [{iAddress, systemId, persist}], each looked
// up on its own system (persist: an issuer, kept on the device). Returns (iAddress, systemId) ->
// shown name.
export function useIdentityNamesOn(entries) {
  useNamesVersion();
  const missing = new Map(); // key -> persist
  for (const e of entries || []) {
    const valid = !!e?.systemId && isIAddress(e?.iAddress);
    if (valid && (needsCheck(e.systemId, e.iAddress) || (e.persist === true && needsStore(e.systemId, e.iAddress)))) {
      const key = keyOf(e.systemId, e.iAddress);
      missing.set(key, missing.get(key) === true || e.persist === true);
    }
  }
  const missingKey = [...missing].map(([key, keep]) => `${key}${keep ? '+' : ''}`).join(',');
  useEffect(() => {
    if (!missingKey) return;
    missingKey.split(',').forEach(item => {
      const persist = item.endsWith('+');
      const key = persist ? item.slice(0, -1) : item;
      const at = key.lastIndexOf(':');
      lookupIdentityName(key.slice(0, at), key.slice(at + 1), undefined, {persist});
    });
  }, [missingKey]);
  return (a, systemId) => (isIAddress(a) && systemId ? knownIdentityName(systemId, a) ?? a : a);
}

export const __resetIdentityNamesForTests = () => {
  names.clear();
  live.clear();
  dropped.clear();
  pending.clear();
  persistWanted.clear();
  looked.clear();
  stored = new Map();
  storedLoaded = false;
  scope = null;
  loadToken += 1;
  __resetPlainCleanupForTests();
};
