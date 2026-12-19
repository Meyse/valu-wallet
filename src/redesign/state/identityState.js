// The identity check memory of this phone, per account. No personal data.
// - Hidden cards: "Not now" (not started, not finished) lasts until the app starts again (memory
//   only); "Dismiss" of a final rejection is stored, so that card does not come back.
// - The SDK outcome of the last check, until the server state moves on from the state it had when
//   the SDK closed (memory only): the server can be behind for a while.
// - Sign-in only when needed (Max, 2026-12-15): `started` (stored) is set when Verify now, Continue
//   or Try again starts the check for this profile, or finds one on Valu (not on an offline press:
//   state/oneIdPerApp.js counts it as a check). Only then (or while an SDK outcome is kept)
//   does the app sign in to Valu and read the check status. A profile that never pressed it ("Do it
//   later") makes no Valu request for the check: its state is local (S0, or done with the proof in
//   the wallet).
// - The last state read in this app run (memory only), for the status line on the Profile tab
//   (Max, 2026-12-16): the Profile tab makes no Valu request of its own.
// - The HumanPass ready row seen (stored, `passSeen`): the store key of the pass (a hash of its
//   data, no field of it) whose Home ready row was shown (credentials/identityRow.js).
// Account hashes come from profile names: clearIdentityRecord (account removal, name reuse) drops
// all of it, so a new profile with an old name starts clean.
import {useEffect, useState} from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';

const keyFor = accountHash => `valu.redesign.identity.${accountHash}`;
// IDENTITY.REJECTED (credentials/proofOfPersonhoodStatus.js). Not imported: account cleanup loads
// this module, and that one loads the Valu service.
const STORED = ['rejected'];

const hidden = new Map(); // accountHash -> Set of states hidden until the next start
const outcomes = new Map(); // accountHash -> {server, state}
const started = new Set(); // accountHash: pressed Verify now (memory mirror of the stored flag)
const lastStates = new Map(); // accountHash -> the last state shown (useIdentityCheck)
const stateListeners = new Set();
// The newest server read of any useIdentityCheck instance (Home, the HumanPass sheet), per account:
// {raw, rev}. An instance that did not make it adopts it on focus (publishIdentityRead).
const sharedReads = new Map();
let sharedRev = 0;

const readRecord = async accountHash => {
  const raw = await AsyncStorage.getItem(keyFor(accountHash));
  const record = raw ? JSON.parse(raw) : null;
  return record && typeof record === 'object' ? record : {};
};
// Merges `change` into the stored record.
const writeRecord = async (accountHash, change) => {
  let record = {};
  try {
    record = await readRecord(accountHash);
  } catch (e) {
    // A damaged record is replaced.
  }
  await AsyncStorage.setItem(keyFor(accountHash), JSON.stringify({...record, ...change}));
};

export async function readIdentityDismissed(accountHash) {
  const states = [...(hidden.get(accountHash) ?? [])];
  try {
    const stored = (await readRecord(accountHash)).dismissed;
    if (Array.isArray(stored)) states.push(...stored.filter(s => STORED.includes(s)));
  } catch (e) {
    // A failed read shows the card again: never hides it by mistake.
  }
  return states;
}

export async function dismissIdentityCard(accountHash, state) {
  if (!accountHash) return;
  if (!STORED.includes(state)) {
    hidden.set(accountHash, new Set([...(hidden.get(accountHash) ?? []), state]));
    return;
  }
  try {
    await writeRecord(accountHash, {dismissed: [state]});
  } catch (e) {
    hidden.set(accountHash, new Set([...(hidden.get(accountHash) ?? []), state]));
  }
}

// The store key of the HumanPass whose ready row Home showed, or null. A failed read is null: the
// row shows again, never hidden by mistake.
export async function readHumanPassSeen(accountHash) {
  if (!accountHash) return null;
  try {
    const seen = (await readRecord(accountHash)).passSeen;
    return typeof seen === 'string' ? seen : null;
  } catch (e) {
    return null;
  }
}
// Throws on a failed write (the row then shows again on the next read).
export async function markHumanPassSeen(accountHash, id) {
  if (!accountHash || typeof id !== 'string') return;
  await writeRecord(accountHash, {passSeen: id});
}

