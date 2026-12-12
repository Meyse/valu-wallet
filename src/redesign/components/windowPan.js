// Android: the window does not pan for the keyboard while a holder needs that (native
// VerusSecureWindow.setAdjustNothing, API 30 and later). The manifest keeps adjustPan for the old
// UI. Holders: a dense screen that has navigation focus (Layout.js), and an open system sheet,
// which lifts itself above the keyboard (with a pan too, the sheet floated far above the
// keyboard). A count, not a flag: the next holder can start before the last one stops.
import {NativeModules, Platform} from 'react-native';

let holders = 0;

const setAdjustNothing = on => {
  if (Platform.OS !== 'android') return;
  try {
    NativeModules.VerusSecureWindow?.setAdjustNothing?.(on);
  } catch (e) {
    // A stale native build without the method: the window pans as before.
  }
};

// Returns the release function. Release more than once has no effect.
export function holdNoWindowPan() {
  let held = true;
  holders += 1;
  if (holders === 1) setAdjustNothing(true);
  return () => {
    if (!held) return;
    held = false;
    holders = Math.max(0, holders - 1);
    if (holders === 0) setAdjustNothing(false);
  };
}
