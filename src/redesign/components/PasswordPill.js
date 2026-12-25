// One password field: the pill of Paper p-5-0 "Lock the chip backup" (56 high, #00000052, radius 24,
// blue outline when focused, red on an error), with a show/hide eye.
import React, {forwardRef, useState} from 'react';
import {Platform, Pressable, View} from 'react-native';
import {FIELD_LABEL, Text, TextInput} from './Text';
import Icon from './Icon';
import {useRevealOnFocus} from './Layout';
import {type} from '../theme/tokens';
import {themedStyles, useColors} from '../theme/theme';
import {useRipples} from './press';

const PASSWORD_PROPS = Platform.select({
  ios: {textContentType: 'oneTimeCode', spellCheck: false, autoCorrect: false},
  default: {autoComplete: 'off', importantForAutofill: 'no', textContentType: 'none', autoCorrect: false},
});

const PasswordPill = forwardRef(function PasswordPill(
  {value, onChangeText, label, error, editable = true, onSubmitEditing, returnKeyType = 'done', placeholder, testID},
  ref,
) {
  const colors = useColors();
  const {RIPPLE_ICON} = useRipples();
  const styles = useStyles();
  const [focused, setFocused] = useState(false);
  const [visible, setVisible] = useState(false);
  const reveal = useRevealOnFocus();
  const border = error ? colors.error : focused ? colors.accent : colors.borderField;
  return (
    <View style={styles.group}>
      <Text {...FIELD_LABEL} style={[type.bodyStrong, styles.label]}>{label}</Text>
      <View style={[styles.field, {borderColor: border}]}>
        <TextInput
          ref={ref}
          value={value}
          onChangeText={onChangeText}
          editable={editable}
          secureTextEntry={!visible}
          placeholder={placeholder}
          placeholderTextColor={colors.textPlaceholder}
          onFocus={() => {
            setFocused(true);
            reveal();
          }}
          onBlur={() => setFocused(false)}
          onSubmitEditing={onSubmitEditing}
          submitBehavior={returnKeyType === 'next' ? 'submit' : 'blurAndSubmit'}
          returnKeyType={returnKeyType}
          autoCapitalize="none"
          selectionColor={colors.accent}
          cursorColor={colors.accent}
          accessibilityLabel={label}
          style={[type.label, styles.input, !visible && value.length > 0 && styles.bullets]}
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
});

export default PasswordPill;

const useStyles = themedStyles(colors => ({
  group: {gap: 8},
  label: {color: colors.textSecondary},
  field: {
    minHeight: 56,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingLeft: 20,
    paddingRight: 16,
    borderRadius: 24,
    borderWidth: 1,
    backgroundColor: colors.fillSubtle,
  },
  input: {flex: 1, color: colors.text, padding: 0, lineHeight: 22, height: 22},
  bullets: {letterSpacing: 2.4},
}));
