// The moving bar of the Valu ID sheet (DESIGN.md, "Valu ID sheet"), also on the "Making your Valu ID"
// page (onboarding/screens/MakingValuId.js): one place for both. Moved out of home/ValuIdSheet.js on
// 2026-12-18 with no change of look or motion.
import React, {useEffect, useRef, useState} from 'react';
import {Animated, Easing, View} from 'react-native';
import {themedStyles} from '../theme/theme';
import {useReduceMotion} from './stackMotion';

// One pass of the white segment, left to right or back.
export const BAR_PASS_MS = 1600;
const BAR_SEGMENT = 0.3;

// The moving bar (not a progress value): a white segment 30 % wide goes from left to right and
// back without end. Reduce Motion: the segment stays still in the middle. Decorative: the label
// above says the state.
export default function MovingBar({testID = 'valu-id-sheet-bar'}) {
  const styles = useStyles();
  const reduceMotion = useReduceMotion();
  const [width, setWidth] = useState(0);
  // Starts at 0 (the left end): a loop resets its passes to the value the Animated.Value was made
  // with before each round, so any other start value made the segment jump (Codex review).
  const t = useRef(new Animated.Value(0)).current;
  const still = reduceMotion || !width;
  useEffect(() => {
    if (still) {
      t.stopAnimation();
      return undefined;
    }
    t.setValue(0);
    const ease = Easing.inOut(Easing.ease);
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(t, {toValue: 1, duration: BAR_PASS_MS, easing: ease, useNativeDriver: true}),
        Animated.timing(t, {toValue: 0, duration: BAR_PASS_MS, easing: ease, useNativeDriver: true}),
      ]),
      {resetBeforeIteration: false},
    );
    loop.start();
    return () => loop.stop();
  }, [still, t]);
  const travel = width * (1 - BAR_SEGMENT);
  // Reduce Motion: still, in the middle.
  const translateX = still ? travel / 2 : t.interpolate({inputRange: [0, 1], outputRange: [0, travel]});
  return (
    <View
      style={styles.track}
      onLayout={e => setWidth(Math.round(e.nativeEvent.layout.width))}
      accessible={false}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      testID={testID}>
      {width ? <Animated.View style={[styles.segment, {width: width * BAR_SEGMENT, transform: [{translateX}]}]} /> : null}
    </View>
  );
}

const useStyles = themedStyles(colors => ({
  track: {height: 4, borderRadius: 2, backgroundColor: colors.movingTrack, overflow: 'hidden'},
  segment: {position: 'absolute', top: 0, bottom: 0, left: 0, borderRadius: 2, backgroundColor: colors.movingSegment},
}));
