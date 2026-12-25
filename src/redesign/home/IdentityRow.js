// The identity check row on Home (design A3): one row built as the Activity row (ActivityList.js:
// 40 px leading tile, title, one status line, chevron) in its own card, with the pass-card graphic
// as the tile. One tap opens the identity sheet. Screen readers: one element, the title and the
// status line, hint "Opens details", role button.
// busy: the check is starting (Verify now was pressed): the row does not open, a spinner takes the
// place of the chevron, and screen readers hear it as busy (it stays focusable).
// Close (Max, 2026-12-16): a success row (Valu ID ready) and "Verify your identity" have a close
// button in the place of the chevron, a control of its own after the row (row.close,
// credentials/valuIdRow.js and identityRow.js). The chevron, the spinner and the xmark share one
// trailing slot, centred in the card (Max, 2026-12-16): a bare xmark in the chevron's colour and
// stroke, 48 pt / dp touch area; Android adds the round Material ripple. The
// row then fades and folds up, the rows below move up; with Reduce Motion it only fades. Failure
// and in-progress rows have no close button.
// shine (Max, 2026-12-18, variation 3 of celebrations-part.html): the ready moment of the Valu ID
// row and of the HumanPass ready row. One band of light moves across the card from left to right, one time (about 900 ms), and a
// thin blue-to-green edge shows around the card for a moment. No size change. The caller passes it
// only once per ID and never with Reduce Motion. Decorative: hidden from screen readers.
import React, {useEffect, useRef, useState} from 'react';
import {ActivityIndicator, Animated, Easing, Pressable, StyleSheet, View} from 'react-native';
import {Text} from '../components/Text';
import Icon from '../components/Icon';
import {pressedStyle, rippleClip, useRipples} from '../components/press';
import {useReduceMotion} from '../components/stackMotion';
import Svg, {Defs, LinearGradient, Rect, Stop} from 'react-native-svg';
import {outlineGradient, radius, type} from '../theme/tokens';
import {themedStyles, useColors} from '../theme/theme';
import PassFan from '../credentials/PassFan';
import {breakableId} from '../credentials/breakableId';
import {identityRowLabel} from '../credentials/identityRow';
import {rowCloseHint, rowCloseLabel} from '../credentials/rowClose';

// The trailing slot and its marks: a 24 chevron (glyph 6 x 12) and a 20 close mark (glyph 10 x 10),
// both with a 2 stroke in the status line colour.
const TRAIL = 24;
const TRAIL_ICON = 24;
const CLOSE_ICON = 20;
// The marks take the token `trail`: the status line colour (textSecondary at 80 %) in the stroke itself: an opacity on the SVG view
// applied twice on Android (64 %, Android QA 2026-12-16).
// The motion of a close: the fade, then the fold (none with Reduce Motion).
export const CLOSE_FADE_MS = 180;
export const CLOSE_FOLD_MS = 220;
// The shine: the band crosses in SHINE_MS after SHINE_DELAY_MS; the edge shows for EDGE_MS.
export const SHINE_MS = 900;
export const SHINE_DELAY_MS = 100;
export const EDGE_MS = 3500;
const BAND_W = 150;
const HIDDEN = {accessible: false, accessibilityElementsHidden: true, importantForAccessibility: 'no-hide-descendants', pointerEvents: 'none'};

