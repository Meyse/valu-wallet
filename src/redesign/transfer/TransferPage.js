// One page of Send and Convert: the top row, the content that scrolls, and the pinned end.
// iOS: a page of the native stack inside the full-height system sheet. iOS 26 and later: the system
// bar with its Liquid Glass buttons; before it this file draws the row. Android: a Material 3
// full-screen page, with the title at the left and the switch as segmented buttons under it.
import React, {useContext, useEffect, useLayoutEffect, useRef, useState} from 'react';
import {BackHandler, Keyboard, Platform, Pressable, ScrollView, View, useWindowDimensions} from 'react-native';
import {NavigationContext} from '@react-navigation/native';
import {HeaderHeightContext} from '@react-navigation/elements';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {BACK_LEFT_ANDROID, BACK_SIZE, BackButton, TopIconButton, useTopBarTop} from '../components/Layout';
import {STACK_SCALE, Text} from '../components/Text';
import {NATIVE_SHEET, NATIVE_SHEET_TOP, SYSTEM_BAR} from '../components/nativeSheet';
import {SHORT_SCREEN_H} from '../components/shortScreen';
import {rippleClip, useRipples} from '../components/press';
import {holdNoWindowPan} from '../components/windowPan';
import {type} from '../theme/tokens';
import {SheetColors, themedStyles, useColors, useScheme} from '../theme/theme';
import {MODE} from './engine';
import LineIcon from './icons';

const IS_ANDROID = Platform.OS === 'android';
// Below API 30 the window still pans for the keyboard (components/windowPan.js).
const MAKES_ROOM = !IS_ANDROID || Platform.Version >= 30;
const SIDES = [
  {mode: MODE.SEND, label: 'Send'},
  {mode: MODE.CONVERT, label: 'Convert'},
];

// Large text, or a window with no room for pinned keys and an amount (320 x 569): the keypad is part of the content
// that scrolls, under the amount, so it hides neither the amount nor the button.
const NO_ROOM_H = 580;
export function useCramped() {
  const {height, fontScale} = useWindowDimensions();
  return height < (IS_ANDROID ? NO_ROOM_H : 640) || fontScale >= STACK_SCALE;
}
// A short Android phone (360 x 640) at normal text size: the keys stay pinned, lower and closer together, and the page
// above them has less space and a smaller amount. An iPhone SE (667) has lower keys only (Keypad.js).
export function useCompact() {
  const {height} = useWindowDimensions();
  return !useCramped() && IS_ANDROID && height < SHORT_SCREEN_H;
}

// Android: lower keys, closer together. Also where the keys scroll with the content (useCramped), so all of them show
// together with the amount and its error.
export function useLowKeys() {
  const cramped = useCramped();
  const compact = useCompact();
  return compact || (IS_ANDROID && cramped);
}

