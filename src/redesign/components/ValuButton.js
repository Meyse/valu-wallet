// Buttons of the design language (DESIGN.md, Primary button, Text button, Sheet buttons).
import React from 'react';
import {ActivityIndicator, Platform, Pressable, View} from 'react-native';
import {Text} from './Text';
import {radius, type} from '../theme/tokens';
import {themedStyles, useColors} from '../theme/theme';
import {pressedStyle, rippleClip, useRipples} from './press';
import {useCountAsActionsLink} from './bottomActions';

// variant (colours of the dark set; in the light set 'primary' and 'accent' are both blue with a white
// label and 'subtle' is neutral grey, DESIGN.md "Light set"):
// 'primary' (white, screen level), 'accent' (blue, the confirm button of a sheet),
// 'secondary' (white, no border; no sheet uses it since 2026-12-15: a lone sheet button is 'accent'),
// 'subtle' (dark fill, thin light outline, white label: the second button of every pair, in a sheet
// and on Welcome; DESIGN.md "Sheet and alert"),
// 'danger' (red #FF6B6B fill, dark label: "Remove account", Paper R1)
// busyLabel: words next to the spinner while `loading` ("Sending…").
// Heights (minimum) of the filled button and of the text button's touch area. Sheet.js places its
// buttons by them.
export const BUTTON_HEIGHT = 50;
// The text button: 44 pt on iOS (HIG), 48 dp on Android (Material touch target).
export const TEXT_LINK_HEIGHT = Platform.OS === 'android' ? 48 : 44;

export default function ValuButton({
  label,
  onPress,
  variant = 'primary',
  disabled = false,
  loading = false,
  busyLabel,
  style,
  testID,
  accessibilityHint,
  accessibilityLabel,
  icon,
  hitSlop,
}) {
  const colors = useColors();
  const {RIPPLE, RIPPLE_ON_PRIMARY, RIPPLE_ON_ACCENT} = useRipples();
  const styles = useStyles();
  const isAccent = variant === 'accent';
  const isSubtle = variant === 'subtle';
  const isDanger = variant === 'danger';
  // Light set: a disabled filled button is grey with a grey label that can be read. A loading one
  // keeps its fill and its spinner.
  const greyed = disabled && !loading && !isSubtle && colors.fillDisabled != null;
  const fillText = isAccent ? colors.textOnAccent : isDanger ? colors.textOnDanger : colors.textOnPrimary;
  const textColor = greyed ? colors.textDisabled : isSubtle ? colors.text : fillText;
  const off = disabled || loading;

  return (
    <Pressable
      testID={testID}
      onPress={off ? undefined : onPress}
      accessibilityRole="button"
      accessibilityLabel={(loading ? busyLabel : null) ?? accessibilityLabel ?? label}
      accessibilityState={{disabled: off, busy: loading}}
      accessibilityHint={accessibilityHint}
      hitSlop={hitSlop}
      android_ripple={off ? undefined : isAccent ? RIPPLE_ON_ACCENT : isSubtle ? RIPPLE : RIPPLE_ON_PRIMARY}
      style={({pressed}) => [
        rippleClip,
        styles.base,
        isAccent ? styles.accent : isSubtle ? styles.subtle : isDanger ? styles.danger : styles.primary,
        variant === 'primary' && styles.primaryBorder,
        !off && pressedStyle(pressed, styles.pressed),
        disabled && styles.disabled,
        // The grey fill takes the place of the dim; a loading button that is also disabled is not dimmed.
        disabled && !isSubtle && colors.fillDisabled != null && styles.undimmed,
        greyed && styles.greyed,
        style,
      ]}>
      <View style={styles.inner}>
        {loading ? (
          <>
            <ActivityIndicator color={textColor} />
            {busyLabel ? <Text style={[type.button, styles.label, {color: textColor}]}>{busyLabel}</Text> : null}
          </>
        ) : (
          <>
            {icon}
            <Text style={[type.button, styles.label, {color: textColor}]} numberOfLines={1}>
              {label}
            </Text>
          </>
        )}
      </View>
    </Pressable>
  );
}