// The band and the edge over the card (absolute, clipped by the card's round corners).
function Shine({width, height}) {
  const colors = useColors();
  const outline = outlineGradient(colors);
  const styles = useStyles();
  const band = useRef(new Animated.Value(0)).current;
  const edge = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const run = Animated.parallel([
      Animated.timing(band, {toValue: 1, duration: SHINE_MS, delay: SHINE_DELAY_MS, easing: Easing.inOut(Easing.ease), useNativeDriver: true}),
      Animated.timing(edge, {toValue: 1, duration: EDGE_MS, easing: Easing.linear, useNativeDriver: true}),
    ]);
    run.start();
    return () => run.stop();
  }, [band, edge]);
  return (
    <View style={StyleSheet.absoluteFill} {...HIDDEN} testID="home-row-shine">
      <Animated.View style={[StyleSheet.absoluteFill, {opacity: edge.interpolate({inputRange: [0, 0.07, 0.77, 0.97, 1], outputRange: [0, 1, 1, 0, 0]})}]}>
        <Svg width={width} height={height}>
          <Defs>
            <LinearGradient id="rowShineEdge" x1="0" y1="0" x2="1" y2="1">
              {outline.map((c, i) => (
                <Stop key={c} offset={i / (outline.length - 1)} stopColor={c} />
              ))}
            </LinearGradient>
          </Defs>
          <Rect x={0.5} y={0.5} width={Math.max(0, width - 1)} height={Math.max(0, height - 1)} rx={radius.lg - 0.5} stroke="url(#rowShineEdge)" strokeWidth={1} fill="none" />
        </Svg>
      </Animated.View>
      <Animated.View
        style={[
          styles.band,
          {
            opacity: band.interpolate({inputRange: [0, 0.12, 0.88, 1], outputRange: [0, 1, 1, 0]}),
            transform: [{translateX: band.interpolate({inputRange: [0, 1], outputRange: [-BAND_W - 20, width + 20]})}, {skewX: '-18deg'}],
          },
        ]}>
        <Svg width={BAND_W} height="100%">
          <Defs>
            <LinearGradient id="rowShineBand" x1="0" y1="0" x2="1" y2="0">
              <Stop offset="0" stopColor="#FFFFFF" stopOpacity="0" />
              <Stop offset="0.3" stopColor="#78C8FF" stopOpacity="0.18" />
              <Stop offset="0.5" stopColor="#FFFFFF" stopOpacity="0.34" />
              <Stop offset="0.7" stopColor="#6EFFAA" stopOpacity="0.18" />
              <Stop offset="1" stopColor="#FFFFFF" stopOpacity="0" />
            </LinearGradient>
          </Defs>
          <Rect x={0} y={0} width={BAND_W} height="100%" fill="url(#rowShineBand)" />
        </Svg>
      </Animated.View>
    </View>
  );
}

