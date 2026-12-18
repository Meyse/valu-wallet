// The Valu ID picture (valuid-status.html, "The picture"): the hexagon of Welcome to ValuMe with the
// blue-to-green outline of the HumanPass cards. Dashed while the ID is not ready, solid once it is
// ready. A small mark in the middle says the state (clock, check, "!", a magnifier while the chain
// search of a restored profile runs or waits); decorative only: the row
// and the sheet say the state in words. Sizes: 'tile' (the 40 row tile, as PassFan) and 'sheet'.
import React from 'react';
import {StyleSheet, View} from 'react-native';
import Svg, {Circle, Defs, LinearGradient, Path, Stop} from 'react-native-svg';
import {HEX_H, HEX_PATH, HEX_W} from '../components/hexPath';
import {OUTLINE_GRADIENT, colors} from '../theme/tokens';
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
const MARK_COLOR = {clock: colors.textSecondary, check: colors.success, alert: colors.highlight, search: colors.text};
// Solid (not dashed): an ID that is on the chain (ready, found, or several to choose from).
const SOLID = [VALU_ID_ROW.READY, VALU_ID_ROW.CHOOSE];

let count = 0;

function Mark({kind, size}) {
  const ink = MARK_COLOR[kind];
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

// state: VALU_ID_ROW. size: 'tile' | 'sheet'.
export default function ValuIdHex({state, size = 'sheet', testID}) {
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
            {OUTLINE_GRADIENT.map((c, i) => (
              <Stop key={c} offset={i / (OUTLINE_GRADIENT.length - 1)} stopColor={c} />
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
  const hidden = {accessible: false, accessibilityElementsHidden: true, importantForAccessibility: 'no-hide-descendants', pointerEvents: 'none'};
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

const styles = StyleSheet.create({
  // The 40 x 40 row tile (as PassFan's tile and the Activity row avatars).
  tile: {width: 40, height: 40, borderRadius: 12, backgroundColor: colors.surfaceRaised, alignItems: 'center', justifyContent: 'center'},
});
