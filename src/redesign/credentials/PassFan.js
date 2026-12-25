// The pass-card graphic of the identity check (design "8 Gradient line art", approved 2026-12-15):
// three outline cards in a fan, with the blue-to-green stroke of the "Your ID" header
// (theme/tokens.js outlineGradient, as accounts/AccountUi.js). The HumanPass is the front card. Until the pass is ready
// (S0 to S6, S9) it is a dashed outline; solid from S7 on (passIsReady), the same rule in every size.
// A small badge names the state (S1 arrow, S2 clock, S4 "!", S7 check).
// One component, three sizes: the 40 px row tile on Home, the sheet (150 wide) and the onboarding
// intro (300 wide, smaller on a narrow phone). A picture only: hidden from screen readers; the
// title and the status text next to it carry the state.
// Motion: the intro passes `CardView` and `cardStyle` from passFanMotion.js. Without them nothing
// moves.
import React from 'react';
import {View} from 'react-native';
import Svg, {Circle, Defs, LinearGradient, Path, Rect, Stop} from 'react-native-svg';
import {outlineGradient} from '../theme/tokens';
import {themedStyles, useColors} from '../theme/theme';
import {IDENTITY} from './proofOfPersonhoodStatus';

// The design box. Each card is 160 x 100 scaled by 0.74 (118.4 x 74), placed at its top left and
// turned about its centre (fan-variations.html, variation 8). The artwork is 150 x 112; a turned card
// reaches past it (the right card about 5 above, the cards 2 to the sides, with the stroke), and a
// parent that clips (the sheet's ScrollView) would cut it. So the box holds the artwork plus that
// inset: 3 left and right, 6 on top, and the cards are placed by it.
export const FAN_ART = {width: 150, height: 112};
const INSET = {x: 3, top: 6};
export const FAN_BOX = {width: FAN_ART.width + 2 * INSET.x, height: FAN_ART.height + INSET.top};
const CARD = {width: 118.4, height: 74, scale: 0.74};
export const FAN_CARDS = Object.freeze({
  left: {x: 4 + INSET.x, y: 8 + INSET.top, rotate: -9},
  right: {x: 28 + INSET.x, y: 4 + INSET.top, rotate: 8},
  humanPass: {x: 15 + INSET.x, y: 28 + INSET.top, rotate: 0},
});
// Back cards first: the HumanPass is drawn on top.
const ORDER = ['left', 'right', 'humanPass'];

// Artwork width (px) of each size (the graphic is FAN_BOX.width / FAN_ART.width wider, its inset). The intro can be smaller (`width`) on a narrow phone.
export const PASS_FAN_WIDTH = Object.freeze({tile: 36, sheet: 150, intro: 300});

// Fill of the cards: the colour behind the graphic, so a front card hides the lines behind it.
// tile: the row tile (#3D3D3D). The HumanPass has its own card colour once it exists.
const FILL = {tile: 'surfaceRaised', sheet: 'surface', intro: 'surface'}; // token names
// The ready HumanPass is a picture of the pass in its own card colour, the same in both sets.
const PASS_FILL = '#3A3D4F';
const PASS_INK = '#FFFFFF';
// Stroke widths and dashes in screen px, the same at every size (design: 1.8 back cards, 2.4 the
// HumanPass; dashes 4.5 / 3.5 in the tile, else 7 / 5).
const STROKE = {back: 1.8, pass: 2.4};
const DASH = {tile: [4.5, 3.5], sheet: [7, 5], intro: [7, 5]};

// The state badge: kind per state. Decorative: the text next to the graphic says the state.
const BADGE_OF = {
  [IDENTITY.STARTED]: 'arrow',
  [IDENTITY.IN_REVIEW]: 'clock',
  [IDENTITY.ON_HOLD]: 'clock',
  [IDENTITY.APPROVED]: 'clock',
  [IDENTITY.RETRY]: 'alert',
  [IDENTITY.REJECTED]: 'alert',
  [IDENTITY.PROOF_READY]: 'check',
};
// The HumanPass is solid (the card with its name bar and mark) only once it is ready: S7 and S8.
// Before that, in every state and every size, it is dashed.
export const passIsReady = state => state === IDENTITY.PROOF_READY || state === IDENTITY.DONE;

