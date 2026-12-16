// App switcher cover (iOS; lock screen report, version 6, Max 2026-12-16): while the app is not
// active, a cover hides the wallet in the app switcher: the Home hexagons under the start screen
// glow, and a lock in the middle. No balances, names or addresses.
// The picture (assets/home/appSwitcherCover.jpg) is the Home hexagons with the start screen glow
// added on top, made once from the two. One still picture, because the app switcher image did not
// show the live Skia glow (iOS simulator, 2026-12-16).
// The cover is always mounted and hidden until needed, so the picture is ready when the app leaves.
// iOS makes the app "inactive" also while Face ID or the passcode prompt shows: the cover then stays
// off (utils/systemPrompt.js), so the screen behind the prompt does not change.
// Android: not covered here; Recents shows the last screen, as before.
import React, {useEffect, useState} from 'react';
import {AppState, Image, Platform, StyleSheet, View} from 'react-native';
import Icon from '../components/Icon';
import {systemPromptOpen} from '../../utils/systemPrompt';

const COVER = require('../assets/home/appSwitcherCover.jpg');

// Is the cover on for this app state? 'background' always; 'inactive' (app switcher, Control Centre,
// Notification Centre) only when no system prompt of the app is open.
export const coverOn = (state, promptOpen) => state === 'background' || (state === 'inactive' && !promptOpen);

export default function AppSwitcherCover() {
  const [on, setOn] = useState(false);
  useEffect(() => {
    if (Platform.OS !== 'ios') return undefined;
    const sub = AppState.addEventListener('change', state => setOn(coverOn(state, systemPromptOpen())));
    return () => sub.remove();
  }, []);
  if (Platform.OS !== 'ios') return null;
  return (
    <View
      style={[styles.cover, !on && styles.off]}
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants">
      <Image source={COVER} style={styles.fill} resizeMode="cover" accessibilityIgnoresInvertColors />
      <View style={styles.center}>
        <View style={styles.lock}>
          <Icon name="lockCover" />
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  cover: {position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: '#292929', zIndex: 1000},
  off: {opacity: 0},
  fill: {position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, width: '100%', height: '100%'},
  center: {position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center'},
  lock: {
    width: 80,
    height: 80,
    borderRadius: 40,
    backgroundColor: '#FFFFFF1F',
    borderWidth: 1,
    borderColor: '#FFFFFF2E',
    alignItems: 'center',
    justifyContent: 'center',
  },
});
