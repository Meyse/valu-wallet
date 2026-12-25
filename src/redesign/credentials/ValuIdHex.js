// The Valu ID picture (valuid-status.html, "The picture"): the hexagon of Welcome to Valu Wallet with the
// blue-to-green outline of the HumanPass cards. Dashed while the ID is not ready, solid once it is
// ready. A small mark in the middle says the state (clock, check, "!", a magnifier while the chain
// search of a restored profile runs or waits); decorative only: the row
// and the sheet say the state in words. Sizes: 'tile' (the 40 row tile, as PassFan) and 'sheet'.
// reveal (Max, 2026-12-18, with the shine of the Home row, celebrations-part.html variation 3): a
// ready hexagon starts in the look of "being made" (dashed, clock) and changes to its ready look
// (solid, check) in REVEAL_MS after REVEAL_DELAY_MS. The caller passes it once, never with Reduce
// Motion.
import React from 'react';
import {Animated, Easing, StyleSheet, View} from 'react-native';
import Svg, {Circle, Defs, LinearGradient, Path, Stop} from 'react-native-svg';
import {HEX_H, HEX_PATH, HEX_W} from '../components/hexPath';
import {outlineGradient} from '../theme/tokens';
import {themedStyles, useColors} from '../theme/theme';
import {VALU_ID_ROW} from './valuIdRow';

// Hexagon width on screen, stroke and dashes in screen px (as PassFan: 1.8 / 2.4, dashes 4.5 / 3.5
// in the tile, 7 / 5 in the sheet).
const SIZE = {
  tile: {width: 26, stroke: 1.8, dash: [4.5, 3.5], mark: 12},
  sheet: {width: 96, stroke: 2.4, dash: [7, 5], mark: 32},
};
const MARK = {
  [VALU_ID_ROW.REGISTERING]: 'clock',
  [VALU_ID_ROW.TAKING_LONGER]: 'clock',
  [VALU_ID_ROW.READY]: 'check',
  [VALU_ID_ROW.FAILED]: 'alert',
  [VALU_ID_ROW.NOT_AVAILABLE]: 'alert',
  [VALU_ID_ROW.LOOKING]: 'search',
  [VALU_ID_ROW.WAITING]: 'search',
};
const MARK_COLOR = {clock: 'textSecondary', check: 'success', alert: 'warningIcon', search: 'text'} // token names;
// Solid (not dashed): an ID that is on the chain (ready, found, or several to choose from).
const SOLID = [VALU_ID_ROW.READY, VALU_ID_ROW.CHOOSE];

let count = 0;
export const REVEAL_DELAY_MS = 300;
export const REVEAL_MS = 260;

