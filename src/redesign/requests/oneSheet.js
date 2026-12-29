// One request sheet at a time (state/useDeeplinkForward.js opens them). A new link takes the place of the open sheet,
// which stays as a row on Home. The open sheet holds its place while that would lose something: it is still being
// checked (it has no row yet), a confirm sheet is open, something is sent or was sent, its result shows, or it can
// have no row at all (a link with a key). New links then wait here, in order, until the sheet lets go or closes.
// In memory only, and only for the open session: a link can hold a key.
import {useCallback, useEffect, useLayoutEffect, useState, useSyncExternalStore} from 'react';

const holders = new Set();
// Sheets that are gone while their action still runs (Android cannot refuse a drag of the system sheet).
const lingering = new Set();
let links = [];
// Counts the changes: a hold that comes and goes between two renders is one too.
let version = 0;
const listeners = new Set();
const changed = () => {
  version += 1;
  listeners.forEach(l => l());
};
const set = (sheet, on) => {
  if (holders.has(sheet) === on) return;
  if (on) holders.add(sheet);
  else holders.delete(sheet);
  changed();
};
const subscribe = l => {
  listeners.add(l);
  return () => listeners.delete(l);
};

export const sheetIsHeld = () => holders.size > 0;
// Changes with each hold and each waiting link.
export const useSheetChanges = () => useSyncExternalStore(subscribe, () => version);

// The links that wait: {hex, ...}. Each request once. first: it goes before the others.
export function addLink(link, {first = false} = {}) {
  if (links.some(l => l.hex === link.hex)) return;
  links = first ? [link, ...links] : [...links, link];
  changed();
}
export const hasLinks = () => links.length > 0;
export function takeLink() {
  const [link, ...rest] = links;
  links = rest;
  return link;
}
// The session ends: nothing of it stays for the next profile.
export function endSession() {
  links = [];
  lingering.forEach(end => end());
}

const LOOK_MS = 200;
// holds: the sheet holds its place now. busy: the lock (a ref) of an action that runs. Returns a function that takes
// the place at once: call it when the lock is set, before the next render.
export function useHoldSheet(holds, busy = null) {
  const [sheet] = useState(() => ({}));
  // After every render: the lock is no state.
  useLayoutEffect(() => set(sheet, !!holds || busy?.current === true));
  useEffect(
    () => () => {
      if (!busy?.current) return set(sheet, false);
      const end = () => {
        clearInterval(timer);
        lingering.delete(end);
        set(sheet, false);
      };
      const timer = setInterval(() => !busy.current && end(), LOOK_MS);
      lingering.add(end);
    },
    [sheet, busy],
  );
  return useCallback(() => set(sheet, true), [sheet]);
}
