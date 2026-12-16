// App switcher cover (iOS; lock screen report, version 6, Max 2026-12-16): while the app is not
// active, a cover hides the wallet in the app switcher. The Home hexagons, faint, under the start
// screen glow, and a lock in the middle. No balances, names or addresses.
// iOS makes the app "inactive" also while Face ID or the passcode prompt shows: the cover then stays
// off (utils/systemPrompt.js), so the screen behind the prompt does not change.
// Android: not covered here; Recents shows the last screen, as before.
import React, {useEffect, useState} from 'react';
import {AppState, Image, Platform, StyleSheet, View, useWindowDimensions} from 'react-native';
import {useSharedValue} from 'react-native-reanimated';
import OnboardingBackground from '../components/OnboardingBackground';
import {SCENES} from '../components/gradientMorph';
import Icon from '../components/Icon';
import {HEX_BACKGROUND} from './homeArt';
import {systemPromptOpen} from '../../utils/systemPrompt';

// Is the cover on for this app state? 'background' always; 'inactive' (app switcher, Control Centre,
// Notification Centre) only when no system prompt of the app is open.
export const coverOn = (state, promptOpen) => state === 'background' || (state === 'inactive' && !promptOpen);

function Cover() {
  const {width} = useWindowDimensions();
  const scene = useSharedValue(SCENES.hero);
  const opacity = useSharedValue(0.55);
  return (
    <View style={styles.cover} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Image
        source={HEX_BACKGROUND.source}
        style={[styles.hex, {width, height: Math.round(width / HEX_BACKGROUND.aspectRatio)}]}
        resizeMode="cover"
        accessibilityIgnoresInvertColors
      />
      <OnboardingBackground scene={scene} opacity={opacity} />
      <View style={styles.center}>
        <View style={styles.lock}>
          <Icon name="lockCover" />
        </View>
      </View>
    </View>
  );
}

export default function AppSwitcherCover() {
  const [on, setOn] = useState(false);
  useEffect(() => {
    if (Platform.OS !== 'ios') return undefined;
    const sub = AppState.addEventListener('change', state => setOn(coverOn(state, systemPromptOpen())));
    return () => sub.remove();
  }, []);
  return on ? <Cover /> : null;
}

const styles = StyleSheet.create({
  cover: {...StyleSheet.absoluteFillObject, backgroundColor: '#272727', zIndex: 1000},
  hex: {position: 'absolute', top: 0, left: 0, opacity: 0.6},
  center: {...StyleSheet.absoluteFillObject, alignItems: 'center', justifyContent: 'center'},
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
