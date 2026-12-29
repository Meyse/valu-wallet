// A text field of a request page: a visible label, the field, and the error under it (the look of the
// Request amount field, money/ReceiveSheet.js).
import React, {useState} from 'react';
import {View} from 'react-native';
import {FieldGroup} from '../credentials/sheetKeyboard';
import {TEXT_FIELD_LABEL, Text, TextInput} from '../components/Text';
import {ErrorText} from '../components/Layout';
import {type} from '../theme/tokens';
import {themedStyles, useColors} from '../theme/theme';

// unit: a word at the right end (the currency). error: shown after the user left the field, or at once
// with errorNow (more typing cannot correct it).
export function Field({label, value, onChangeText, unit, error, errorNow = false, testID, ...input}) {
  const colors = useColors();
  const styles = useStyles();
  const [focused, setFocused] = useState(false);
  const shown = error && value !== '' && (errorNow || !focused) ? error : null;
  return (
    <FieldGroup style={styles.group}>
      <Text {...TEXT_FIELD_LABEL} style={[type.bodyStrong, styles.label]}>
        {label}
      </Text>
      <View style={[styles.field, {borderColor: shown ? colors.error : focused ? colors.accent : colors.borderFieldStrong}]}>
        <TextInput
          value={value}
          onChangeText={onChangeText}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          placeholderTextColor={colors.textPlaceholder}
          selectionColor={colors.accent}
          cursorColor={colors.accent}
          returnKeyType="done"
          submitBehavior="blurAndSubmit"
          accessibilityLabel={unit ? `${label} in ${unit}` : label}
          style={[type.bodyLarge, styles.input]}
          testID={testID}
          {...input}
        />
        {unit ? <Text style={[type.bodyStrong, styles.label]}>{unit}</Text> : null}
      </View>
      <ErrorText>{shown}</ErrorText>
    </FieldGroup>
  );
}

const useStyles = themedStyles(colors => ({
  group: {gap: 8},
  label: {color: colors.textSecondary},
  field: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 53,
    paddingHorizontal: 20,
    borderRadius: 30,
    borderWidth: 1,
    backgroundColor: colors.fillFieldSoft,
  },
  input: {flex: 1, alignSelf: 'stretch', minHeight: 51, color: colors.text, padding: 0, lineHeight: 19},
}));
