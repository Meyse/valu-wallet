// Parts shared by the account switcher screens and sheets (Paper page "Accounts - switcher and Add
// account", draft 2026-12-08): the letter tile, the gradient outline of the open account, the
// account row of the sheet and of Manage, the close button of a sheet.
import React, {useRef, useState} from 'react';
import {Pressable, StyleSheet, Text, View} from 'react-native';
import {useSelector} from 'react-redux';
import Svg, {Defs, LinearGradient, Rect, Stop} from 'react-native-svg';
import Icon from '../components/Icon';
import {colors, fonts, type} from '../theme/tokens';

// The Figma stroke of the open account: blue on the left to green on the right (brand stops).
const OUTLINE_STOPS = ['#51A4FD', '#21CBFF', '#45FC7E'];

// A 1.5 px gradient outline over its parent. radius: the parent's corner radius.
export function GradientOutline({radius, width = 1.5}) {
  const [size, setSize] = useState(null);
  return (
    <View
      pointerEvents="none"
      style={StyleSheet.absoluteFill}
      onLayout={e => setSize(e.nativeEvent.layout)}>
      {size ? (
        <Svg width={size.width} height={size.height}>
          <Defs>
            <LinearGradient id="accountOutline" x1="0" y1="0" x2="1" y2="0">
              {OUTLINE_STOPS.map((c, i) => (
                <Stop key={c} offset={String(i / (OUTLINE_STOPS.length - 1))} stopColor={c} />
              ))}
            </LinearGradient>
          </Defs>
          <Rect
            x={width / 2}
            y={width / 2}
            width={Math.max(0, size.width - width)}
            height={Math.max(0, size.height - width)}
            rx={Math.max(0, radius - width / 2)}
            fill="none"
            stroke="url(#accountOutline)"
            strokeWidth={width}
          />
        </Svg>
      ) : null}
    </View>
  );
}

// The name of the open account. While a switch runs there is no open account for a moment: then
// the last name stays (avatar, pill and tab letter), never "?" or an empty pill (QA D6).
export function useShownAccountName() {
  const id = useSelector(state => state.authentication.activeAccount?.id);
  const last = useRef('');
  if (typeof id === 'string' && id.length > 0) last.current = id;
  return id ?? last.current;
}

// The letter of an account in a grey circle (row 32, avatar 124, tab 24).
export function AccountTile({initial, size = 32, active = false, style}) {
  const fontSize = size >= 100 ? 56 : size >= 32 ? 14 : 11;
  return (
    <View
      style={[
        styles.tile,
        {width: size, height: size, borderRadius: size / 2},
        active && styles.tileActive,
        style,
      ]}>
      <Text
        style={{fontFamily: fonts.semibold, fontSize, lineHeight: Math.round(fontSize * 1.2), color: colors.text}}
        allowFontScaling={false}>
        {initial}
      </Text>
    </View>
  );
}

// One account: tile, name, Valu ID or short address, "Not backed up" (sheet only), and at the
// right a check (open account), a shield (not backed up) or `trailing`. row.notes: more short
// lines under the second line (the cloud backup list).
export function AccountRow({row, onPress, onLongPress, leading, trailing, showBackup = true, disabled, testID, style}) {
  const notes = row.notes ?? [];
  const label = [
    row.name,
    row.line,
    ...notes,
    row.open ? 'open' : null,
    showBackup && row.notBackedUp ? 'Not backed up' : null,
  ]
    .filter(Boolean)
    .join(', ');
  const Body = (
    <>
      {leading ?? <AccountTile initial={row.initial} size={32} />}
      <View style={styles.texts}>
        <Text style={[type.label, styles.name]} numberOfLines={1}>
          {row.name}
        </Text>
        {row.line || (showBackup && row.notBackedUp) ? (
          <Text style={[type.caption, styles.line]} numberOfLines={1}>
            {row.line ? row.line : null}
            {row.line && showBackup && row.notBackedUp ? '  ' : null}
            {showBackup && row.notBackedUp ? <Text style={styles.warn}>Not backed up</Text> : null}
          </Text>
        ) : null}
        {notes.map(note => (
          <Text key={note} style={[type.caption, styles.line]} numberOfLines={2}>
            {note}
          </Text>
        ))}
      </View>
      {trailing ??
        (row.open ? (
          <Icon name="checkDisc" />
        ) : showBackup && row.notBackedUp ? (
          <Icon name="shieldSmall" size={22} />
        ) : null)}
      {row.open ? <GradientOutline radius={ROW_RADIUS} /> : null}
    </>
  );
  if (!onPress && !onLongPress) {
    return (
      <View style={[styles.row, style]} testID={testID} accessible accessibilityLabel={label}>
        {Body}
      </View>
    );
  }
  return (
    <Pressable
      onPress={onPress}
      onLongPress={onLongPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{selected: !!row.open, disabled: !!disabled}}
      testID={testID}
      style={({pressed}) => [styles.row, style, pressed && styles.pressed]}>
      {Body}
    </Pressable>
  );
}

export const ROW_RADIUS = 24;

// The round close button at the top right of a sheet (S1, S2, A1).
export function SheetClose({onPress, testID}) {
  return (
    <Pressable
      onPress={onPress}
      hitSlop={8}
      accessibilityRole="button"
      accessibilityLabel="Close"
      testID={testID}
      style={({pressed}) => [styles.close, pressed && styles.pressed]}>
      <Icon name="close" />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  tile: {backgroundColor: colors.surfaceRaised, alignItems: 'center', justifyContent: 'center'},
  tileActive: {borderWidth: 1, borderColor: colors.accent},
  row: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 7,
    paddingLeft: 8,
    paddingRight: 12,
    borderRadius: ROW_RADIUS,
    backgroundColor: colors.surfaceCard,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
  },
  texts: {flex: 1, gap: 2},
  name: {color: colors.text},
  line: {color: colors.textSecondary},
  warn: {color: colors.highlight},
  close: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: colors.fillIconButton,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pressed: {opacity: 0.8},
});
