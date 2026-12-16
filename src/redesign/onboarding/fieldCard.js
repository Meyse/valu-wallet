// The card of the card screens of "I'm new to Valu" (mockup v2: "What's your name?", "Create a
// Valu@ address"): a panel with the field's title and its field. DESIGN.md tokens (Glass panel:
// fill #292929B3, 1 px #FFFFFF1A border, radius 24, no shadow), not Paper's black edge and shadow.
import React from 'react';
import {StyleSheet, View} from 'react-native';
import {TEXT_FIELD_LABEL, Text} from '../components/Text';
import {colors, radius, type} from '../theme/tokens';

export const CARD_FILL = '#292929B3';

export function FieldCard({label, children, testID}) {
  return (
    <View style={styles.card} testID={testID}>
      <Text {...TEXT_FIELD_LABEL} style={[type.label, styles.label]}>
        {label}
      </Text>
      <View style={styles.group}>{children}</View>
    </View>
  );
}

// The field of these cards (DESIGN.md Text field: the field fill, a 3:1 edge, blue when focused).
export const fieldStyles = StyleSheet.create({
  field: {
    minHeight: 52,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingLeft: 20,
    paddingRight: 14,
    borderRadius: radius.field,
    backgroundColor: colors.fillField,
    borderWidth: 1,
    // A field needs an edge of 3:1 (accessibility rule 2).
    borderColor: colors.borderField,
  },
  focused: {borderColor: colors.accent},
  error: {borderColor: colors.error},
  input: {color: colors.text, paddingVertical: 12, paddingHorizontal: 0},
});

const styles = StyleSheet.create({
  card: {
    alignSelf: 'stretch',
    gap: 16,
    padding: 20,
    borderRadius: radius.lg,
    backgroundColor: CARD_FILL,
    borderWidth: 1,
    borderColor: colors.border,
  },
  label: {color: colors.text, paddingLeft: 4},
  group: {gap: 8},
});
