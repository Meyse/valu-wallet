// The automatic name check of Create a Valu@ address (mockup v2, Max 2026-12-16): no "Check
// availability" button. Each change of the label shows "Checking…" at once and asks the existing
// availability call (freeValuId.js checkFreeIdPublic, or any `check(label)` that throws an error with
// `refusal`) once the user stops typing for ID_CHECK_DELAY. Only the answer for the latest label
// counts. Pure (no React): the screen keeps one checker and shows its state.
// State: {status: 'idle' | 'checking' | 'available' | 'error', error, label}
//   error: 'unavailable' (taken or banned: the server says the same for both) | 'offline' |
//          'devMainnet' (a dev build on a mainnet profile) | 'failed'
import {ID_REFUSALS} from './freeValuId';

export const ID_CHECK_DELAY = 600;

export const IDLE = Object.freeze({status: 'idle', error: null, label: null});

// The status line under the field (one line, fixed room: nothing moves while it checks). Empty
// until there is a result: no hint before an error.
export const ID_CHECK_TEXT = {
  checking: 'Checking…',
  available: 'Available',
  short: 'Use at least 3 characters.',
  unavailable: 'This name is taken. Try another one.',
  offline: ID_REFUSALS.offline,
  devMainnet: 'This build does not check mainnet names.',
  failed: 'The name was not checked. Try again.',
};

const KNOWN = ['unavailable', 'offline', 'devMainnet'];

export function createIdChecker({check, onChange, delay = ID_CHECK_DELAY, timers = {setTimeout, clearTimeout}}) {
  let timer = null;
  let asked = 0;
  let state = IDLE;
  let stopped = false;
  const set = next => {
    state = next;
    if (!stopped) onChange(next);
  };
  const run = async (label, mine) => {
    try {
      await check(label);
      if (mine !== asked || stopped) return;
      set({status: 'available', error: null, label});
    } catch (e) {
      if (mine !== asked || stopped) return;
      set({status: 'error', error: KNOWN.includes(e?.refusal) ? e.refusal : 'failed', label});
    }
  };
  return {
    // label: the full label to check, or null (nothing to check: empty or too short).
    // now: check at once (the screen opens with a prepared name, or the user asks again).
    request(label, {now = false} = {}) {
      // The same label already checked or being checked: nothing new to ask (a failed check is
      // asked again).
      const failed = state.status === 'error' && state.error !== 'unavailable';
      if (!now && label && state.label === label && state.status !== 'idle' && !failed) return;
      timers.clearTimeout(timer);
      timer = null;
      const mine = (asked += 1);
      if (!label) {
        set(IDLE);
        return;
      }
      set({status: 'checking', error: null, label});
      if (now) run(label, mine);
      else timer = timers.setTimeout(() => run(label, mine), delay);
    },
    state: () => state,
    stop() {
      stopped = true;
      timers.clearTimeout(timer);
      asked += 1;
    },
  };
}
