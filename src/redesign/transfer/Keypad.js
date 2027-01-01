// The number keys of the app for an amount, and the big field that they fill. The field takes a paste and
// a hardware keyboard; the system keyboard stays closed.
import React, {forwardRef, useEffect, useImperativeHandle, useRef, useState} from 'react';
import {Platform, Pressable, View, useWindowDimensions} from 'react-native';
import {DISPLAY_TEXT_SCALE, Text, TextInput} from '../components/Text';
import {pressedStyle, rippleClip, useRipples} from '../components/press';
import {fonts} from '../theme/tokens';
import {themedStyles, useColors, useScheme} from '../theme/theme';
import {editAmount, MAX_ENTRY_LENGTH, pastedAmount} from './engine';
import LineIcon from './icons';

const ROWS = [['1', '2', '3'], ['4', '5', '6'], ['7', '8', '9'], ['decimal', '0', 'delete']];
const NAMES = {decimal: 'Decimal point', delete: 'Delete'};
const REPEAT_AFTER_MS = 400;
const REPEAT_MS = 90;

// onPage: the keys are on the page or the sheet itself, not on a grey tray or card.
// compact: lower keys, closer together (TransferPage.js useCompact).
export default function Keypad({onKey, onPage = false, compact = false}) {
  const styles = useStyles();
  const repeat = useRef(null);
  const latest = useRef(onKey);
  latest.current = onKey;
  const stop = () => {
    clearInterval(repeat.current);
    repeat.current = null;
  };
  useEffect(() => stop, []);
  return (
    <View style={[styles.pad, compact && styles.close]}>
      {ROWS.map(row => (
        <View key={row[0]} style={[styles.row, compact && styles.close]}>
          {row.map(key => (
            <Key
              key={key}
              name={key}
              onPage={onPage}
              compact={compact}
              onPress={() => latest.current(key)}
              // A long press on Delete goes on deleting.
              onLongPress={
                key === 'delete'
                  ? () => {
                      stop();
                      repeat.current = setInterval(() => latest.current(key), REPEAT_MS);
                    }
                  : undefined
              }
              onPressOut={stop}
            />
          ))}
        </View>
      ))}
    </View>
  );
}

function Key({name, onPage, compact, onPress, onLongPress, onPressOut}) {
  const {RIPPLE} = useRipples();
  const styles = useStyles();
  const light = useScheme() === 'light';
  const {height} = useWindowDimensions();
  const plain = name === 'delete';
  const low = compact || (Platform.OS === 'ios' && height < 700);
  return (
    <Pressable
      onPress={onPress}
      onLongPress={onLongPress}
      onPressOut={onPressOut}
      delayLongPress={REPEAT_AFTER_MS}
      accessibilityRole="button"
      accessibilityLabel={NAMES[name] ?? name}
      hitSlop={compact ? 2 : 3}
      testID={`key-${name}`}
      android_ripple={RIPPLE}
      style={({pressed}) => [rippleClip, styles.key, low && styles.keyLow, !plain && (!light ? styles.keyDark : onPage ? styles.keyOnPage : styles.keyLight), pressedStyle(pressed, styles.pressed)]}>
      {plain ? <LineIcon name="del" size={26} /> : <Text style={[styles.keyText, compact && styles.keyTextLow]}>{name === 'decimal' ? '.' : name}</Text>}
    </Pressable>
  );
}

// value, onChange(text): the entry. size: the largest font size. room: the width for the text.
// Ref: press(key) of the keypad, selectAll() after a switch of the unit.
export const AmountField = forwardRef(function AmountField({value, onChange, maxDecimals, size, room, label, prefix = '', testID}, ref) {
  const colors = useColors();
  const styles = useStyles();
  const {fontScale} = useWindowDimensions();
  const [selection, setSelection] = useState(undefined);
  const now = useRef({value, selection: null});
  now.current.value = value;
  useImperativeHandle(
    ref,
    () => ({
      press: key => {
        const {value: text, selection: at} = now.current;
        const next = editAmount(text, key, {selection: at, maxDecimals, maxLength: MAX_ENTRY_LENGTH});
        // A key that the entry cannot take is no edit: the exact amount behind the text stays.
        if (next.value === text && next.selection.start === (at?.start ?? text.length) && next.selection.end === (at?.end ?? text.length)) return;
        now.current.selection = next.selection;
        setSelection(next.selection);
        onChange(next.value);
      },
      // The next key replaces the whole entry.
      selectAll: text => {
        now.current.selection = {start: 0, end: text.length};
        setSelection(now.current.selection);
      },
      toEnd: () => {
        now.current.selection = null;
        setSelection(undefined);
      },
    }),
    [maxDecimals, onChange],
  );
  // One line that always fits: the size follows the length.
  const scale = Math.min(fontScale, DISPLAY_TEXT_SCALE);
  const length = Math.max(1, (value || '0').length + prefix.length);
  const fitted = Math.max(16, Math.min(size, Math.floor(room / (length * 0.62) / scale)));
  const font = {fontSize: fitted, lineHeight: Math.round(fitted * 1.15)};
  return (
    <View style={styles.fieldRow}>
      {prefix ? <Text style={[styles.amount, font, value ? null : styles.zero]}>{prefix}</Text> : null}
      <TextInput
        value={value}
        selection={selection}
        onSelectionChange={e => {
          now.current.selection = e.nativeEvent.selection;
          setSelection(undefined);
        }}
        // A paste, or a hardware keyboard.
        onChangeText={text => {
          const entry = text === '' ? '' : pastedAmount(text);
          if (entry == null) return;
          now.current.selection = null;
          setSelection(undefined);
          onChange(entry);
        }}
        showSoftInputOnFocus={false}
        autoFocus
        keyboardType="decimal-pad"
        maxLength={MAX_ENTRY_LENGTH}
        placeholder="0"
        placeholderTextColor={colors.textPlaceholder}
        selectionColor={colors.accent}
        cursorColor={colors.accent}
        accessibilityLabel={label}
        // a11y-reason: an amount is one number on one line; its size follows its length (above).
        maxFontSizeMultiplier={DISPLAY_TEXT_SCALE}
        style={[styles.amount, styles.input, font, {height: Math.round(fitted * 1.3 * scale)}]}
        testID={testID}
      />
    </View>
  );
});

const useStyles = themedStyles(colors => ({
  pad: {alignSelf: 'stretch', gap: 6},
  row: {flexDirection: 'row', gap: 6},
  close: {gap: 4},
  key: {flex: 1, minHeight: 48, borderRadius: 10, alignItems: 'center', justifyContent: 'center'},
  keyDark: {backgroundColor: colors.surfaceRaised},
  keyLight: {backgroundColor: colors.surface},
  keyOnPage: {backgroundColor: colors.surfaceCard},
  // iPhone SE: 40 high and 6 apart, so with the hitSlop each key still takes 46.
  keyLow: {minHeight: 40},
  keyText: {fontFamily: fonts.regular, fontSize: 22, lineHeight: 28, color: colors.text},
  // Large text: the line stays inside a low key.
  keyTextLow: {lineHeight: 26},
  pressed: {opacity: 0.6},
  fieldRow: {flexDirection: 'row', alignItems: 'center', flexShrink: 1, flexGrow: 1},
  amount: {fontFamily: fonts.semibold, color: colors.text, includeFontPadding: false},
  zero: {color: colors.textPlaceholder},
  input: {flex: 1, padding: 0, minWidth: 40},
}));
