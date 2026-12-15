// The entry motion of the pass-card fan (credentials/PassFan.js) on the onboarding intro. All motion
// values are in PASS_FAN_MOTION, so a new motion for the line-art cards is one change here.
// Now: "Fan out" (intro-motion.html, variation 3): the three cards start as one stack on the
// HumanPass (the back cards at its place, not turned; the HumanPass a little smaller), and the left
// and right cards open into the fan. The stack shows from the first frame; the screen's own content
// fade (FadeView, Layout.js) is its fade in. The fan opens once, when the screen's card has ended its
// transition in (its opening transitionEnd, as useCardEntered): before that the screen is still
// fading in, and the motion ended before the screen could be seen (device rounds, 2026-12-15).
// Nothing else moves. Reduce Motion (iOS) / Remove animations (Android): the end pose from the first
// frame, with no motion; also when the setting turns on while the motion plays or later (the live
// setting, useReduceMotion).
// Shared values are read only in the animated styles (worklets), never during a render.
import {useEffect, useRef} from 'react';
import Animated, {cancelAnimation, useAnimatedStyle, useSharedValue, withDelay, withSpring} from 'react-native-reanimated';
import {useReduceMotion} from '../components/stackMotion';
import {useCardEntered} from '../backup/useCardEntered';
import {FAN_ART, FAN_CARDS} from './PassFan';

export const PASS_FAN_MOTION = Object.freeze({
  name: 'Fan out',
  // Reanimated withSpring.
  spring: {damping: 15, stiffness: 190, mass: 1},
  // Start of each card (ms), from the end of the screen's transition in.
  delay: {humanPass: 0, left: 80, right: 120},
  // Start pose. The back cards start on the HumanPass, not turned (a stack). The HumanPass starts a
  // little smaller (design: 0.9 to 0.94 of its fan size).
  from: {humanPassScale: 0.96, backOnHumanPass: true, backRotate: 0},
});

// Card centre in design units.
const centre = kind => ({x: FAN_CARDS[kind].x + 59.2, y: FAN_CARDS[kind].y + 37});

// The card's opening transitionEnd; without a navigation (a screen outside a stack) at once.
const NO_LISTENER = {addListener: () => () => {}};
function useEntered(navigation) {
  const entered = useCardEntered(navigation?.addListener ? navigation : NO_LISTENER);
  return entered || !navigation?.addListener;
}

// width: the graphic width (px), as passed to PassFan. navigation: the screen's navigation (the
// motion waits for its card's transition in). Returns the PassFan props {CardView, cardStyle}.
export function usePassFanMotion({width, navigation}) {
  const reduce = useReduceMotion();
  const entered = useEntered(navigation);
  const k = width / FAN_ART.width;
  const m = PASS_FAN_MOTION;
  // 0: the stack, 1: the fan. Reduce Motion: the fan from the first frame.
  const start = reduce ? 1 : 0;
  const pass = useSharedValue(start);
  const left = useSharedValue(start);
  const right = useSharedValue(start);
  // The motion plays at most once (not again when Reduce Motion turns off).
  const played = useRef(reduce);

  useEffect(() => {
    if (reduce) {
      // At once to the end pose, also in the middle of the motion.
      [pass, left, right].forEach(v => {
        cancelAnimation(v);
        v.value = 1;
      });
      played.current = true;
      return;
    }
    if (played.current || !entered) return;
    played.current = true;
    pass.value = withDelay(m.delay.humanPass, withSpring(1, m.spring));
    left.value = withDelay(m.delay.left, withSpring(1, m.spring));
    right.value = withDelay(m.delay.right, withSpring(1, m.spring));
    // When the card has entered, and when the setting changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reduce, entered]);

  // Plain numbers for the UI thread: the offset from each back card to the HumanPass (px), the
  // start and end turn.
  const hp = centre('humanPass');
  const pose = kind => {
    const c = centre(kind);
    const onPass = m.from.backOnHumanPass;
    return {dx: onPass ? (hp.x - c.x) * k : 0, dy: onPass ? (hp.y - c.y) * k : 0, r0: m.from.backRotate, r1: FAN_CARDS[kind].rotate};
  };
  const l = pose('left');
  const r = pose('right');
  const s0 = m.from.humanPassScale;
  const leftStyle = useAnimatedStyle(() => ({
    transform: [{translateX: l.dx * (1 - left.value)}, {translateY: l.dy * (1 - left.value)}, {rotate: `${l.r0 + (l.r1 - l.r0) * left.value}deg`}],
  }));
  const rightStyle = useAnimatedStyle(() => ({
    transform: [{translateX: r.dx * (1 - right.value)}, {translateY: r.dy * (1 - right.value)}, {rotate: `${r.r0 + (r.r1 - r.r0) * right.value}deg`}],
  }));
  const passStyle = useAnimatedStyle(() => ({
    transform: [{scale: s0 + (1 - s0) * pass.value}],
  }));

  const styles = {left: leftStyle, right: rightStyle, humanPass: passStyle};
  return {CardView: Animated.View, cardStyle: kind => styles[kind]};
}
