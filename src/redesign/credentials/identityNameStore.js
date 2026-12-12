// Issuer names kept on the device, so a credential screen shows the issuer's on-chain name in its
// first frame from the second time on (also after an app restart). For DISPLAY only: no trust or
// signature decision reads it (they use the i-address and the live check). Each entry is the pair
// `${systemId}:${iAddress}` -> {name, at}: the on-chain name a live lookup gave, and when. A revoked
// identity is never kept.
// The record shows which issuers an account holds credentials from, so it has the protection of the
// credentials: it is a second type (REDESIGN_ISSUER_NAMES) in the account's entry of the encrypted
// attestation file, encrypted with the same session password and cipher, written under the same
// file lock (rewriteAttestationTypeForUser, which never touches the credentials type). It is read
// only after unlock, re-encrypted by a password change, and removed with the account's entry
// (clearAccountLeftovers). Nothing of it is in plain storage.
import {REDESIGN_ISSUER_NAMES} from '../../utils/constants/attestations';

const MAX_ENTRIES = 200;
const MAX_NAME = 256;

const I_ADDRESS = /^i[1-9A-HJ-NP-Za-km-z]{33}$/;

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

// The account's stored names, {key: {name, at}}, decrypted with the account's session password.
// Only for the open, unlocked account: otherwise, and on any read or decrypt error, {} (the screens
// then look the names up as the first time).
export async function readStoredNames(accountHash) {
  if (!accountHash) return {};
  try {
    // Late imports: these modules pull in the Redux store and native modules.
    const store = require('../../store').default;
    const {captureSessionScope} = require('../../actions/actions/updates/sessionRequests');
    const {requestPassword} = require('../../utils/auth/authBox');
    const {decryptkey} = require('../../utils/seedCrypt');
    const {loadAttestationDataForUser} = require('../../utils/nativeStore/attestationDataStorage');
    const sealed = (await loadAttestationDataForUser(accountHash))?.[REDESIGN_ISSUER_NAMES];
    if (typeof sealed !== 'string') return {};
    const password = await requestPassword(captureSessionScope(store.getState(), accountHash));
    const text = decryptkey(password, sealed);
    return text === false ? {} : validNames(JSON.parse(text));
  } catch (e) {
    return {};
  }
}

// changes: {key: {name, at}} to set, or {key: null} to remove. Read, changed and written in one step
// under the attestation file lock, only while this account is the open one (the dispatcher refuses
// a write for another account). Best effort: a failed write only means the name is looked up again.
export async function changeStoredNames(accountHash, changes) {
  if (!accountHash) return;
  try {
    const store = require('../../store').default;
    const {captureSessionScope} = require('../../actions/actions/updates/sessionRequests');
    const {rewriteAttestationTypeForUser} = require('../../actions/actions/attestations/dispatchers/attestations');
    // The session open now: a write still queued after a lock and unlock (or a switch) is dropped.
    const sessionScope = captureSessionScope(store.getState(), accountHash);
    await rewriteAttestationTypeForUser(REDESIGN_ISSUER_NAMES, accountHash, existing => {
      const current = validNames(existing);
      for (const [key, e] of Object.entries(changes)) {
        if (e === null) delete current[key];
        else if (validEntry(key, e)) current[key] = {name: e.name, at: e.at};
      }
      // Bounded: the oldest entries go first.
      return Object.fromEntries(
        Object.entries(current)
          .sort((a, b) => b[1].at - a[1].at)
          .slice(0, MAX_ENTRIES),
      );
    }, {sessionScope});
  } catch (e) {
    // Display cache only.
  }
}

// A test build of this branch (afc404e3) kept the names in plain AsyncStorage under this prefix.
// Removed once per run; a failure tries again at the next load.
const PLAIN_PREFIX = 'valu.redesign.issuerNames.';
let plainDropped = null;
export function dropPlainStoredNames() {
  if (!plainDropped) {
    plainDropped = (async () => {
      try {
        const m = require('@react-native-async-storage/async-storage');
        const storage = m.default ?? m;
        const keys = ((await storage.getAllKeys()) || []).filter(k => typeof k === 'string' && k.startsWith(PLAIN_PREFIX));
        if (keys.length > 0) await storage.multiRemove(keys);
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
