// The identity check row on Home (design A3): one row built as the Activity row (ActivityList.js:
// 40 px leading tile, title, one status line, chevron) in its own card, with the pass-card graphic
// as the tile. One tap opens the identity sheet. Screen readers: one element, the title and the
// status line, hint "Opens details", role button.
// busy: the check is starting (Verify now was pressed): the row does not open, a spinner takes the
// place of the chevron, and screen readers hear it as busy (it stays focusable).
// Close (Max, 2026-12-16): a success row (Valu ID ready) and "Verify your identity" have a close
// button in the place of the chevron, a control of its own after the row (row.close,
// credentials/valuIdRow.js and identityRow.js). iOS: the small round close button of a TipKit tip
// (TipView), 44 pt touch area. Android: a 48 dp Material icon button with the round ripple. The
// row then fades and folds up, the rows below move up; with Reduce Motion it only fades. Failure
// and in-progress rows have no close button.
import React, {useRef, useState} from 'react';
import {ActivityIndicator, Animated, Easing, Platform, Pressable, StyleSheet, View} from 'react-native';
import {SvgXml} from 'react-native-svg';
import {Text} from '../components/Text';
import Icon from '../components/Icon';
import {RIPPLE, RIPPLE_ICON, pressedStyle, rippleClip} from '../components/press';
import {useReduceMotion} from '../components/stackMotion';
import {colors, radius, type} from '../theme/tokens';
import {HOME_SVG} from './homeArt';
import PassFan from '../credentials/PassFan';
import {breakableId} from '../credentials/breakableId';
import {identityRowLabel} from '../credentials/identityRow';
import {rowCloseHint, rowCloseLabel} from '../credentials/rowClose';

const IS_ANDROID = Platform.OS === 'android';
// The motion of a close: the fade, then the fold (none with Reduce Motion).
export const CLOSE_FADE_MS = 180;
export const CLOSE_FOLD_MS = 220;

// row: identityRowFor(...) (or valuIdRowFor(...), credentials/valuIdRow.js: the Valu ID row in the
// same form). loadError: S9 (the badge). art (optional): the tile in place of the pass-card fan.
// style (optional): the card's place (the second of two rows sits closer).
// onClose (optional): the row has a close button (row.close); called once the row has gone.
export default function IdentityRow({row, loadError, busy = false, onPress, onClose, art, style, testID = 'home-identity-row'}) {
  const reduceMotion = useReduceMotion();
  const closable = !!(onClose && row?.close);
  const fade = useRef(new Animated.Value(1)).current;
  const fold = useRef(new Animated.Value(0)).current;
  const height = useRef(0);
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
      <View style={cardStyle}>
        <Pressable
          testID={testID}
          onPress={off ? undefined : onPress}
          accessibilityRole="button"
          accessibilityLabel={identityRowLabel(row)}
          accessibilityHint={off ? undefined : 'Opens details'}
          accessibilityState={{busy}}
          android_ripple={off ? undefined : RIPPLE}
          style={({pressed}) => [rippleClip, styles.row, closable && styles.rowClosable, !off && pressedStyle(pressed, {opacity: 0.7})]}>
          <View style={styles.tileSlot}>
            {art ?? <PassFan state={row.state} loadError={loadError} size="tile" testID={`${testID}-art`} />}
          </View>
          <View style={styles.text}>
            <View style={styles.titleRow}>
              {/* The title and the status line wrap (a 360 dp phone, larger text): never cut off. */}
              <Text style={[type.label, styles.title]}>{row.title}</Text>
              {busy ? (
                <View style={styles.spinner}>
                  <ActivityIndicator size="small" color={colors.textSecondary} testID={`${testID}-busy`} />
                </View>
              ) : closable ? null : (
                <View style={styles.chevron}>
                  <SvgXml xml={HOME_SVG.rowChevron} />
                </View>
              )}
            </View>
            <Text style={[type.bodySmall, styles.muted]}>{row.fqn && row.line === row.fqn ? breakableId(row.line) : row.line}</Text>
          </View>
        </Pressable>
        {closable && !busy ? (
          <Pressable
            onPress={closing ? undefined : close}
            accessibilityRole="button"
            accessibilityLabel={rowCloseLabel(row)}
            accessibilityHint={rowCloseHint(row)}
            testID={`${testID}-close`}
            android_ripple={RIPPLE_ICON}
            style={({pressed}) => [IS_ANDROID ? styles.closeAndroid : styles.closeIos, pressedStyle(pressed, {opacity: 0.7})]}>
            {IS_ANDROID ? (
              <Icon name="close" size={24} />
            ) : (
              <View style={styles.closeDisc}>
                <Icon name="close" size={14} />
              </View>
            )}
          </Pressable>
        ) : null}
      </View>
    </Animated.View>
  );
}

// The Activity row measures (ActivityList.js); the card has the row radius on all sides, so the
// ripple is cut to it.
const styles = StyleSheet.create({
  card: {marginTop: 33, marginHorizontal: 16, borderRadius: radius.lg, backgroundColor: colors.surfaceCard, overflow: 'hidden'},
  row: {flexDirection: 'row', gap: 16, paddingTop: 16, paddingHorizontal: 16},
  // Room for the close button at the right of the title (it sits over the row, a control of its own).
  rowClosable: {paddingRight: 52},
  // iOS (TipView): a 24 round button, centred on the title line, in a 44 pt touch area.
  closeIos: {position: 'absolute', top: 6, right: 6, width: 44, height: 44, alignItems: 'center', justifyContent: 'center'},
  closeDisc: {width: 24, height: 24, borderRadius: 12, backgroundColor: colors.fillIconButton, alignItems: 'center', justifyContent: 'center'},
  // Android: the Material 3 icon button, 48 dp, the 24 icon centred on the title line.
  closeAndroid: {position: 'absolute', top: 4, right: 4, width: 48, height: 48, alignItems: 'center', justifyContent: 'center'},
  tileSlot: {paddingBottom: 16},
  text: {flex: 1, paddingBottom: 16, gap: 4},
  titleRow: {flexDirection: 'row', justifyContent: 'space-between', gap: 8, minHeight: 24},
  title: {flex: 1, color: colors.text},
  chevron: {width: 16, height: 24, paddingTop: 2, alignItems: 'flex-end'},
  // The small system spinner (20) in the place of the chevron.
  spinner: {width: 20, height: 24, alignItems: 'flex-end', justifyContent: 'center'},
  muted: {color: colors.textSecondary, opacity: 0.8},
});
