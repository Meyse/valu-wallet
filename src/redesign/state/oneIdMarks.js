// Two facts per profile for the one-per-app rules (state/oneIdPerApp.js), kept on this phone so
// they outlive an app restart: what the restore search (state/valuIdSearch.js) learned that is not
// in an ID record. Booleans only: no name, no address, no identity data. Nothing is logged.
//   hasId: the chain search found the profile's Valu ID (one or several, also not saved), or the
//          Valu server says the wallet's ID exists or is being made (Rule 3). Removed by a real
//          "none" answer (the chain and the server say none).
//   hasCheck: the Valu server's status read of the search says the account has an identity check
//          (any state past "not started", also a HumanPass made on another phone) (Rule 2). Removed
//          when that read says there is none.
// Removed with the profile (profileLook.js clearProfileLook: account removal, name reuse).
import AsyncStorage from '@react-native-async-storage/async-storage';

export const oneIdMarksKey = accountHash => `valu.redesign.oneid.${accountHash}`;

// Resolves to {hasId, hasCheck}; a failed read is {false, false} (hide only: nothing is hidden on a
// guess).
export async function readOneIdMarks(accountHash) {
  const none = {hasId: false, hasCheck: false};
  if (!accountHash) return none;
  try {
    const raw = await AsyncStorage.getItem(oneIdMarksKey(accountHash));
    const record = raw ? JSON.parse(raw) : null;
    if (!record || typeof record !== 'object') return none;
    return {hasId: record.hasId === true, hasCheck: record.hasCheck === true};
  } catch (e) {
    return none;
  }
}

// change: {hasId?: boolean, hasCheck?: boolean}. Writes in order per profile; never throws.
const queues = new Map();
export function writeOneIdMarks(accountHash, change) {
  if (!accountHash || !change) return Promise.resolve();
  const prev = queues.get(accountHash) ?? Promise.resolve();
  const next = prev.then(async () => {
    try {
      const cur = await readOneIdMarks(accountHash);
      const merged = {...cur};
      if (typeof change.hasId === 'boolean') merged.hasId = change.hasId;
      if (typeof change.hasCheck === 'boolean') merged.hasCheck = change.hasCheck;
      if (merged.hasId === cur.hasId && merged.hasCheck === cur.hasCheck) return;
      if (!merged.hasId && !merged.hasCheck) await AsyncStorage.removeItem(oneIdMarksKey(accountHash));
      else await AsyncStorage.setItem(oneIdMarksKey(accountHash), JSON.stringify({hasId: merged.hasId, hasCheck: merged.hasCheck}));
    } catch (e) {
      // Memory of this run only (the search state); the next answer writes it again.
    }
  });
  queues.set(accountHash, next);
  next.finally(() => {
    if (queues.get(accountHash) === next) queues.delete(accountHash);
  });
  return next;
}
