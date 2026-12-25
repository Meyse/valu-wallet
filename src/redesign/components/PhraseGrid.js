// Recovery phrase grid (R03, R11): 2 columns, gap 8, slot H52, radius 24, fill #00000052.
import React, {forwardRef} from 'react';
import {Platform, Pressable, ScrollView, StyleSheet, View, useWindowDimensions} from 'react-native';
import {Text, TextInput, useStacked} from './Text';
import {radius, type} from '../theme/tokens';
import {themedStyles, useColors} from '../theme/theme';
import {suggestionCount} from '../logic/importValidation';
import {pressedStyle, rippleClip, useRipples} from './press';

const IS_ANDROID = Platform.OS === 'android';

const NO_AUTOFILL = Platform.select({
  ios: {textContentType: 'none', spellCheck: false, autoCorrect: false},
  default: {
    autoComplete: 'off',
    importantForAutofill: 'no',
    autoCorrect: false,
    // Keeps the Android keyboard from learning or suggesting the words.
    keyboardType: 'visible-password',
  },
});

const Number = ({n}) => {
  const styles = useStyles();
  return <Text style={[type.body, styles.number]}>{n}</Text>;
};

export const WordSlot = forwardRef(function WordSlot(
  {index, value, focused, error, onChangeText, onFocus, onBlur, onSubmit, editable = true, last},
  ref,
) {
  const colors = useColors();
  const styles = useStyles();
  return (
    <Pressable
      onPress={() => ref?.current?.focus()}
      style={[styles.slot, styles.field, focused && styles.focused, error && styles.error]}
      accessible={false}
      focusable={false}>
      <Number n={index + 1} />
      <TextInput
        ref={ref}
        value={value}
        editable={editable}
        onChangeText={onChangeText}
        onFocus={onFocus}
        onBlur={onBlur}
        onSubmitEditing={onSubmit}
        submitBehavior="submit"
        returnKeyType={last ? 'done' : 'next'}
        autoCapitalize="none"
        selectionColor={colors.accent}
        cursorColor={colors.accent}
        accessibilityLabel={`Word ${index + 1}`}
        style={[type.label, styles.input]}
        testID={`phrase-word-${index + 1}`}
        {...NO_AUTOFILL}
      />
    </Pressable>
  );
});

export function WordCell({index, word}) {
  const styles = useStyles();
  return (
    <View style={styles.slot} accessible accessibilityLabel={`Word ${index + 1}, ${word}`}>
      <Number n={index + 1} />
      <Text style={[type.label, styles.word]} testID={`phrase-shown-${index + 1}`}>
        {word}
      </Text>
    </View>
  );
}

// Lays out children two per row. Large system text (components/Text.js, STACK_SCALE): one per row, so
// a typed word shows whole next to its number (accessibility rule 6).
export function Grid({children}) {
  const styles = useStyles();
  const per = useStacked() ? 1 : 2;
  const items = React.Children.toArray(children);
  const rows = [];
  for (let i = 0; i < items.length; i += per) rows.push(items.slice(i, i + per));
  return (
    <View style={styles.grid}>
      {rows.map((row, i) => (
        <View key={i} style={styles.row}>
          {row}
        </View>
      ))}
    </View>
  );
}

