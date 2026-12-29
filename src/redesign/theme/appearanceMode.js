// The Appearance setting of the app (Max, 2026-12-29): same as the phone, always light or always dark.
// One choice for the whole app, not per profile. The native module ValuAppearance keeps it and gives
// the app that style: at the next start before the first frame, and at once when it changes. The
// colours (theme.js), the sheets and the bars then follow through the same system event as a change of
// the phone's own setting. The keyboard follows too on iOS; on Android the keyboard and the permission
// dialogs belong to other apps and follow the phone. JS forces no style.
import {useSyncExternalStore} from 'react';
import {NativeModules} from 'react-native';

export const APPEARANCE_MODES = [
  {mode: 'system', label: 'Same as phone'},
  {mode: 'light', label: 'Light'},
  {mode: 'dark', label: 'Dark'},
];

const native = NativeModules.ValuAppearance;
const known = mode => APPEARANCE_MODES.some(m => m.mode === mode);

const stored = native?.getConstants?.()?.mode;
let current = known(stored) ? stored : 'system';
const listeners = new Set();
const subscribe = listener => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export const useAppearanceMode = () => useSyncExternalStore(subscribe, () => current);

export function setAppearanceMode(mode) {
  if (!known(mode) || mode === current) return;
  native?.setMode(mode);
  current = mode;
  listeners.forEach(listener => listener());
}

export const appearanceLabel = mode => APPEARANCE_MODES.find(m => m.mode === mode).label;