export function ModeSwitch({mode, onChange}) {
  const {RIPPLE} = useRipples();
  const styles = useStyles();
  const light = useScheme() === 'light';
  return (
    <View style={IS_ANDROID ? styles.segments : styles.switch} accessibilityRole="tablist">
      {SIDES.map((side, i) => {
        const on = side.mode === mode;
        const fill = IS_ANDROID ? (light ? styles.segmentOnLight : styles.segmentOnDark) : styles.switchOn;
        return (
          <Pressable
            key={side.mode}
            onPress={() => on || onChange(side.mode)}
            accessibilityRole="tab"
            accessibilityLabel={side.label}
            accessibilityState={{selected: on}}
            hitSlop={IS_ANDROID ? undefined : {top: 6, bottom: 6}}
            android_ripple={RIPPLE}
            testID={`transfer-side-${side.mode}`}
            style={[rippleClip, IS_ANDROID ? styles.segment : styles.switchPart, IS_ANDROID && i > 0 && styles.segmentNext, on && fill]}>
            {IS_ANDROID && on ? <LineIcon name="check" size={18} color={light ? 'text' : 'textOnAccent'} /> : null}
            {/* a11y-reason: iOS: the switch sits in the fixed-height bar of the sheet (44 pt); it stops at
                130 %, and the content under it says the side too. */}
            <Text style={[type.bodyStrong, on ? (IS_ANDROID && !light ? styles.onAccent : styles.text) : styles.quiet]} maxFontSizeMultiplier={IS_ANDROID ? undefined : 1.3}>
              {side.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

// Large text or a very short window with the keyboard open: what is left holds a field and its error, and no more. A page
// with a field then leaves out the switch and puts its button after the content.
export function useTypingRoom() {
  const cramped = useCramped();
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const subs = [Keyboard.addListener('keyboardDidShow', () => setOpen(true)), Keyboard.addListener('keyboardDidHide', () => setOpen(false))];
    return () => subs.forEach(sub => sub.remove());
  }, []);
  return IS_ANDROID && cramped && open;
}

function useKeyboardRoom() {
  const [height, setHeight] = useState(0);
  useEffect(() => {
    if (!MAKES_ROOM) return undefined;
    const release = holdNoWindowPan();
    const subs = [
      Keyboard.addListener(IS_ANDROID ? 'keyboardDidShow' : 'keyboardWillShow', e => setHeight(Math.max(0, e.endCoordinates?.height ?? 0))),
      Keyboard.addListener(IS_ANDROID ? 'keyboardDidHide' : 'keyboardWillHide', () => setHeight(0)),
    ];
    return () => {
      subs.forEach(sub => sub.remove());
      release?.();
    };
  }, []);
  return height;
}

// title: the name of the page. mode, onMode: the page has the switch in place of a title (iOS) or under
// the title (Android). onClose: the X. Without it the page has Back when another page is under it.
// locked: a send runs, so no way out shows (Review stops the gestures too). more: {icon: 'more' | 'info', label,
// items: [{label, onPress}]} (a menu) or {icon, label, onPress}. footer: the pinned end. tray: the footer holds the keypad.
export default function TransferPage({title, mode, onMode, onClose, locked = false, more, footer, tray = false, scrollRef, children, testID}) {
  const colors = useColors('sheet');
  const styles = useStyles('sheet');
  const navigation = useContext(NavigationContext);
  const headerHeight = useContext(HeaderHeightContext) ?? 0;
  const insets = useSafeAreaInsets();
  const pageTop = useTopBarTop();
  const keyboard = useKeyboardRoom();
  const compact = useCompact();
  const systemBar = SYSTEM_BAR && !!navigation;
  const latest = useRef({});
  latest.current = {onClose, onMode, more};
  const closes = !!onClose;
  const moreKey = more ? `${more.icon}|${more.label}|${more.items?.map(i => i.label).join('|') ?? ''}` : null;
  useLayoutEffect(() => {
    if (!systemBar) return;
    const {more: end} = latest.current;
    navigation.setOptions({
      title,
      headerTitle: mode ? () => <SheetColors><ModeSwitch mode={mode} onChange={side => latest.current.onMode?.(side)} /></SheetColors> : undefined,
      headerBackVisible: !closes && !locked,
      gestureEnabled: !locked,
      unstable_headerLeftItems: locked
        ? () => []
        : closes
          ? () => [{type: 'button', label: 'Close', icon: {type: 'sfSymbol', name: 'xmark'}, tintColor: colors.text, onPress: () => latest.current.onClose?.()}]
          : undefined,
      unstable_headerRightItems: () =>
        !end || locked
          ? []
          : [
              {
                label: end.label,
                icon: {type: 'sfSymbol', name: end.icon === 'info' ? 'info' : 'ellipsis'},
                tintColor: colors.text,
                ...(end.items
                  ? {type: 'menu', menu: {items: end.items.map((item, i) => ({type: 'action', label: item.label, onPress: () => latest.current.more?.items?.[i]?.onPress()}))}}
                  : {type: 'button', onPress: () => latest.current.more?.onPress?.()}),
              },
            ],
    });
  }, [navigation, systemBar, title, mode, closes, locked, moreKey, colors]);

  // Before iOS 26, and on Android: the menu of `more` is a list under the button.
  const [menu, setMenu] = useState(false);
  // Android Back closes the list first.
  useEffect(() => {
    if (!menu || !IS_ANDROID) return undefined;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      setMenu(false);
      return true;
    });
    return () => sub.remove();
  }, [menu]);
  const pressMore = () => (more?.items ? setMenu(m => !m) : more?.onPress?.());
  const top = systemBar ? null : (
    <View style={[styles.top, {paddingTop: NATIVE_SHEET ? NATIVE_SHEET_TOP : pageTop}]}>
      {locked ? (
        <View style={styles.side} />
      ) : (
        <BackButton onPress={onClose ?? (() => navigation?.goBack())} icon={closes ? 'close' : 'back'} label={closes ? 'Close' : 'Back'} testID={`${testID}-${closes ? 'close' : 'back'}`} systemSheet={NATIVE_SHEET} />
      )}
      {mode && !IS_ANDROID ? (
        <View style={styles.titlePlace}>
          <ModeSwitch mode={mode} onChange={onMode} />
        </View>
      ) : (
        <Text style={[IS_ANDROID ? type.titlePage : type.label, styles.title]} accessibilityRole="header">
          {title}
        </Text>
      )}
      {more && !locked ? (
        <TopIconButton label={more.label} onPress={pressMore} testID={`${testID}-more`}>
          <LineIcon name={more.icon} />
        </TopIconButton>
      ) : <View style={styles.side} />}
    </View>
  );
  const bottom = keyboard > 0 ? keyboard + (IS_ANDROID ? insets.bottom : 0) + 12 : Math.max(insets.bottom, 16) + (IS_ANDROID ? 8 : 0);
  return (
    <SheetColors>
      {/* collapsable false: without it Fabric takes this view out of the tree (its children become siblings of its
          background), and react-native-screens, which sizes the scroll view of a sheet itself, takes the
          background for a header: the scroll view gets no height and the page opens empty (iOS 26). */}
      <View collapsable={false} style={styles.root} testID={testID}>
        {top}
        {mode && IS_ANDROID ? (
          <View style={styles.segmentsRow}>
            <ModeSwitch mode={mode} onChange={onMode} />
          </View>
        ) : null}
        <ScrollView
          ref={scrollRef}
          testID={`${testID}-scroll`}
          style={styles.scroll}
          contentInsetAdjustmentBehavior="never"
          contentContainerStyle={[styles.content, systemBar && {paddingTop: headerHeight + 8}, !footer && {paddingBottom: bottom}]}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          nestedScrollEnabled>
          {children}
        </ScrollView>
        {footer ? <View style={[styles.footer, tray && keyboard === 0 && styles.tray, tray && compact && styles.trayCompact, {paddingBottom: bottom}]}>{footer}</View> : null}
        {menu && more?.items ? (
          <>
            <Pressable style={styles.menuBack} onPress={() => setMenu(false)} accessibilityRole="button" accessibilityLabel="Close menu" />
            <View style={[styles.menu, {top: (NATIVE_SHEET ? NATIVE_SHEET_TOP : pageTop) + BACK_SIZE + 4}]} accessibilityViewIsModal>
              {more.items.map(item => (
                <MenuRow
                  key={item.label}
                  item={item}
                  onPress={() => {
                    setMenu(false);
                    item.onPress();
                  }}
                />
              ))}
            </View>
          </>
        ) : null}
      </View>
    </SheetColors>
  );
}

function MenuRow({item, onPress}) {
  const {RIPPLE} = useRipples();
  const styles = useStyles();
  return (
    <Pressable onPress={onPress} accessibilityRole="menuitem" accessibilityLabel={item.label} android_ripple={RIPPLE} style={[rippleClip, styles.menuRow]} testID="transfer-menu-item">
      {item.icon ? <LineIcon name={item.icon} /> : null}
      <Text style={[type.bodyLarge, styles.text]}>{item.label}</Text>
    </Pressable>
  );
}

const useStyles = themedStyles(colors => ({
  text: {color: colors.text},
  quiet: {color: colors.textSecondary},
  onAccent: {color: colors.textOnAccent},
  root: {flex: 1, backgroundColor: colors.sheetTall},
  top: {flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: IS_ANDROID ? BACK_LEFT_ANDROID : 16, paddingBottom: 8},
  side: {width: IS_ANDROID ? 40 : BACK_SIZE, height: IS_ANDROID ? 40 : BACK_SIZE},
  title: {flex: 1, color: colors.text, textAlign: IS_ANDROID ? 'left' : 'center', marginVertical: 6, marginLeft: IS_ANDROID ? 8 : 0},
  titlePlace: {flex: 1, alignItems: 'center'},
  scroll: {flex: 1},
  content: {flexGrow: 1, paddingHorizontal: IS_ANDROID ? 20 : 16, paddingTop: 12, paddingBottom: 16},
  // iOS: with the keyboard open the list goes on under the footer, so the footer has the page's own background.
  footer: {paddingTop: 12, paddingHorizontal: IS_ANDROID ? 24 : 40, gap: 12, alignItems: 'center', ...(IS_ANDROID ? null : {backgroundColor: colors.sheetTall})},
  tray: {backgroundColor: colors.fillTile, borderTopLeftRadius: 24, borderTopRightRadius: 24, paddingHorizontal: 8, paddingTop: 16},
  trayCompact: {paddingTop: 8, gap: 8},
  // iOS: a capsule with the chosen part raised, as the system's segmented control.
  switch: {flexDirection: 'row', width: 208, maxWidth: '100%', borderRadius: 20, padding: 3, backgroundColor: colors.fillTilePressed},
  switchPart: {flex: 1, minHeight: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6},
  switchOn: {backgroundColor: colors.segmentOn},
  // Android: Material 3 segmented buttons.
  segmentsRow: {paddingHorizontal: 20, paddingTop: 6, paddingBottom: 4},
  segments: {flexDirection: 'row', borderRadius: 24, borderWidth: 1, borderColor: colors.borderField, overflow: 'hidden'},
  segment: {flex: 1, flexDirection: 'row', gap: 6, minHeight: 48, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 8, paddingVertical: 4},
  segmentNext: {borderLeftWidth: 1, borderLeftColor: colors.borderField},
  segmentOnDark: {backgroundColor: colors.accentFill},
  segmentOnLight: {backgroundColor: colors.fillChosenAccent},
  menuBack: {position: 'absolute', top: 0, left: 0, right: 0, bottom: 0},
  menu: {position: 'absolute', right: 16, minWidth: 200, maxWidth: '90%', borderRadius: IS_ANDROID ? 12 : 24, paddingVertical: 6, backgroundColor: colors.surfaceRaised, boxShadow: '0px 8px 32px rgba(0, 0, 0, 0.4)'},
  menuRow: {flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 48, paddingHorizontal: 18, paddingVertical: 8},
}));