// The word suggestion bar on the keyboard's top edge (DenseScreen keyboardBar; Max, 2026-12-17): the
// count of list words so far ("4 of 24"), then up to 3 list words for the focused slot. A tap fills
// the slot. Only list words show; the system keyboard still learns nothing (NO_AUTOFILL).
// iOS: the input accessory bar (the place of the QuickType bar, which is off on these fields): words
// side by side, a thin line between them, the label dims while pressed.
// Android: Material 3 suggestion chips in a row (outline, radius 8, height 32 in a 48 dp touch area,
// the ripple inside).
//
// Large system text (useStacked, 130 % and up): the bar stays one row. A word never breaks: fewer
// words show (suggestionCount: 2, then 1) and the row scrolls sideways when they still do not fit.
export function WordSuggestionBar({done, total, words, slot, onPick}) {
  const {RIPPLE} = useRipples();
  const styles = useStyles();
  const stacked = useStacked();
  const {fontScale} = useWindowDimensions();
  const shown = words.slice(0, suggestionCount(fontScale));
  const items = shown.map((w, i) => (
    <Pressable
      key={w}
      onPress={() => onPick(w)}
      accessibilityRole="button"
      accessibilityLabel={`Use ${w} for word ${slot + 1}`}
      hitSlop={IS_ANDROID ? 8 : 0}
      android_ripple={RIPPLE}
      testID={`word-suggestion-${i}`}
      style={({pressed}) => [
        rippleClip,
        IS_ANDROID ? styles.chip : [styles.suggestion, i > 0 && styles.suggestionLine],
        stacked && styles.suggestionStacked,
        pressedStyle(pressed, styles.suggestionPressed),
      ]}>
      <Text style={[IS_ANDROID ? type.bodyStrong : type.bodyLarge, styles.suggestionText]}>{w}</Text>
    </Pressable>
  ));
  return (
    <View style={[styles.bar, IS_ANDROID ? styles.barAndroid : styles.barIos]} testID="word-suggestions">
      <Text
        style={[type.body, styles.barCount, stacked && styles.barCountStacked]}
        accessibilityLabel={`${done} of ${total} words entered`}
        testID="word-count">
        {`${done} of ${total}`}
      </Text>
      {stacked ? (
        <ScrollView
          horizontal
          // A tap on a word must not close the keyboard.
          keyboardShouldPersistTaps="always"
          showsHorizontalScrollIndicator={false}
          style={styles.barScroll}
          contentContainerStyle={[styles.barScrollContent, IS_ANDROID && styles.chipsRow]}>
          {items}
        </ScrollView>
      ) : (
        <View style={[styles.barWords, IS_ANDROID && styles.chips]}>{items}</View>
      )}
    </View>
  );
}

const useStyles = themedStyles(colors => ({
  grid: {gap: 8},
  row: {flexDirection: 'row', gap: 8},
  slot: {
    flex: 1,
    minHeight: 52,
    borderRadius: radius.lg,
    backgroundColor: colors.fillSubtle,
    paddingHorizontal: 20,
    gap: 8,
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: 'transparent',
  },
  // A word field needs an edge of 3:1 (rule 2); a shown word does not.
  field: {borderColor: colors.borderField},
  focused: {borderColor: colors.accent},
  error: {borderColor: colors.error, backgroundColor: colors.fillError},
  number: {minWidth: 20, color: colors.textSecondary, opacity: colors.opacityQuiet, fontVariant: ['tabular-nums']},
  input: {flex: 1, color: colors.text, padding: 0, margin: 0, minHeight: 50},
  word: {flex: 1, color: colors.text},
  bar: {flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, gap: 12},
  barIos: {minHeight: 44, backgroundColor: colors.surfaceRaised},
  barAndroid: {minHeight: 48, backgroundColor: colors.surfaceCard, paddingHorizontal: 12},
  barCount: {color: colors.textSecondary, fontVariant: ['tabular-nums']},
  // The count keeps its one line; the words next to it scroll when they do not fit.
  barCountStacked: {flexShrink: 0},
  barScroll: {flex: 1},
  barScrollContent: {alignItems: 'center', flexGrow: 1},
  chipsRow: {gap: 8, paddingVertical: 8},
  suggestionStacked: {flex: 0, flexShrink: 0, paddingHorizontal: 16},
  barWords: {flex: 1, flexDirection: 'row', alignItems: 'center', minWidth: 160},
  chips: {gap: 8, flexWrap: 'wrap', paddingVertical: 8},
  suggestion: {flex: 1, minHeight: 44, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4},
  suggestionLine: {borderLeftWidth: StyleSheet.hairlineWidth, borderLeftColor: colors.border},
  suggestionPressed: {opacity: 0.3},
  chip: {
    minHeight: 32,
    paddingHorizontal: 16,
    justifyContent: 'center',
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.borderField,
  },
  suggestionText: {color: colors.text, textAlign: 'center'},
}));
