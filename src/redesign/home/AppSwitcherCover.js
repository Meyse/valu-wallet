// App switcher cover (iOS; lock screen report, version 6, Max 2026-12-16). The cover itself is
// native (ios/verusMobile/SceneDelegate.mm): it must be in place when iOS takes the app card, and a
// cover drawn by JS came too late (Max's iPhone, 2026-12-16). This component only tells the native
// side that the new design is on (the old UI keeps its splash cover, VerusMobile.js).
// While a Face ID or passcode prompt of the app is open, the cover stays off (utils/systemPrompt.js).
// Android: no cover; Recents shows the last screen, as before.
import {useEffect} from 'react';
import {NativeModules, Platform} from 'react-native';
import {useRedesignEnabled} from '../state/redesignState';

export const setCoverEnabled = enabled => {
  if (Platform.OS !== 'ios') return;
  try {
    NativeModules.ValuAppCover?.setEnabled?.(enabled);
  } catch (e) {
    // A native build without the module: no cover, the app still works.
  }
};

export default function AppSwitcherCover() {
  const enabled = useRedesignEnabled();
  useEffect(() => {
    setCoverEnabled(enabled);
  }, [enabled]);
  return null;
}
