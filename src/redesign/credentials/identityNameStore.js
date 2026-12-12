// Issuer names kept on the device, so a credential screen shows the issuer's on-chain name in its
// first frame from the second time on (also after an app restart). For DISPLAY only: no trust or
// signature decision reads it (they use the i-address and the live check). Each entry is the
// public pair `${systemId}:${iAddress}` -> {name, at}: the on-chain name a live lookup gave, and
// when. No credential content, no user data. One record per account hash, like the credentials
// themselves (ATTESTATIONS_PROVISIONED is per account); removed with the account's credentials
// (clearAccountLeftovers). A revoked identity is never kept.
const PREFIX = 'valu.redesign.issuerNames.';
const MAX_ENTRIES = 200;
const MAX_NAME = 256;

const I_ADDRESS = /^i[1-9A-HJ-NP-Za-km-z]{33}$/;
export const keyFor = accountHash => `${PREFIX}${accountHash}`;

// Late import: in tests without the native module a failed import only turns the store off.
const storage = () => {
  const m = require('@react-native-async-storage/async-storage');
  return m.default ?? m;
};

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

// The account's stored names, {key: {name, at}}. Anything else in the record is dropped. A read
// error gives {} (the screens then look the names up as the first time).
export async function readStoredNames(accountHash) {
  if (!accountHash) return {};
  try {
    const raw = await storage().getItem(keyFor(accountHash));
    const parsed = raw ? JSON.parse(raw) : null;
    const out = {};
    if (parsed && typeof parsed === 'object') {
      for (const [key, e] of Object.entries(parsed)) {
        if (validEntry(key, e)) out[key] = {name: e.name, at: e.at};
      }
    }
    return out;
  } catch (e) {
    return {};
  }
}

// Writes run one after another, so two lookups that end together do not drop each other's entry.
let queue = Promise.resolve();
const serial = job => {
  const run = queue.then(job, job);
  queue = run.catch(() => {});
  return run;
};

// changes: {key: {name, at}} to set, or {key: null} to remove. Best effort: a failed write only
// means the name is looked up again next time.
export function changeStoredNames(accountHash, changes) {
  if (!accountHash) return Promise.resolve();
  return serial(async () => {
    try {
      const current = await readStoredNames(accountHash);
      for (const [key, e] of Object.entries(changes)) {
        if (e === null) delete current[key];
        else if (validEntry(key, e)) current[key] = {name: e.name, at: e.at};
      }
      // Bounded: the oldest entries go first.
      const kept = Object.entries(current)
        .sort((a, b) => b[1].at - a[1].at)
        .slice(0, MAX_ENTRIES);
      if (kept.length === 0) await storage().removeItem(keyFor(accountHash));
      else await storage().setItem(keyFor(accountHash), JSON.stringify(Object.fromEntries(kept)));
    } catch (e) {
      // Display cache only.
    }
  });
}

// Account removed (or its hash reused by a new account): its names go with its credentials.
export function removeStoredNames(accountHash) {
  if (!accountHash) return Promise.resolve();
  return serial(() => storage().removeItem(keyFor(accountHash)));
}
