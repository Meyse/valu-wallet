// The art of the three slides of the tall Valu ID sheet (Max, 2026-12-18; spec section 6, the Paper
// component ported to react-native-svg). "Gradient line art" of DESIGN.md: the hexagon of the slides
// with the blue-to-green stroke (outlineGradient), one drawing inside it per slide. Box 354 x 400;
// the caller gives the size on screen (scaled down on a short phone), the stroke stays 2.4 on screen.
// Decorative: hidden from screen readers (the slide is one element, its title and line).
import React from 'react';
import {View} from 'react-native';
import Svg, {Circle, Defs, LinearGradient, Path, Rect, Stop, Text as SvgText} from 'react-native-svg';
import {outlineGradient, fonts} from '../theme/tokens';
import {useColors} from '../theme/theme';

export const SLIDE_ART_W = 354;
export const SLIDE_ART_H = 400;
const STROKE = 2.4;
const HEX =
  'M163.14 74.5Q177 66.5 190.86 74.5L283.14 127.79Q297 135.79 297 151.79L297 248.21Q297 264.21 283.14 272.21L190.86 325.5Q177 333.5 163.14 325.5L70.86 272.21Q57 264.21 57 248.21L57 151.79Q57 135.79 70.86 127.79Z';

// The size of the art in a box of width x height: the whole drawing, never larger than the mock-up.
export const slideArtSize = (width, height) => {
  const k = Math.max(0, Math.min(1, width / SLIDE_ART_W, height / SLIDE_ART_H));
  return {width: Math.floor(SLIDE_ART_W * k), height: Math.floor(SLIDE_ART_H * k)};
};

let count = 0;

// kind: 'age' | 'login' | 'money' (VALU_ID_SLIDES art). width, height: on screen.
export default function ValuIdSlideArt({kind, width, height, testID}) {
  const colors = useColors();
  const outline = outlineGradient(colors);
  const [id] = React.useState(() => `valuIdSlide${++count}`);
  const k = width / SLIDE_ART_W || 1;
  const sw = STROKE / k;
  const ink = `url(#${id})`;
  return (
    <View
      style={{width, height}}
      accessible={false}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      pointerEvents="none"
      testID={testID}>
      <Svg width={width} height={height} viewBox={`0 0 ${SLIDE_ART_W} ${SLIDE_ART_H}`} fill="none">
        <Defs>
          <LinearGradient id={id} gradientUnits="userSpaceOnUse" x1="57" y1="66" x2="297" y2="334">
            {outline.map((c, i) => (
              <Stop key={c} offset={i / (outline.length - 1)} stopColor={c} />
            ))}
          </LinearGradient>
        </Defs>
        <Path d={HEX} stroke={ink} strokeWidth={sw} />
        {kind === 'age' ? (
          <>
            {/* The "18+" is real text in Inter 600, centred in x 87..267, y 136..208. */}
            <SvgText x="177" y="195" textAnchor="middle" fontSize="64" fontFamily={fonts.semibold} fontWeight="600" fill={colors.text}>
              18+
            </SvgText>
            <Circle cx="177" cy="244" r="17" stroke={colors.success} strokeWidth={sw} />
            <Path d="M168.5 244.5L174.5 250.5L186 237.5" stroke={colors.success} strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round" />
          </>
        ) : null}
        {kind === 'login' ? (
          <>
            <Rect x="125" y="193" width="104" height="74" rx="18" stroke={ink} strokeWidth={sw} />
            <Path d="M150 193V161A27 27 0 0 1 204 161V176" stroke={ink} strokeWidth={sw} strokeLinecap="round" />
            <Circle cx="177" cy="223" r="7" fill={colors.text} />
            <Path d="M177 229V242" stroke={colors.text} strokeWidth={3.8 / k} strokeLinecap="round" />
          </>
        ) : null}
        {kind === 'money' ? (
          <>
            <Circle cx="192" cy="222" r="50" stroke={ink} strokeWidth={sw} />
            <Circle cx="192" cy="222" r="35" stroke={ink} strokeWidth={sw} />
            <Path d="M106 136L152.6 182.6M152.6 168.8V182.6H138.8" stroke={ink} strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round" />
          </>
        ) : null}
      </Svg>
    </View>
  );
}
