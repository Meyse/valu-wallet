// Android tab icons with motion (Max, 2026-12-11, option 5 "Icon motion"). When a tab becomes
// selected, the Material 3 pill grows from its centre (100 ms) and the icon makes one small move
// of its own (340 ms): the door opens, the star turns, the coin lands, the sparks twinkle, the
// account tile pops. One shape for both states; the selected one has a heavier line and its own colour.
// Each moving part is its own view layer with a static SVG, so the motion is a view transform.
// Reanimated skips the motion when the system asks for reduced motion (its default).
import React, {createContext, useContext, useEffect, useRef} from 'react';
import {StyleSheet} from 'react-native';
import Animated, {
  Easing,
  Extrapolation,
  interpolate,
  useAnimatedStyle,
  useSharedValue,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import Svg, {Path} from 'react-native-svg';

const STANDARD = Easing.bezier(0.4, 0, 0.2, 1);
const EMPHASIZED = Easing.bezier(0.2, 0, 0, 1);
const PILL_MS = 100;
const RISE_MS = 150;
const SETTLE_MS = 190;

// pill: 0 (not selected) to 1 (selected). t: 0 to 1 over the whole move. k: 0 to 1 (the peak of
// an overshoot) to 2 (at rest). A tab that is selected on mount starts at rest.
export function useTabMotion(focused) {
  const pill = useSharedValue(focused ? 1 : 0);
  const t = useSharedValue(1);
  const k = useSharedValue(2);
  const last = useRef(focused);
  useEffect(() => {
    if (last.current === focused) return;
    last.current = focused;
    pill.value = withTiming(focused ? 1 : 0, {duration: PILL_MS, easing: STANDARD});
    if (!focused) return;
    t.value = 0;
    k.value = 0;
    t.value = withTiming(1, {duration: RISE_MS + SETTLE_MS, easing: EMPHASIZED});
    k.value = withSequence(
      withTiming(1, {duration: RISE_MS, easing: EMPHASIZED}),
      withTiming(2, {duration: SETTLE_MS, easing: EMPHASIZED}),
    );
  }, [focused, pill, t, k]);
  return {pill, t, k};
}

// The pill fill: fades in and grows from 30 % of its width.
export function usePillStyle(motion) {
  return useAnimatedStyle(() => ({
    opacity: motion.pill.value,
    transform: [{scaleX: interpolate(motion.pill.value, [0, 1], [0.3, 1])}],
  }));
}

// The account tile: shrinks, pops and settles.
export function usePopStyle(motion) {
  return useAnimatedStyle(() => ({
    transform: [{scale: interpolate(motion.k.value, [0, 1, 2], [0.78, 1.1, 1])}],
  }));
}

// The selected tab has a heavier line (2.25 instead of 1.5): a second sign besides the colour.
const SelectedContext = createContext(false);

const Part = ({color, children}) => (
  <Svg width={24} height={24} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={useContext(SelectedContext) ? 2.25 : 1.5} strokeLinecap="round" strokeLinejoin="round">
    {children}
  </Svg>
);

function HomeIcon({color, motion}) {
  const hop = useAnimatedStyle(() => ({
    transform: [{translateY: interpolate(motion.k.value, [0, 1, 2], [0, -2, 0])}],
  }));
  const door = useAnimatedStyle(() => ({
    transform: [{scaleY: interpolate(motion.t.value, [0, 1], [0.3, 1])}],
  }));
  return (
    <Animated.View style={[styles.box, hop]}>
      <Part color={color}>
        <Path d="M9 21H7C4.79086 21 3 19.2091 3 17V10.7076C3 9.30887 3.73061 8.01175 4.92679 7.28679L9.92679 4.25649C11.2011 3.48421 12.7989 3.48421 14.0732 4.25649L19.0732 7.28679C20.2694 8.01175 21 9.30887 21 10.7076V17C21 19.2091 19.2091 21 17 21H15M9 21H15" />
      </Part>
      <Animated.View style={[styles.layer, styles.doorOrigin, door]}>
        <Part color={color}>
          <Path d="M9 21V17C9 15.3431 10.3431 14 12 14C13.6569 14 15 15.3431 15 17V21" />
        </Part>
      </Animated.View>
    </Animated.View>
  );
}

function CredentialsIcon({color, motion}) {
  const star = useAnimatedStyle(() => ({
    transform: [
      {rotate: `${interpolate(motion.k.value, [0, 1, 2], [-72, 0, 0])}deg`},
      {scale: interpolate(motion.k.value, [0, 1, 2], [0.5, 1.14, 1])},
    ],
  }));
  return (
    <Animated.View style={styles.box}>
      <Part color={color}>
        <Path d="M12 12C14.2091 12 16 10.2091 16 8C16 5.79086 14.2091 4 12 4C9.79086 4 8 5.79086 8 8C8 10.2091 9.79086 12 12 12Z" />
        <Path d="M5 20V19C5 15.134 8.13401 12 12 12C13.0736 12 14.0907 12.2417 15 12.6736" />
      </Part>
      <Animated.View style={[styles.layer, styles.starOrigin, star]}>
        <Part color={color}>
          <Path d="M16.6349 16.4151L17.674 14.2121C17.8073 13.9293 18.1927 13.9293 18.326 14.2121L19.3651 16.4151L21.6886 16.7706C21.9867 16.8162 22.1055 17.1997 21.8897 17.4198L20.2087 19.1334L20.6054 21.5543C20.6564 21.8652 20.3446 22.1022 20.0778 21.9554L18 20.8118L15.9222 21.9554C15.6554 22.1022 15.3436 21.8652 15.3946 21.5543L15.7913 19.1334L14.1103 17.4198C13.8945 17.1997 14.0133 16.8162 14.3114 16.7706L16.6349 16.4151Z" />
        </Part>
      </Animated.View>
    </Animated.View>
  );
}

function MoneyIcon({color, motion}) {
  const tilt = useAnimatedStyle(() => ({
    transform: [{rotate: `${interpolate(motion.k.value, [0, 1, 2], [0, -9, 0])}deg`}],
  }));
  const coin = useAnimatedStyle(() => ({
    transform: [{scale: interpolate(motion.k.value, [0, 1, 2], [0.55, 1.12, 1])}],
  }));
  return (
    <Animated.View style={[styles.box, tilt]}>
      <Part color={color}>
        <Path d="M2 17V7C2 5.89543 2.89543 5 4 5H10H14H20C21.1046 5 22 5.89543 22 7V17C22 18.1046 21.1046 19 20 19H14H10H4C2.89543 19 2 18.1046 2 17Z" />
        <Path d="M18.5 12.01L18.51 11.9989" />
        <Path d="M5.5 12.01L5.51 11.9989" />
      </Part>
      <Animated.View style={[styles.layer, coin]}>
        <Part color={color}>
          <Path d="M12 15C10.3431 15 9 13.6569 9 12C9 10.3431 10.3431 9 12 9C13.6569 9 15 10.3431 15 12C15 13.6569 13.6569 15 12 15Z" />
        </Part>
      </Animated.View>
    </Animated.View>
  );
}

function AgentsIcon({color, motion}) {
  const big = useAnimatedStyle(() => ({
    transform: [{scale: interpolate(motion.k.value, [0, 1, 2], [0.55, 1.12, 1])}],
  }));
  // The small spark starts a little later than the large one.
  const small = useAnimatedStyle(() => {
    const late = interpolate(motion.k.value, [0.4, 1.3, 2], [0, 1, 2], Extrapolation.CLAMP);
    return {
      transform: [
        {rotate: `${interpolate(late, [0, 1, 2], [45, 0, 0])}deg`},
        {scale: interpolate(late, [0, 1, 2], [0.3, 1.18, 1])},
      ],
    };
  });
  return (
    <Animated.View style={styles.box}>
      <Animated.View style={[styles.layer, styles.bigSparkOrigin, big]}>
        <Part color={color}>
          <Path d="M8 15C12.8747 15 15 12.949 15 8C15 12.949 17.1104 15 22 15C17.1104 15 15 17.1104 15 22C15 17.1104 12.8747 15 8 15Z" />
        </Part>
      </Animated.View>
      <Animated.View style={[styles.layer, styles.smallSparkOrigin, small]}>
        <Part color={color}>
          <Path d="M2 6.5C5.13376 6.5 6.5 5.18153 6.5 2C6.5 5.18153 7.85669 6.5 11 6.5C7.85669 6.5 6.5 7.85669 6.5 11C6.5 7.85669 5.13376 6.5 2 6.5Z" />
        </Part>
      </Animated.View>
    </Animated.View>
  );
}

const ICONS = {Home: HomeIcon, Credentials: CredentialsIcon, Money: MoneyIcon, Agents: AgentsIcon};

// route: the tab route name. color: the stroke colour of the current state.
export default function AndroidTabIcon({route, color, motion, selected = false}) {
  const Shape = ICONS[route];
  return Shape ? (
    <SelectedContext.Provider value={selected}>
      <Shape color={color} motion={motion} />
    </SelectedContext.Provider>
  ) : null;
}

const styles = StyleSheet.create({
  box: {width: 24, height: 24},
  layer: {position: 'absolute', left: 0, top: 0, width: 24, height: 24},
  // Points in the 24 x 24 icon frame: the door sill, the centre of the star, the centre of each spark.
  doorOrigin: {transformOrigin: '12px 21px'},
  starOrigin: {transformOrigin: '18px 18px'},
  bigSparkOrigin: {transformOrigin: '15px 15px'},
  smallSparkOrigin: {transformOrigin: '6.5px 6.5px'},
});