// row: identityRowFor(...) (or valuIdRowFor(...), credentials/valuIdRow.js: the Valu ID row in the
// same form). loadError: S9 (the badge). art (optional): the tile in place of the pass-card fan.
// style (optional): the card's place (the second of two rows sits closer).
// onClose (optional): the row has a close button (row.close); called once the row has gone.
// hint (optional): what a tap opens, for screen readers (the HumanPass ready row opens the pass).
export default function IdentityRow({row, loadError, busy = false, onPress, onClose, art, style, shine = false, hint = 'Opens details', testID = 'home-identity-row'}) {
  const colors = useColors();
  const {RIPPLE, RIPPLE_ICON} = useRipples();
  const styles = useStyles();
  const reduceMotion = useReduceMotion();
  const closable = !!(onClose && row?.close);
  const fade = useRef(new Animated.Value(1)).current;
  const fold = useRef(new Animated.Value(0)).current;
  const height = useRef(0);
  // The card size for the shine; a shine started once runs to its end (it is not cut off by a
  // re-render that no longer asks for it).
  const [cardSize, setCardSize] = useState(null);
  const [shone, setShone] = useState(false);
  useEffect(() => {
    if (shine) setShone(true);
  }, [shine]);
  // The height and top margin the fold starts from, once the close was pressed.
  const [closing, setClosing] = useState(null);
  const {marginTop = 0, ...cardStyle} = StyleSheet.flatten([styles.card, style]);
  const close = () => {
    if (closing) return;
    setClosing({height: height.current, marginTop});
    const steps = [Animated.timing(fade, {toValue: 0, duration: CLOSE_FADE_MS, easing: Easing.out(Easing.quad), useNativeDriver: false})];
    if (!reduceMotion) {
      steps.push(Animated.timing(fold, {toValue: 1, duration: CLOSE_FOLD_MS, easing: Easing.inOut(Easing.cubic), useNativeDriver: false}));
    }
    Animated.sequence(steps).start(() => onClose());
  };
  const place = closing
    ? {
        opacity: fade,
        marginTop: fold.interpolate({inputRange: [0, 1], outputRange: [closing.marginTop, 0]}),
        height: fold.interpolate({inputRange: [0, 1], outputRange: [closing.height, 0]}),
        overflow: 'hidden',
      }
    : {opacity: fade, marginTop};
  const off = busy || !!closing;
  return (
    <Animated.View style={place} onLayout={e => !closing && (height.current = e.nativeEvent.layout.height)}>
      <View
        style={cardStyle}
        onLayout={e => {
          const {width, height: h} = e.nativeEvent.layout;
          setCardSize(c => (c && c.width === width && c.height === h ? c : {width, height: h}));
        }}>
        <Pressable
          testID={testID}
          onPress={off ? undefined : onPress}
          accessibilityRole="button"
          accessibilityLabel={identityRowLabel(row)}
          accessibilityHint={off ? undefined : hint}
          // A row with no action while busy (the Valu ID search's "Looking" row) is also disabled.
          accessibilityState={row?.busy === true ? {busy, disabled: true} : {busy}}
          android_ripple={off ? undefined : RIPPLE}
          style={({pressed}) => [rippleClip, styles.row, !off && pressedStyle(pressed, {opacity: 0.7})]}>
          <View style={styles.tileSlot}>
            {art ?? <PassFan state={row.state} loadError={loadError} size="tile" testID={`${testID}-art`} />}
          </View>
          <View style={styles.text}>
            {/* The title and the status line wrap (a 360 dp phone, larger text): never cut off. */}
            <Text style={[type.label, styles.title]}>{row.title}</Text>
            <Text style={[type.bodySmall, styles.muted]}>{row.fqn && row.line === row.fqn ? breakableId(row.line) : row.line}</Text>
          </View>
          {/* The trailing slot (Max, 2026-12-16): the chevron, the spinner or (as its own button
              below) the close mark, centred in the card and on one vertical line, as the chevron
              of the Apple setup cards. */}
          {busy ? (
            <View style={styles.trail}>
              <ActivityIndicator size="small" color={colors.textSecondary} testID={`${testID}-busy`} />
            </View>
          ) : closable ? (
            <View style={styles.trail} />
          ) : (
            <View style={styles.trail}>
              <Icon name="chevronRightSmall" size={TRAIL_ICON} color={colors.trail} />
            </View>
          )}
        </Pressable>
        {closable && !busy ? (
          <Pressable
            onPress={closing ? undefined : close}
            accessibilityRole="button"
            accessibilityLabel={rowCloseLabel(row)}
            accessibilityHint={rowCloseHint(row)}
            testID={`${testID}-close`}
            android_ripple={RIPPLE_ICON}
            style={({pressed}) => [styles.close, pressedStyle(pressed, {opacity: 0.7})]}>
            {/* A bare xmark in the colour and stroke of the chevron (no circle, so no conflict with the
                Liquid Glass rule for round buttons); Android keeps the round Material ripple. */}
            <Icon name="close" size={CLOSE_ICON} color={colors.trail} />
          </Pressable>
        ) : null}
        {(shine || shone) && cardSize && !reduceMotion ? <Shine width={cardSize.width} height={cardSize.height} /> : null}
      </View>
    </Animated.View>
  );
}

// The Activity row measures (ActivityList.js); the card has the row radius on all sides, so the
// ripple is cut to it.
const useStyles = themedStyles(colors => ({
  card: {marginTop: 33, marginHorizontal: 16, borderRadius: radius.lg, backgroundColor: colors.surfaceCard, overflow: 'hidden'},
  row: {flexDirection: 'row', gap: 16, paddingTop: 16, paddingHorizontal: 16},
  tileSlot: {paddingBottom: 16},
  text: {flex: 1, paddingBottom: 16, gap: 4},
  title: {color: colors.text},
  // The trailing slot: 24 wide at 16 from the card edge, so its centre is 28 from the edge. The
  // close button below has the same centre. paddingBottom 16 matches the text, so the slot centre is
  // the card centre.
  trail: {width: TRAIL, paddingBottom: 16, alignItems: 'center', justifyContent: 'center'},
  // The touch area of the close mark, 48 on both platforms (iOS needs 44 pt): over the empty
  // trailing slot, centred in the card (top and bottom 0), its centre 28 from the card edge.
  close: {position: 'absolute', top: 0, bottom: 0, right: 4, width: 48, alignItems: 'center', justifyContent: 'center'},
  muted: {color: colors.textSecondary, opacity: 0.8},
  band: {position: 'absolute', top: -6, bottom: -6, left: 0, width: BAND_W},
}));
