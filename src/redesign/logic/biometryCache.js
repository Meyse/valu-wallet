// What getSupportedBiometryType() said last (src/utils/keychain/keychain.js), kept for this run of
// the app, so a screen that shows the Face ID row has it in its first frame. The value is read at
// unlock (ReturningUser) and again in the background when a screen that shows it gets focus and
// when the app comes back to the foreground, so a change in the OS settings shows without a restart.
// Only a UI hint: an action that needs biometry asks the OS again (refreshBiometry) before it runs.
import {useEffect, useSyncExternalStore} from 'react';
import {AppState} from 'react-native';
import {getSupportedBiometryType} from '../../utils/keychain/keychain';

let cached = null; // null: never read in this run
let pending = null;
const listeners = new Set();
let appStateSub = null;

const sameValue = (a, b) => a?.biometry === b?.biometry && a?.display_name === b?.display_name;

const set = value => {
  if (cached !== null && sameValue(cached, value)) return;
  cached = value;
  listeners.forEach(l => l());
};

export const peekBiometry = () => cached;

// Asks the OS now. One read at a time; resolves to the new value. A failed read counts as "no
// biometry", as the screens did before.
export function refreshBiometry(read = getSupportedBiometryType) {
  if (!pending) {
    pending = Promise.resolve()
      .then(read)
      .catch(() => ({biometry: false}))
      .then(value => {
        pending = null;
        set(value ?? {biometry: false});
        return cached;
      });
  }
  return pending;
}

const subscribe = listener => {
  listeners.add(listener);
  // Back from the OS settings: read again.
  if (!appStateSub && AppState?.addEventListener) {
    appStateSub = AppState.addEventListener('change', s => {
      if (s === 'active') refreshBiometry();
    });
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0 && appStateSub) {
      appStateSub.remove?.();
      appStateSub = null;
    }
  };
};

// The cached value (null only before the first read ever ends), read again when the screen mounts
// and each time it gets focus (navigation: the screen's navigation prop).
export function useBiometry(navigation) {
  const value = useSyncExternalStore(subscribe, peekBiometry);
  useEffect(() => {
    refreshBiometry();
    return navigation?.addListener?.('focus', () => refreshBiometry());
  }, [navigation]);
  return value;
}

export const __resetBiometryForTests = () => {
  cached = null;
  pending = null;
  listeners.clear();
  appStateSub = null;
};