// A pair of buttons in a sheet (DESIGN.md, "Platform: Android", decision of 2026-12-15).
// Android: one row, as in the Android system panels. The first child (the confirm button) is at the
// right, the second action at the left, each as wide as its label. With a very large text size, or
// two long labels on a narrow phone, the row wraps to two lines.
// iOS: null. The pair stays a column, the confirm button above the second button.
const PAIR_ROW = Platform.OS === 'android';
export const pairRow = PAIR_ROW ? {flexDirection: 'row-reverse', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 8} : null;
// Side padding 24: the Material 3 button padding. With 28 the pair "Request amount" + "Copy address"
// did not fit in one row on a 412 dp phone (QA 2026-12-15).
export const pairButton = PAIR_ROW ? {minHeight: 48, minWidth: 104, paddingHorizontal: 24, maxWidth: '100%'} : null;

// Two lines of buttons are at least this high (2 x 48 + the 8 gap): the row wrapped.
const WRAPPED_HEIGHT = 104;
const pairStack = {flexDirection: 'column', alignItems: 'stretch', gap: 8};

// The container of a pair. iOS: a plain View with `style`. Android: the one row; when the two labels
// do not fit in it (narrow phone, large text) the pair stacks at full width with the confirm button
// on top, because a wrapped row leaves two right-aligned buttons of unequal width (QA 2026-12-15,
// 360 dp phone). A change of width tries the row again. A caller whose pair changes in place (the steps
// of the Receive sheet) gives each pair its own `key`: a stack does not go back to a row by itself. `fixed`: a layout of the caller that this
// component must not change (the tight row of a question).
export function PairRow({style, fixed, children}) {
  const [stacked, setStacked] = React.useState(false);
  const width = React.useRef(0);
  if (fixed || !PAIR_ROW) {
    return <View style={[style, fixed]}>{children}</View>;
  }
  const onLayout = e => {
    const {width: w, height: h} = e.nativeEvent.layout;
    if (w !== width.current) {
      width.current = w;
      if (stacked) {
        setStacked(false);
        return;
      }
    }
    if (!stacked && h >= WRAPPED_HEIGHT) {
      setStacked(true);
    }
  };
  return (
    <View style={[style, stacked ? pairStack : pairRow]} onLayout={onLayout}>
      {children}
    </View>
  );
}

// The text button (DESIGN.md, Text button; Max 2026-12-15: native, no underline, app-wide). iOS: a
// plain borderless button: the label alone, dimmed while pressed. Android: the Material 3 text
// button: the label in a pill that shows the ripple, no fill. The label is the size of the filled
// button's label (type.button, Max 2026-12-16). Both hug their label; touch area 44 pt / 48 dp.
// In the bottom action area of a step it counts as its text button (bottomActions.js).
export function TextLink({label, onPress, style, testID, align = 'center'}) {
  const {RIPPLE} = useRipples();
  const styles = useStyles();
  useCountAsActionsLink();
  return (
    <Pressable
      testID={testID}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={4}
      android_ripple={RIPPLE}
      style={({pressed}) => [rippleClip, styles.link, {alignSelf: align === 'center' ? 'center' : 'flex-start'}, pressedStyle(pressed, styles.linkPressed), style]}>
      <Text style={[type.button, styles.linkText]}>{label}</Text>
    </Pressable>
  );
}

const useStyles = themedStyles(colors => ({
  base: {
    // minHeight: the button grows with the system text size and its label wraps (rule 6).
    minHeight: BUTTON_HEIGHT,
    paddingVertical: 8,
    borderRadius: radius.lg,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 12,
  },
  inner: {flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8},
  primary: {backgroundColor: colors.primary},
  primaryBorder: {borderWidth: 1, borderColor: colors.borderOnLight},
  accent: {backgroundColor: colors.accentFill},
  danger: {backgroundColor: colors.error},
  subtle: {backgroundColor: colors.buttonSubtle, borderWidth: 1, borderColor: colors.buttonSubtleBorder},
  pressed: {opacity: 0.85},
  // The designs define no disabled style (DESIGN.md, Open points). The flow note keeps
  // Continue "off" on error screens; this build dims it to 40 % (dark set, and the second button of
  // the light set). A filled button of the light set is grey in place of that.
  disabled: {opacity: 0.4},
  undimmed: {opacity: 1},
  greyed: {backgroundColor: colors.fillDisabled},
  label: {flexShrink: 1, textAlign: 'center'},
  link: {minHeight: TEXT_LINK_HEIGHT, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 12, borderRadius: radius.full, maxWidth: '100%'},
  // iOS: a plain system button dims its label while pressed.
  linkPressed: {opacity: 0.3},
  linkText: {color: colors.primary, textAlign: 'center'},
}));