// S9 (approved, the last read failed): the alert badge.
export const badgeFor = (state, loadError = false) =>
  state === IDENTITY.APPROVED && loadError ? 'alert' : BADGE_OF[state] ?? null;

const BADGE_FILL = {arrow: 'primary', clock: 'primary', alert: 'warningIcon', check: 'success'}; // token names
// Badge size, ring and centre per graphic size. The ring is the colour behind the badge: the row
// card (#00000052 over #292929 = #1C1C1C), else the sheet or page colour. Centres from the design:
// tile: 18 at right -6, bottom -6 of the 40 tile; sheet: 30 at right 9, bottom 2 of the 150 box.
const BADGE = {
  tile: {size: 18, ring: 2, glyph: 12, ringColor: 'badgeRingRow'},
  sheet: {size: 30, ring: 3, glyph: 20, ringColor: 'surface', cx: (126 + INSET.x) / FAN_BOX.width, cy: (95 + INSET.top) / FAN_BOX.height},
  intro: {size: 40, ring: 4, glyph: 26, ringColor: 'surface', cx: (126 + INSET.x) / FAN_BOX.width, cy: (95 + INSET.top) / FAN_BOX.height},
};

function BadgeGlyph({kind, size}) {
  const INK = useColors().badgeInk;
  return (
    <Svg width={size} height={size} viewBox="0 0 12 12" fill="none">
      {kind === 'arrow' ? <Path d="M2.5 6H9M6.3 3.2L9 6L6.3 8.8" stroke={INK} strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" /> : null}
      {kind === 'clock' ? (
        <>
          <Circle cx={6} cy={6} r={4.4} stroke={INK} strokeWidth={1.5} />
          <Path d="M6 3.7V6L7.6 7" stroke={INK} strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" />
        </>
      ) : null}
      {kind === 'alert' ? (
        <>
          <Path d="M6 2.4V6.5" stroke={INK} strokeWidth={1.8} strokeLinecap="round" />
          <Circle cx={6} cy={9} r={1} fill={INK} />
        </>
      ) : null}
      {kind === 'check' ? <Path d="M2.6 6.3L5 8.6L9.4 3.6" stroke={INK} strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" /> : null}
    </Svg>
  );
}

// One card: a View at the card's place (turned about its centre) with the outline drawn inside it.
// k: px per design unit. The Svg uses the card's own units (160 x 100), so screen widths are divided
// by the card scale.
function Card({id, k, size, kind, dashed, CardView, style}) {
  const colors = useColors();
  const outline = outlineGradient(colors);
  const styles = useStyles();
  const w = CARD.width * k;
  const h = CARD.height * k;
  const unit = CARD.scale * k; // px per card unit
  const pass = kind === 'humanPass';
  const sw = (pass ? STROKE.pass : STROKE.back) / unit;
  const place = FAN_CARDS[kind];
  const gradient = `${id}-${kind}`;
  return (
    <CardView
      style={[
        styles.card,
        {left: place.x * k, top: place.y * k, width: w, height: h, transform: [{rotate: `${place.rotate}deg`}]},
        style,
      ]}>
      <Svg width={w} height={h} viewBox="0 0 160 100">
        <Defs>
          <LinearGradient id={gradient} x1="0" y1="0" x2="1" y2="0">
            {outline.map((c, i) => (
              <Stop key={c} offset={String(i / (outline.length - 1))} stopColor={c} />
            ))}
          </LinearGradient>
        </Defs>
        <Rect
          x={sw / 2}
          y={sw / 2}
          width={160 - sw}
          height={100 - sw}
          rx={7.3}
          fill={pass && !dashed ? PASS_FILL : colors[FILL[size]]}
          stroke={`url(#${gradient})`}
          strokeWidth={sw}
          strokeDasharray={pass && dashed ? DASH[size].map(d => d / unit) : undefined}
          opacity={dashed && !pass ? colors.outlineBackOpacity : 1}
        />
        {pass && !dashed ? (
          <>
            {/* The name bar and the Valu mark of the pass; the logo box only from the sheet size up. */}
            <Rect x={14} y={20} width={62} height={7} rx={3.5} fill={PASS_INK} opacity={0.85} />
            {size !== 'tile' ? <Rect x={118} y={12} width={28} height={28} rx={9} fill="#FFFFFF1F" stroke="#FFFFFF80" strokeWidth={1 / unit} /> : null}
            <Path d="M126 20L131.5 30L134 26M142 20L138 27" fill="none" stroke={PASS_INK} strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" />
          </>
        ) : null}
      </Svg>
    </CardView>
  );
}

let fanCount = 0;

// state: IDENTITY state (dashed HumanPass until S7, passIsReady). loadError: S9 (approved, the
// last read failed). size: 'tile' | 'sheet' | 'intro'. width: the graphic width (default
// PASS_FAN_WIDTH[size]). CardView, cardStyle: the motion of the cards (passFanMotion.js).
export default function PassFan({state, loadError = false, size = 'sheet', width, CardView = View, cardStyle, testID}) {
  const colors = useColors();
  const styles = useStyles();
  const [id] = React.useState(() => `passFan${++fanCount}`);
  const artW = width ?? PASS_FAN_WIDTH[size];
  const k = artW / FAN_ART.width;
  const graphicW = FAN_BOX.width * k;
  const graphicH = FAN_BOX.height * k;
  const dashed = !passIsReady(state);
  const badge = badgeFor(state, loadError);
  const b = BADGE[size];
  const scale = size === 'intro' ? artW / PASS_FAN_WIDTH.intro : 1;
  const bSize = b.size * scale;
  const outer = bSize + 2 * b.ring;

  const fan = (
    <View style={{width: graphicW, height: graphicH}}>
      {ORDER.map(kind => (
        <Card key={kind} id={id} k={k} size={size} kind={kind} dashed={dashed} CardView={CardView} style={cardStyle?.(kind)} />
      ))}
    </View>
  );

  const hidden = {accessible: false, accessibilityElementsHidden: true, importantForAccessibility: 'no-hide-descendants', pointerEvents: 'none'};
  const badgeView = badge ? (
    <View
      testID={testID ? `${testID}-badge-${badge}` : undefined}
      style={[
        styles.badge,
        {width: outer, height: outer, borderRadius: outer / 2, borderWidth: b.ring, borderColor: colors[b.ringColor], backgroundColor: colors[BADGE_FILL[badge]]},
        size === 'tile'
          ? {right: -6 - b.ring, bottom: -6 - b.ring}
          : {left: b.cx * graphicW - outer / 2, top: b.cy * graphicH - outer / 2},
      ]}>
      <BadgeGlyph kind={badge} size={b.glyph * scale} />
    </View>
  ) : null;

  if (size === 'tile') {
    // The 40 x 40 row tile (as the Activity row avatars); the badge sits over its lower right corner.
    return (
      <View {...hidden} style={styles.tileSlot} testID={testID}>
        <View style={styles.tile}>{fan}</View>
        {badgeView}
      </View>
    );
  }
  return (
    <View {...hidden} style={{width: graphicW, height: graphicH}} testID={testID}>
      {fan}
      {badgeView}
    </View>
  );
}

const useStyles = themedStyles(colors => ({
  card: {position: 'absolute'},
  tileSlot: {width: 40, height: 40},
  tile: {width: 40, height: 40, borderRadius: 12, backgroundColor: colors.surfaceRaised, alignItems: 'center', justifyContent: 'center'},
  badge: {position: 'absolute', alignItems: 'center', justifyContent: 'center'},
}));
