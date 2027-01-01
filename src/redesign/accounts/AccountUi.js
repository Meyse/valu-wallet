// Parts shared by the account switcher screens and sheets (Paper page "Accounts - switcher and Add
// account", draft 2026-12-08): the letter tile, the gradient outline of the Profile tab pill, the
// account row of the sheet and of Manage, the close button of a sheet.
import React, {useRef, useState} from 'react';
import {Image, Platform, Pressable, StyleSheet, View} from 'react-native';
import {Text, useStacked} from '../components/Text';
import {useSelector} from 'react-redux';
import Svg, {Defs, LinearGradient, Rect, Stop, Text as SvgText} from 'react-native-svg';
import Icon from '../components/Icon';
import {outlineGradient, fonts, type} from '../theme/tokens';
import {themedStyles, useColors} from '../theme/theme';
import {pressedStyle, rippleClip, useRipples} from '../components/press';
import {useProfileLook} from '../state/profileLook';
import {accountInitial, profileShown} from './accountList';

const IS_ANDROID = Platform.OS === 'android';

// The Figma stroke of the open account: blue on the left to green on the right (brand stops).

// A 1.5 px gradient outline over its parent. radius: the parent's corner radius.
export function GradientOutline({radius, width = 1.5}) {
  const colors = useColors();
  const outline = outlineGradient(colors);
  const [size, setSize] = useState(null);
  return (
    <View
      pointerEvents="none"
      style={StyleSheet.absoluteFill}
      onLayout={e => setSize(e.nativeEvent.layout)}>
      {size ? (
        // Android: as large as the box. The library cuts a size in numbers to whole dp, and the ring lost its right and bottom edge.
        <Svg width={IS_ANDROID ? '100%' : size.width} height={IS_ANDROID ? '100%' : size.height}>
          <Defs>
            <LinearGradient id="accountOutline" x1="0" y1="0" x2="1" y2="0">
              {outline.map((c, i) => (
                <Stop key={c} offset={String(i / (outline.length - 1))} stopColor={c} />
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

// The photo of a profile. uri: the photo the user chose (Customize your profile, Edit profile;
// state/profileLook.js). Without one, the placeholder (Max, 2026-12-17, option B): the first letter
// of the shown name, white, on a soft grey (a vertical #5E5E61 to #363638 gradient, as a contact
// without a photo). The letter follows a rename. Hidden from screen readers: the name next to it
// carries the information. name: the shown name of the profile.
const LETTER_TOP = '#5E5E61';
const LETTER_BOTTOM = '#363638';

export function ProfilePhoto({size = 40, style, uri = null, name = ''}) {
  const styles = useStyles();
  if (uri) {
    return (
      <Image
        source={{uri}}
        style={[{width: size, height: size, borderRadius: size / 2}, style]}
        resizeMode="cover"
        accessibilityIgnoresInvertColors
        accessible={false}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        testID="profile-photo"
      />
    );
  }
  const initial = accountInitial(name);
  return (
    <View
      style={[styles.letter, {width: size, height: size, borderRadius: size / 2}, style]}
      accessible={false}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      testID="profile-photo-placeholder">
      {/* A drawn picture (SVG text): it keeps its size in the fixed circle at every system text size;
          the profile name next to it follows the system text size. */}
      <Svg width={size} height={size} viewBox="0 0 100 100">
        <Defs>
          <LinearGradient id="profileLetter" x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor={LETTER_TOP} />
            <Stop offset="1" stopColor={LETTER_BOTTOM} />
          </LinearGradient>
        </Defs>
        <Rect width="100" height="100" fill="url(#profileLetter)" />
        {initial !== '?' ? (
          <SvgText x="50" y="66" textAnchor="middle" fontSize="46" fontFamily={fonts.semibold} fontWeight="600" fill="#FFFFFF" testID="profile-photo-letter">
            {initial}
          </SvgText>
        ) : null}
      </Svg>
    </View>
  );
}

// The profile icon: an emoji on a coloured circle (Figma "Social"). icon: {emoji, color}.
export function ProfileIcon({icon, size = 32}) {
  if (!icon) return null;
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{width: size, height: size, borderRadius: size / 2, backgroundColor: icon.color, alignItems: 'center', justifyContent: 'center'}}>
      {/* a11y-reason: the icon is a picture in a fixed circle; the profile name carries the information. */}
      <Text style={{fontSize: Math.round(size * 0.6), lineHeight: Math.round(size * 0.8), textAlign: 'center'}} maxFontSizeMultiplier={1} accessible={false} accessibilityElementsHidden importantForAccessibility="no">
        {icon.emoji}
      </Text>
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

// The shown name, icon and photo of the open account (accounts/accountList.js profileShown): the
// look the user chose, else the stored name and the placeholders.
// While a switch runs (no open account for a moment) the last one stays, as useShownAccountName.
export function useShownProfile() {
  const id = useShownAccountName();
  const hash = useSelector(state => state.authentication.activeAccount?.accountHash);
  const last = useRef(null);
  if (typeof hash === 'string' && hash.length > 0) last.current = hash;
  const accountHash = hash ?? last.current;
  const look = useProfileLook(accountHash);
  return profileShown({id, accountHash}, look);
}

// The letter of an account in a grey circle (row 32, avatar 124, tab 24).
export function AccountTile({initial, size = 32, active = false, style}) {
  const colors = useColors();
  const styles = useStyles();
  const fontSize = size >= 100 ? 56 : size >= 32 ? 14 : 11;
  return (
    <View
      // The letter is a picture: screen readers hear the account name next to it, not "A".
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[
        styles.tile,
        {width: size, height: size, borderRadius: size / 2},
        active && styles.tileActive,
        style,
      ]}>
      {/* a11y-reason: the letter is a picture of the account in a fixed circle; the account name
          next to it (or the tab label) carries the information and follows the system text size. */}
      <Text
        style={{fontFamily: fonts.semibold, fontSize, lineHeight: Math.round(fontSize * 1.2), color: colors.text}}
        maxFontSizeMultiplier={1}>
        {initial}
      </Text>
    </View>
  );
}

// One account: tile, name, Valu ID or short address, "Not backed up" (sheet only), and at the
// right a check (open account), a shield (not backed up) or `trailing`. row.notes: more short
// lines under the second line (the cloud backup list). trailingControls: `trailing` holds its own
// buttons (Manage profiles), so the texts, not the whole row, are one screen reader element (an
// element inside an accessible view cannot be reached).
// Large system text (components/Text.js, STACK_SCALE): own buttons in `trailing` go to a line of their
// own under the name, so the name column keeps its width (accessibility rule 6).
// rowPress (with trailingControls): the whole row presses, and the trailing controls keep their own
// touch targets. The press layer lies behind the content, so a control (the drag handle) is never
// inside the row's button and a drag does not press the row. Without onPress (the open profile) the
// layer is a selected, not a button, and gives no feedback.
export function AccountRow({row, onPress, onLongPress, leading, trailing, trailingControls = false, rowPress = false, showBackup = true, disabled, testID, style}) {
  const {RIPPLE} = useRipples();
  const styles = useStyles();
  const [held, setHeld] = useState(false);
  const notes = row.notes ?? [];
  const below = useStacked() && trailingControls && trailing;
  const label = [
    row.name,
    row.line,
    ...notes,
    row.open ? 'open' : null,
    showBackup && row.notBackedUp ? 'Not backed up' : null,
  ]
    .filter(Boolean)
    .join(', ');
  const layered = rowPress && trailingControls;
  const None = layered ? View : React.Fragment;
  const noneProps = layered ? {pointerEvents: 'none'} : null;
  const Body = (
    <>
      <None {...noneProps}>{leading ?? <AccountTile initial={row.initial} size={32} />}</None>
      <View
        style={styles.texts}
        pointerEvents={layered ? 'none' : undefined}
        accessible={trailingControls && !layered}
        accessibilityLabel={trailingControls && !layered ? label : undefined}>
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
      {below ? (
        <View style={styles.trailingBelow}>{trailing}</View>
      ) : trailing ??
        (row.open ? (
          <Icon name="checkDisc" />
        ) : showBackup && row.notBackedUp ? (
          <Icon name="shieldSmall" size={22} />
        ) : null)}
    </>
  );
  if (layered) {
    const pressable = !!onPress && !disabled;
    return (
      <View
        style={[styles.row, below && styles.rowWrap, style, pressable && held ? pressedStyle(true, styles.pressed) : null]}
        testID={testID}>
        {pressable ? (
          <Pressable
            onPress={onPress}
            onPressIn={() => setHeld(true)}
            onPressOut={() => setHeld(false)}
            accessibilityRole="button"
            accessibilityLabel={label}
            accessibilityState={{selected: !!row.open}}
            android_ripple={RIPPLE}
            style={[StyleSheet.absoluteFill, rippleClip]}
            testID={testID ? `${testID}-press` : undefined}
          />
        ) : (
          <View
            style={StyleSheet.absoluteFill}
            accessible
            accessibilityLabel={label}
            accessibilityState={{selected: !!row.open}}
            testID={testID ? `${testID}-press` : undefined}
          />
        )}
        {Body}
      </View>
    );
  }
  if (!onPress && !onLongPress) {
    return (
      <View style={[styles.row, below && styles.rowWrap, style]} testID={testID} accessible={!trailingControls} accessibilityLabel={trailingControls ? undefined : label}>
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
      android_ripple={RIPPLE}
      style={({pressed}) => [rippleClip, styles.row, below && styles.rowWrap, style, pressedStyle(pressed, styles.pressed)]}>
      {Body}
    </Pressable>
  );
}

export const ROW_RADIUS = 24;

const useStyles = themedStyles(colors => ({
  tile: {backgroundColor: colors.surfaceRaised, alignItems: 'center', justifyContent: 'center'},
  letter: {overflow: 'hidden'},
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
    borderColor: colors.borderTile,
  },
  texts: {flex: 1, gap: 2},
  rowWrap: {flexWrap: 'wrap'},
  // A line of its own (the row wraps), the buttons at its right end.
  trailingBelow: {flexBasis: '100%', flexDirection: 'row', justifyContent: 'flex-end'},
  name: {color: colors.text},
  line: {color: colors.textSecondary},
  warn: {color: colors.highlight},
  pressed: {opacity: 0.8},
}));
