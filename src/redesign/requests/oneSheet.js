// One request sheet at a time (state/useDeeplinkForward.js opens them). A new link takes the place of the open sheet,
// which stays as a row on Home. The open sheet holds its place while that would lose something: it is still being
// checked (it has no row yet), a confirm sheet is open, something is sent or was sent, its result shows, or it can
// have no row at all (a link with a key). The new link then waits until the sheet lets go or closes.
import {useCallback, useEffect, useLayoutEffect, useState, useSyncExternalStore} from 'react';

const holders = new Set();
const listeners = new Set();
const set = (sheet, on) => {
  if (holders.has(sheet) === on) return;
  if (on) holders.add(sheet);
  else holders.delete(sheet);
  listeners.forEach(l => l());
};
const subscribe = l => {
  listeners.add(l);
  return () => listeners.delete(l);
};

export const sheetIsHeld = () => holders.size > 0;
export const useSheetIsHeld = () => useSyncExternalStore(subscribe, sheetIsHeld);

// holds: the sheet holds its place now. busy: the lock (a ref) of an action that runs. Returns a function that takes
// the place at once: call it when the lock is set, before the next render.
export function useHoldSheet(holds, busy = null) {
  const [sheet] = useState(() => ({}));
  // After every render: the lock is no state.
  useLayoutEffect(() => set(sheet, !!holds || busy?.current === true));
  useEffect(() => () => set(sheet, false), [sheet]);
  return useCallback(() => set(sheet, true), [sheet]);
}
