// Buttons of the design language (DESIGN.md, Primary button, Text button, Sheet buttons).
import React from 'react';
import {ActivityIndicator, Pressable, StyleSheet, View} from 'react-native';
import {Text} from './Text';
import {colors, radius, type} from '../theme/tokens';
import {RIPPLE, RIPPLE_ON_LIGHT, pressedStyle, rippleClip} from './press';

// variant: 'primary' (white, screen level), 'accent' (blue, sheet confirm), 'secondary' (white in a sheet, no border),
// 'subtle' (dark fill, thin light outline, white label: the second button on Welcome, Paper V01-A),
// 'danger' (red #FF6B6B fill, dark label: "Remove account", Paper R1),
// 'outline' (no fill, light outline, white label: the second button next to the accent button in an
// Android sheet, DESIGN.md "Platform: Android")
export default function ValuButton({
  label,
  onPress,
  variant = 'primary',
  disabled = false,
  loading = false,
  style,
  testID,
  accessibilityHint,
  icon,
  hitSlop,
}) {
  const isAccent = variant === 'accent';
  const isSubtle = variant === 'subtle';
  const isDanger = variant === 'danger';
  const isOutline = variant === 'outline';
  const textColor = isAccent || isSubtle || isOutline ? colors.text : isDanger ? colors.surface : colors.textOnPrimary;
  const off = disabled || loading;

  return (
    <Pressable
      testID={testID}
      onPress={off ? undefined : onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{disabled: off, busy: loading}}
      accessibilityHint={accessibilityHint}
      hitSlop={hitSlop}
      android_ripple={off ? undefined : isAccent || isSubtle || isOutline ? RIPPLE : RIPPLE_ON_LIGHT}
      style={({pressed}) => [
        rippleClip,
        styles.base,
        isAccent ? styles.accent : isSubtle ? styles.subtle : isOutline ? styles.outline : isDanger ? styles.danger : styles.primary,
        variant === 'primary' && styles.primaryBorder,
        !off && pressedStyle(pressed, styles.pressed),
        disabled && styles.disabled,
        style,
      ]}>
      <View style={styles.inner}>
        {loading ? (
          <ActivityIndicator color={textColor} />
        ) : (
          <>
            {icon}
            <Text style={[type.label, styles.label, {color: textColor}]} numberOfLines={1}>
              {label}
            </Text>
          </>
        )}
      </View>
    </Pressable>
  );
}

export function TextLink({label, onPress, style, testID, align = 'center'}) {
  return (
    <Pressable
      testID={testID}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={4}
      android_ripple={RIPPLE}
      style={({pressed}) => [rippleClip, styles.link, {alignItems: align === 'center' ? 'center' : 'flex-start'}, pressedStyle(pressed, styles.pressed), style]}>
      <Text style={[type.body, styles.linkText]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: {
    // minHeight: the button grows with the system text size and its label wraps (rule 6).
    minHeight: 50,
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
  subtle: {backgroundColor: colors.fillSubtle, borderWidth: 1, borderColor: colors.border},
  // The outline is the edge of the control: white at 45 % reaches 3:1 on the sheet fill.
  outline: {borderWidth: 1, borderColor: colors.borderOutline},
  pressed: {opacity: 0.85},
  // The designs define no disabled style (DESIGN.md, Open points). The flow note keeps
  // Continue "off" on error screens; this build dims it to 40 %.
  disabled: {opacity: 0.4},
  label: {flexShrink: 1, textAlign: 'center'},
  link: {minHeight: 44, justifyContent: 'center', paddingHorizontal: 8},
  linkText: {color: colors.primary, textDecorationLine: 'underline'},
});