// The user pressed Verify now (or Continue, Try again) for this profile: from now on the app may
// sign in to Valu and read the check status for it. Kept in memory at once (a failed write still
// counts for this app run), and stored.
export async function markIdentityStarted(accountHash) {
  if (!accountHash) return;
  started.add(accountHash);
  try {
    await writeRecord(accountHash, {started: true});
  } catch (e) {
    // Memory only until the next start.
  }
}

export async function readIdentityStarted(accountHash) {
  if (!accountHash) return false;
  if (started.has(accountHash)) return true;
  try {
    return (await readRecord(accountHash)).started === true;
  } catch (e) {
    // A failed read makes no Valu request: the state stays local.
    return false;
  }
}

// Pure: may the app sign in to Valu and read the check status? Only for a profile that pressed
// Verify now (started), or that has a check outcome kept from the SDK.
export const signInAllowed = ({started: pressed = false, keptOutcome = false} = {}) => pressed === true || keptOutcome === true;

export async function mayReadIdentityStatus(accountHash) {
  if (!accountHash) return false;
  return signInAllowed({started: await readIdentityStarted(accountHash), keptOutcome: outcomes.has(accountHash)});
}

// The SDK outcome `state` while the server says `server`. Same state: nothing to keep.
export const rememberOutcome = (accountHash, server, state) => {
  if (!accountHash) return;
  if (state === server) outcomes.delete(accountHash);
  else outcomes.set(accountHash, {server, state});
};

// The state to show for a server state: the kept SDK outcome until the server moves on.
export const withOutcome = (accountHash, server) => {
  const kept = outcomes.get(accountHash);
  if (!kept) return server;
  if (kept.server !== server) {
    outcomes.delete(accountHash);
    return server;
  }
  return kept.state;
};

// A server read ({state, reasonCode}) of this profile: other instances take it over on focus, with no
// new request. Returns its revision.
export const publishIdentityRead = (accountHash, raw) => {
  if (!accountHash) return 0;
  sharedRev += 1;
  sharedReads.set(accountHash, {raw, rev: sharedRev});
  return sharedRev;
};
export const sharedIdentityRead = accountHash => sharedReads.get(accountHash) ?? null;

// The state the check showed last for this profile (Home, Identity check): for the Profile tab.
export const noteIdentityState = (accountHash, state) => {
  if (!accountHash || !state || lastStates.get(accountHash) === state) return;
  lastStates.set(accountHash, state);
  stateListeners.forEach(fn => fn());
};
export const lastIdentityState = accountHash => lastStates.get(accountHash) ?? null;

// The last state of this profile, or null (not read in this app run), kept up to date.
export function useLastIdentityState(accountHash) {
  const [state, setState] = useState(() => lastIdentityState(accountHash));
  useEffect(() => {
    const update = () => setState(lastIdentityState(accountHash));
    update();
    stateListeners.add(update);
    return () => {
      stateListeners.delete(update);
    };
  }, [accountHash]);
  return state;
}

// Account removed, or its name used for a new profile. Throws on a failed delete (the caller's
// cleanup stops before a wallet is made).
export async function clearIdentityRecord(accountHash) {
  // The HumanPass offer kept in memory for this hash (credentials/humanPassOffer.js).
  require('../credentials/humanPassOffer').clearHumanPassMemory(accountHash);
  hidden.delete(accountHash);
  lastStates.delete(accountHash);
  outcomes.delete(accountHash);
  sharedReads.delete(accountHash);
  started.delete(accountHash);
  if ((await AsyncStorage.getItem(keyFor(accountHash))) != null) await AsyncStorage.removeItem(keyFor(accountHash));
}

// Tests: a new app start (the stored flag stays).
export const resetIdentityHidden = () => {
  hidden.clear();
  outcomes.clear();
  sharedReads.clear();
  started.clear();
  lastStates.clear();
};
