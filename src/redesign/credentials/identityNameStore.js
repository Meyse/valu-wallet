// Issuer names kept on the device, so a credential screen shows the issuer's on-chain name in its
// first frame from the second time on (also after an app restart). A CACHE for DISPLAY only: no
// trust or signature decision reads it (they use the i-address and the live check), and losing it
// only means the names are looked up again. Each entry is `${systemId}:${iAddress}` -> {name, at}:
// the on-chain name a live lookup gave, and when. A revoked identity is never kept.
// The record shows which issuers an account holds credentials from, so it is encrypted: one
// AsyncStorage key per account, its value sealed with the account's session password and the
// wallet's cipher (encryptkey / decryptkey, as the credentials). It is its own record: it never
// reads or writes the credential (attestation) file.
// Rules: read only for the open, unlocked account; a record that is missing, does not decrypt or
// does not parse counts as empty and is deleted; a failed write is ignored. A password change and
// an account removal delete it (it refills from the network). No recovery, journal or temp file.
const PREFIX = 'valu.redesign.issuerNameCache.';
const MAX_ENTRIES = 200;
const MAX_NAME = 256;

const I_ADDRESS = /^i[1-9A-HJ-NP-Za-km-z]{33}$/;
export const cacheKeyFor = accountHash => `${PREFIX}${accountHash}`;

// Late imports: these modules pull in the Redux store and native modules.
const storage = () => {
  const m = require('@react-native-async-storage/async-storage');
  return m.default ?? m;
};
const reduxStore = () => require('../../store').default;
const sessions = () => require('../../actions/actions/updates/sessionRequests');

const validKey = key => {
  const at = typeof key === 'string' ? key.indexOf(':') : -1;
  return at > 0 && I_ADDRESS.test(key.slice(0, at)) && I_ADDRESS.test(key.slice(at + 1));
};
const validEntry = (key, e) =>
  validKey(key) &&
  typeof e?.name === 'string' &&
  e.name.length > 0 &&
  e.name.length <= MAX_NAME &&
  e.name !== key.slice(key.indexOf(':') + 1) &&
  typeof e.at === 'number';

// Only valid pairs; anything else in the record is dropped.
const validNames = parsed => {
  const out = {};
  if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
    for (const [key, e] of Object.entries(parsed)) {
      if (validEntry(key, e)) out[key] = {name: e.name, at: e.at};
    }
  }
  return out;
};

// Reads, writes and deletes run one after another, so a read never deletes a record a write just
// replaced, and two writes do not drop each other's entry.
let queue = Promise.resolve();
const serial = job => {
  const run = queue.then(job, job);
  queue = run.catch(() => {});
  return run;
};

// The session password of scope, or null when that session is no longer the open one.
const passwordOf = async scope => {
  const {sessionScopeIsCurrent} = sessions();
  if (!sessionScopeIsCurrent(reduxStore().getState(), scope)) return null;
  try {
    return await require('../../utils/auth/authBox').requestPassword(scope);
  } catch (e) {
    return null;
  }
};

// The record of scope's account, decrypted: {names} (empty when there is none), or null when the
// session is not open (nothing is known, nothing deleted). A record that does not decrypt or parse
// is deleted and counts as empty.
const readRecord = async scope => {
  if (!sessions().sessionScopeIsCurrent(reduxStore().getState(), scope)) return null;
  const key = cacheKeyFor(scope.accountHash);
  const sealed = await storage().getItem(key);
  if (sealed == null) return {names: {}};
  const password = await passwordOf(scope);
  if (password == null) return null;
  let parsed = null;
  try {
    const text = require('../../utils/seedCrypt').decryptkey(password, sealed);
    parsed = typeof text === 'string' ? JSON.parse(text) : null;
  } catch (e) {
    parsed = null;
  }
  if (parsed == null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    await storage().removeItem(key);
    return {names: {}};
  }
  return {names: validNames(parsed)};
};

// The open account's stored names, {key: {name, at}}. Only for the open, unlocked account:
// otherwise, and on any error, {} (the screens then look the names up as the first time).
export function readStoredNames(accountHash) {
  if (!accountHash) return Promise.resolve({});
  const scope = sessions().captureSessionScope(reduxStore().getState(), accountHash);
  return serial(async () => {
    try {
      return (await readRecord(scope))?.names ?? {};
    } catch (e) {
      return {};
    }
  });
}

// changes: {key: {name, at}} to set, or {key: null} to remove. Written only while the session open
// at the call is still the open one (also after the encryption): a write never lands in another
// account or under another password. Best effort: a failed write only means a later lookup.
export function changeStoredNames(accountHash, changes) {
  if (!accountHash) return Promise.resolve();
  const {captureSessionScope, sessionScopeIsCurrent} = sessions();
  const scope = captureSessionScope(reduxStore().getState(), accountHash);
  return serial(async () => {
    try {
      const record = await readRecord(scope);
      if (record == null) return;
      const current = record.names;
      for (const [key, e] of Object.entries(changes || {})) {
        if (e === null) delete current[key];
        else if (validEntry(key, e)) current[key] = {name: e.name, at: e.at};
      }
      // Bounded: the oldest entries go first.
      const kept = Object.entries(current)
        .sort((a, b) => b[1].at - a[1].at)
        .slice(0, MAX_ENTRIES);
      const key = cacheKeyFor(accountHash);
      if (kept.length === 0) {
        await storage().removeItem(key);
        return;
      }
      const password = await passwordOf(scope);
      if (password == null) return;
      const sealed = await require('../../utils/seedCrypt').encryptkey(password, JSON.stringify(Object.fromEntries(kept)));
      if (typeof sealed !== 'string' || !sessionScopeIsCurrent(reduxStore().getState(), scope)) return;
      await storage().setItem(key, sealed);
    } catch (e) {
      // Display cache only.
    }
  });
}

// Deletes the account's record (account removal, password change). Queued after every write that
// started before, so no older write lands after it. Rejects when the delete fails.
export function removeStoredNames(accountHash) {
  if (!accountHash) return Promise.resolve();
  return serial(() => storage().removeItem(cacheKeyFor(accountHash)));
}

// A test build of this branch (afc404e3) kept the names in plain AsyncStorage under this prefix.
// Removed once per run at app start (and at the first load); a failure tries again later.
const PLAIN_PREFIX = 'valu.redesign.issuerNames.';
let plainDropped = null;
export function dropPlainStoredNames() {
  if (!plainDropped) {
    plainDropped = (async () => {
      try {
        const keys = ((await storage().getAllKeys()) || []).filter(k => typeof k === 'string' && k.startsWith(PLAIN_PREFIX));
        if (keys.length > 0) await storage().multiRemove(keys);
      } catch (e) {
        plainDropped = null;
      }
    })();
  }
  return plainDropped;
}

export const __resetPlainCleanupForTests = () => {
  plainDropped = null;
};
