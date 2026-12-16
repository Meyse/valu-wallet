// iOS: the redesigned screens run in the dark system style. The system then draws its own parts for
// a dark screen: the Liquid Glass and the dim of a system sheet, the keyboard and the alerts
// (DESIGN.md, Sheet and alert).
// Forced dark until light mode: Info.plist UIUserInterfaceStyle = Dark now makes the whole app dark,
// also the windows iOS makes later (the keyboard window; this override reaches only the windows
// that exist when it runs, likely why iOS 26.5 QA still showed a light keyboard). This hook stays as a second hold for the
// redesign; light mode removes both.
// Each redesigned root (the new Home, onboarding, the unlock screen) calls the hook. The style stays
// dark while one of them is mounted (Add account opens onboarding inside the new Home).
// Android: no change (there the call can restart the activity).
import {useEffect} from 'react';
import {Appearance, Platform} from 'react-native';

let users = 0;

export function useDarkSystemStyle() {
  useEffect(() => {
    if (Platform.OS !== 'ios') return undefined;
    users += 1;
    if (users === 1) Appearance.setColorScheme('dark');
    return () => {
      users -= 1;
      if (users === 0) Appearance.setColorScheme('unspecified');
    };
  }, []);
}
