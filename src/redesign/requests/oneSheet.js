// One request sheet at a time (state/useDeeplinkForward.js opens them). A new link takes the place of the open sheet,
// which stays as a row on Home. The open sheet holds its place while that would lose something: it is still being
// checked (it has no row yet), a confirm sheet is open, something is sent or was sent, its result shows, or it can
// have no row at all (a link with a key). New links then wait here, in order, until the sheet lets go or closes.
// In memory only, and only for the open session: a link can hold a key.
import {useCallback, useEffect, useLayoutEffect, useState, useSyncExternalStore} from 'react';

const holders = new Set();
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
export const nextLink = () => links[0] ?? null;
export function takeLink() {
  const [link = null, ...rest] = links;
  links = rest;
  return link;
}
// The way is free again for another reason (Home has the focus).
export const lookAgain = changed;

// The session of the open profile: a new object for each.
let session = {};
export const linkSession = () => session;
// It ends (a lock, another profile): no link of it stays for the next one.
export function endSession() {
  session = {};
  links = [];
  changed();
}

// The requests that the open sheets show, by their bytes: a sheet can open by the job of a Home row.
const shown = new Map();
export const isShown = hex => [...shown.values()].includes(hex);

// holds: the sheet holds its place now. isBusy(): an action runs, whatever the last render says. hex: what it shows.
// Returns a function that takes the place at once: call it when an action starts, before the next render.
export function useHoldSheet(holds, {isBusy = () => false, hex = null} = {}) {
  const [sheet] = useState(() => ({}));
  // After every render: a lock is no state.
  useLayoutEffect(() => {
    set(sheet, !!holds || isBusy() === true);
  });
  useLayoutEffect(() => {
    if (hex) {
      shown.set(sheet, hex);
      changed();
    }
    return () => void shown.delete(sheet);
  }, [sheet, hex]);
  // A sheet that is gone holds nothing, also when its action still runs (Android: a drag): that ends by itself,
  // another request cannot disturb it, and the same one is not answered twice (`underWay` in RequestSheet.js).
  useEffect(() => () => set(sheet, false), [sheet]);
  return useCallback(() => set(sheet, true), [sheet]);
}
