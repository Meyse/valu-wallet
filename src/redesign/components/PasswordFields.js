// The password field and the four-level strength meter (Paper "Strength meter", p-6-0). Shared by
// onboarding Create password (Create 03) and the cloud backup password (Backup iCloud 05).
import React, {useState} from 'react';
import {Platform, Pressable, View, useWindowDimensions} from 'react-native';
import {FIELD_LABEL, Text, TextInput} from './Text';
import {useRevealOnFocus} from './Layout';
import Icon from './Icon';
import {type} from '../theme/tokens';
import {themedStyles, useColors} from '../theme/theme';
import {useRipples} from './press';

const PASSWORD_PROPS = Platform.select({
  ios: {textContentType: 'oneTimeCode', spellCheck: false, autoCorrect: false},
  default: {autoComplete: 'off', importantForAutofill: 'no', textContentType: 'none', autoCorrect: false},
});

// Weak 1 of 4 red, Fair 2 of 4 yellow, Good 3 of 4 green, Strong 4 of 4 green.
// Paper draws only Weak and Good; Fair and Strong follow the flow note colours.
// color: a token name.
const METER = {
  2: {filled: 1, color: 'error'},
  3: {filled: 2, color: 'highlight'},
  4: {filled: 3, color: 'success'},
  5: {filled: 4, color: 'success'},
};

export function Meter({strength}) {
  const colors = useColors();
  const styles = useStyles();
  const m = METER[strength.level];
  if (!m) return null;
  return (
    <View style={styles.meter} accessible accessibilityLabel={`Password strength: ${strength.label}`}>
      <View style={styles.segments}>
        {[0, 1, 2, 3].map(i => (
          <View key={i} style={[styles.segment, i < m.filled && {backgroundColor: colors[m.color]}]} />
        ))}
      </View>
      <Text style={[type.bodyStrong, styles.meterLabel, {color: colors[m.color]}]} numberOfLines={1}>
        {strength.label}
      </Text>
    </View>
  );
}

// The meter row under the Password field: 8 above, one 18 line. The hint below it is the one-line
// error that every reveal leaves room for.
export const METER_ROOM = 26;

export function PasswordField({label, value, onChangeText, error, inputRef, onSubmit, onFocus, placeholder, returnKeyType, revealExtra, testID}) {
  const colors = useColors();
  const {RIPPLE_ICON} = useRipples();
  const styles = useStyles();
  const [focused, setFocused] = useState(false);
  const [visible, setVisible] = useState(false);
  const reveal = useRevealOnFocus(revealExtra);
  // iOS, larger text: the spaced bullets of 16 characters are wider than the field and the last one
  // wrapped to a second line (iOS QA, SE at the largest text). Plain spacing keeps them on one line.
  const {fontScale} = useWindowDimensions();
  const tight = Platform.OS === 'ios' && fontScale > 1.1;
  const border = error ? colors.error : focused ? colors.accent : colors.borderFieldStrong;
  return (
    <View style={styles.group}>
      <Text {...FIELD_LABEL} style={[type.bodyStrong, styles.label]}>{label}</Text>
      <View style={[styles.field, {borderColor: border}]}>
        <TextInput
          ref={inputRef}
          value={value}
          onChangeText={onChangeText}
          secureTextEntry={!visible}
          placeholder={placeholder}
          placeholderTextColor={colors.textPlaceholder}
          onFocus={() => {
            setFocused(true);
            reveal();
            onFocus?.();
          }}
          onBlur={() => setFocused(false)}
          onSubmitEditing={onSubmit}
          submitBehavior={returnKeyType === 'next' ? 'submit' : 'blurAndSubmit'}
          returnKeyType={returnKeyType}
          autoCapitalize="none"
          selectionColor={colors.accent}
          cursorColor={colors.accent}
          accessibilityLabel={label}
          style={[type.bodyLarge, styles.input, !visible && value.length > 0 && (tight ? styles.bulletsTight : styles.bullets)]}
          testID={testID}
          {...PASSWORD_PROPS}
        />
        <Pressable
          onPress={() => setVisible(v => !v)}
          hitSlop={14}
          android_ripple={RIPPLE_ICON}
          accessibilityRole="button"
          accessibilityLabel={visible ? `Hide ${label.toLowerCase()}` : `Show ${label.toLowerCase()}`}>
          <Icon name="eye" />
        </Pressable>
      </View>
    </View>
  );
}

const useStyles = themedStyles(colors => ({
  group: {gap: 8},
  label: {color: colors.textSecondary},
  field: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 52,
    paddingLeft: 20,
    paddingRight: 16,
    borderRadius: 30,
    borderWidth: 1,
    backgroundColor: colors.fillFieldSoft,
  },
  // The input fills the field (52 high, grows with the system text size), so a tap anywhere on the
  // pill focuses it and large text is not cut (accessibility rules 4 and 6).
  input: {flex: 1, alignSelf: 'stretch', minHeight: 50, color: colors.text, padding: 0, lineHeight: 18},
  bullets: {letterSpacing: 1.9},
  bulletsTight: {letterSpacing: 0},
  meter: {flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 4, paddingTop: 8},
  segments: {flex: 1, flexDirection: 'row', gap: 4},
  segment: {flex: 1, height: 4, borderRadius: 2, backgroundColor: colors.progressTrack},
  // At a fixed width of 56, Android cut the "g" of "Strong" (round 4 QA). One line, at least 56.
  meterLabel: {minWidth: 56, textAlign: 'right'},
}));
