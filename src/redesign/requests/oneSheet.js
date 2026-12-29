// One request sheet at a time (state/useDeeplinkForward.js opens them). A new link takes the place of the open sheet,
// which stays as a row on Home. The open sheet holds its place while that would lose something: it is still being
// checked (it has no row yet), a confirm sheet is open, something is sent or was sent, its result shows, or it can
// have no row at all (a link with a key). New links then wait here, in order, until the sheet lets go or closes.
// In memory only, and only for the open session: a link can hold a key.
import {useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore} from 'react';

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
// The first one that fits, or null.
export function takeLink(fits = () => true) {
  const link = links.find(fits) ?? null;
  links = links.filter(l => l !== link);
  return link;
}
// The way is free again for another reason (Home has the focus).
export const lookAgain = changed;

// The session of the open profile: a new object for each.
let session = {};
export const linkSession = () => session;
// It ends (a lock, another profile): nothing of it stays for the next one, also no hold of an action that still runs.
export function endSession() {
  session = {};
  links = [];
  lingering.forEach(end => end());
  changed();
}

// The requests that the open sheets show, by their bytes: a sheet can open by the job of a Home row.
const shown = new Map();
export const isShown = hex => [...shown.values()].includes(hex);

const LOOK_MS = 200;
// holds: the sheet holds its place now. isBusy(): an action runs, whatever the last render says. hex: what it shows.
// Returns a function that takes the place at once: call it when an action starts, before the next render.
export function useHoldSheet(holds, {isBusy = () => false, hex = null} = {}) {
  const [sheet] = useState(() => ({session}));
  const latest = useRef(isBusy);
  // After every render: a lock is no state.
  useLayoutEffect(() => {
    latest.current = isBusy;
    set(sheet, !!holds || isBusy() === true);
  });
  useLayoutEffect(() => {
    if (hex) {
      shown.set(sheet, hex);
      changed();
    }
    return () => void shown.delete(sheet);
  }, [sheet, hex]);
  useEffect(
    () => () => {
      // Home ends the session before or after the sheets go: an old session holds nothing.
      if (sheet.session !== session || !latest.current()) return set(sheet, false);
      const end = () => {
        clearInterval(timer);
        lingering.delete(end);
        set(sheet, false);
      };
      const timer = setInterval(() => !latest.current() && end(), LOOK_MS);
      lingering.add(end);
    },
    [sheet],
  );
  return useCallback(() => set(sheet, true), [sheet]);
}