function Mark({kind, size}) {
  const colors = useColors();
  const ink = colors[MARK_COLOR[kind]];
  return (
    <Svg width={size} height={size} viewBox="0 0 12 12" fill="none">
      {kind === 'clock' ? (
        <>
          <Circle cx={6} cy={6} r={4.6} stroke={ink} strokeWidth={1.2} />
          <Path d="M6 3.6V6L7.7 7.1" stroke={ink} strokeWidth={1.2} strokeLinecap="round" strokeLinejoin="round" />
        </>
      ) : null}
      {kind === 'check' ? <Path d="M2.4 6.3L5 8.8L9.6 3.4" stroke={ink} strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" /> : null}
      {kind === 'search' ? (
        <>
          <Circle cx={5.3} cy={5.3} r={3.4} stroke={ink} strokeWidth={1.2} />
          <Path d="M7.8 7.8L10.2 10.2" stroke={ink} strokeWidth={1.2} strokeLinecap="round" />
        </>
      ) : null}
      {kind === 'alert' ? (
        <>
          <Path d="M6 2.2V6.6" stroke={ink} strokeWidth={1.6} strokeLinecap="round" />
          <Circle cx={6} cy={9.2} r={0.95} fill={ink} />
        </>
      ) : null}
    </Svg>
  );
}

// state: VALU_ID_ROW. size: 'tile' | 'sheet'. reveal: see above (ready only).
export default function ValuIdHex({state, size = 'sheet', reveal = false, testID}) {
  const styles = useStyles();
  const revealing = reveal && state === VALU_ID_ROW.READY;
  const shown = useReveal(revealing);
  if (revealing || shown.started) {
    // The look before (being made) fades out while the ready look fades in; the tile stays.
    return (
      <View {...HIDDEN} style={size === 'tile' ? styles.tile : null} testID={testID}>
        <Animated.View style={{opacity: shown.progress.interpolate({inputRange: [0, 1], outputRange: [1, 0]})}}>
          <HexLook state={VALU_ID_ROW.REGISTERING} size={size} bare />
        </Animated.View>
        <Animated.View style={[styles.over, {opacity: shown.progress}]}>
          <HexLook state={state} size={size} bare />
        </Animated.View>
      </View>
    );
  }
  return <HexLook state={state} size={size} testID={testID} />;
}

// The reveal value: 0 (the look before) to 1 (ready), run once when `on` turns true.
function useReveal(on) {
  const value = React.useRef(new Animated.Value(0)).current;
  const [started, setStarted] = React.useState(false);
  React.useEffect(() => {
    if (!on) return undefined;
    setStarted(true);
    const run = Animated.timing(value, {toValue: 1, duration: REVEAL_MS, delay: REVEAL_DELAY_MS, easing: Easing.out(Easing.quad), useNativeDriver: true});
    run.start();
    return undefined;
  }, [on, value]);
  return {progress: value, started};
}

const HIDDEN = {accessible: false, accessibilityElementsHidden: true, importantForAccessibility: 'no-hide-descendants', pointerEvents: 'none'};

// bare: the hexagon alone (no tile, no screen reader props): a layer of the reveal.
function HexLook({state, size, bare = false, testID}) {
  const colors = useColors();
  const outline = outlineGradient(colors);
  const styles = useStyles();
  const [id] = React.useState(() => `valuIdHex${++count}`);
  const s = SIZE[size];
  const k = s.width / HEX_W; // px per hexagon unit
  const h = HEX_H * k;
  const dashed = !SOLID.includes(state);
  const mark = MARK[state];
  const hex = (
    <View style={{width: s.width, height: h, alignItems: 'center', justifyContent: 'center'}}>
      <Svg width={s.width} height={h} viewBox={`-8 -8 ${HEX_W + 16} ${HEX_H + 16}`} style={StyleSheet.absoluteFill}>
        <Defs>
          <LinearGradient id={id} x1="0" y1="0" x2="1" y2="1">
            {outline.map((c, i) => (
              <Stop key={c} offset={i / (outline.length - 1)} stopColor={c} />
            ))}
          </LinearGradient>
        </Defs>
        <Path
          d={HEX_PATH}
          stroke={`url(#${id})`}
          strokeWidth={s.stroke / k}
          strokeDasharray={dashed ? s.dash.map(d => d / k) : undefined}
          strokeLinecap="round"
          fill="none"
        />
      </Svg>
      {mark ? <Mark kind={mark} size={s.mark} /> : null}
    </View>
  );
  if (bare) return hex;
  const hidden = HIDDEN;
  if (size === 'tile') {
    return (
      <View {...hidden} style={styles.tile} testID={testID}>
        {hex}
      </View>
    );
  }
  return (
    <View {...hidden} testID={testID}>
      {hex}
    </View>
  );
}

const useStyles = themedStyles(colors => ({
  // The 40 x 40 row tile (as PassFan's tile and the Activity row avatars).
  tile: {width: 40, height: 40, borderRadius: 12, backgroundColor: colors.surfaceRaised, alignItems: 'center', justifyContent: 'center'},
  // absoluteFill, not absoluteFillObject: React Native 0.88 has no absoluteFillObject, and its spread
  // left this layer in the flow, under the first one, so the ready hexagon sat half a hexagon low in
  // its tile (QA 2026-12-18).
  over: {...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center'},
}));
