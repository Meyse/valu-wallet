// "Open Settings" from the "iCloud Drive is off" sheets: opens the phone settings and runs `then`
// only once the app is active again. iOS ends the app (UIViewControllerHierarchyInconsistency)
// when a sheet Modal opens while the app is in the background, as it is right after
// Linking.openSettings(). `then` must still wait AFTER_SHEET_MS before it opens a sheet: the sheet
// that closed before Settings finishes its close only when the app is back (seen on iOS 26.5).
// If Settings does not open, `then` runs at once. Returns a function that cancels `then`.
import {AppState, Linking} from 'react-native';

export function openSettingsThen(then) {
  let sub = null;
  const done = () => {
    if (!sub) return;
    sub.remove();
    sub = null;
    then();
  };
  sub = AppState.addEventListener('change', state => {
    if (state === 'active') done();
  });
  Linking.openSettings().catch(done);
  return () => {
    sub?.remove();
    sub = null;
  };
}
