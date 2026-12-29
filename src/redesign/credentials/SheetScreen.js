// Full-height sheet screen of the credential flows (Figma "Receive Credential", "Share Request"):
// close mark on the left, the title in the middle, the content, and the buttons at the bottom.
// A system sheet on both platforms (components/nativeSheet.js); it starts below the status bar.
// iOS draws its own grabber. Android: this screen draws the Material 3 drag handle.
import React, {useEffect, useLayoutEffect, useRef, useState} from 'react';
import {AccessibilityInfo, BackHandler, Keyboard, Platform, ScrollView, StatusBar, StyleSheet, useWindowDimensions, View} from 'react-native';
import {Text, useStacked} from '../components/Text';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {BACK_LEFT_ANDROID, BackButton, BACK_SIZE, SheetConfirmButton} from '../components/Layout';
import ValuButton, {BUTTON_HEIGHT, PairRow, pairButton, pairRow} from '../components/ValuButton';
import {NavigationContext} from '@react-navigation/native';
import {HeaderHeightContext} from '@react-navigation/elements';
import {BackdropSourceContext} from '../components/backdropSource';
import {tallSheetTopInset} from '../components/sheetKind';
import {NATIVE_SHEET, NATIVE_SHEET_TOP, SYSTEM_BAR} from '../components/nativeSheet';
import {type} from '../theme/tokens';
import {SheetColors, themedStyles, useColors} from '../theme/theme';
import {FieldRevealProvider, useSheetKeyboard} from './sheetKeyboard';
import {contentEndInView, endInset} from './sheetScroll';

// Android: the title sits next to the close button, on the left, in the type of a full-screen page
// title (ScanRequest). iOS: centred, with an empty spacer on the right.
const TITLE_LEFT = Platform.OS === 'android';

// Android: the two buttons are one row, as in the Android system panels: the second action at the
// left, the confirm action at the right. iOS: the Figma column, the confirm button above the second.
const FOOTER_ROW = Platform.OS === 'android';

// A button of the sheet footer. In a sheet the filled button is blue, alone or in a pair (Max,
// 2026-12-15). `second`: the other action of a pair (Decline, Close), the dark button. `alone`: the
// one button of a footer with a single action, blue. A `variant` of the caller wins (danger).
export function SheetButton({second = false, alone = false, ...props}) {
  return <ValuButton variant={alone ? 'accent' : second ? 'subtle' : 'accent'} style={pairButton} {...props} />;
}

// `confirm` ({label, onPress, loading, disabled, testID}): the confirm action of the sheet.
// iOS: it is in the top row, at the right; the rest of the footer (Decline) is at the end of the
// content and scrolls with it, so no button covers the content. Android: it is the first button of
// the footer row (the right one).
// `notice`: a message that must stay in view (a send error). It is pinned at the bottom, above the
// buttons when they are pinned too.
// `onBack`: a page one level down inside the same sheet (Share Request: "All fields", the
// requester). The close button becomes a back button (Android: the Material arrow), and Android
// Back returns to the page before instead of closing the sheet. iOS 26 and later: the screen is a
// page of a native stack inside the sheet, so the system bar draws its back button.
// `page`: the name of the page the content shows when one screen swaps its content (Android, iOS
// 15.1 to 18): each page keeps its own scroll position, and the screen reader focus moves to the
// title when the page changes.
// confirmAtBottom (Share Request, Max 2026-12-17, after the Figma frame): the confirm button is the
// one button at the bottom on iOS too (blue, the sheet exception), not in the top row.
// iosTitle false (the credential view, Max 2026-12-15): iOS shows no title, only the grabber and the
// X; the card names itself. The title stays the sheet's name for VoiceOver: an empty header element
// in the place of the title (iOS 26 and later: the title view of the system bar). Android keeps its
// title next to the X.
// cancelLabel (Edit profile, Max 2026-12-17, as iOS Contacts): iOS 26 and later, the bar's left
// button is this text ("Cancel") instead of the xmark. Earlier iOS and Android keep the close mark.
// androidTitle false (the Valu ID sheet, Max 2026-12-18): Android shows only the X too; the title
// stays the screen reader header, as iosTitle false on iOS.
// fill (the Valu ID sheet): the content is at least as high as the place between the top row and
// the bottom, so it can lay itself out to fit (it scrolls only when it is higher). iOS 26 and later:
// the content starts under the system bar (no automatic inset that would make it scroll).
// background (the "Get your HumanPass" sheet, Max 2026-12-18: the onboarding glow): a picture that
// fills the whole sheet behind everything else, from its top edge (under the handle, the top corners
// and the iOS 26 system bar) to its bottom edge. The system cuts it at the sheet's corners (iOS: the
// sheet's own mask; Android: react-native-screens clips the sheet to its 28 dp outline). Decorative:
// hidden from screen readers and touches.
// contentStyle (the "Get your HumanPass" sheet on a short phone): added to the content container, to
// take the top padding and the gap away when the content must fit.
// barFill (the same sheet, Android): the fill of the button bar while content is under it. The
// default is the shared lighter fill (surfaceRaised) of every sheet; this sheet passes its own
// surface colour, so the bar does not stand out from the glow sheet. The line stays.
// fields (the request sheets): the page can have a text field (in a FieldGroup, sheetKeyboard.js). While the keyboard is
// open the page ends at the keyboard, with the button above it. At a large text size the button ends the content then:
// pinned, it would leave no room for the field.
export default function SheetScreen({title, onClose, onBack, page, children, footer, confirm, notice, testID, iosTitle = true, androidTitle = true, fill = false, confirmAtBottom = false, cancelLabel, scrollProps, background, contentStyle, barFill, fields = false}) {
  const colors = useColors();
  const styles = useStyles();
  const visibleTitle = TITLE_LEFT ? androidTitle : iosTitle;
  const headerHeight = React.useContext(HeaderHeightContext) ?? 0;
  const insets = useSafeAreaInsets();
  const {height: windowHeight} = useWindowDimensions();
  const confirmInBar = !FOOTER_ROW && !!confirm && !confirmAtBottom;
  // iOS: the title stays in the middle of the row: both sides are as wide as the wider one.
  const [confirmWidth, setConfirmWidth] = useState(BACK_SIZE);
  // iOS 26 and later: the top row is the system navigation bar of the sheet (nativeSheet.js,
  // SYSTEM_BAR). Earlier iOS and Android: this screen draws the row, above the scroll view.
  const navigation = React.useContext(NavigationContext);
  const systemBar = SYSTEM_BAR && !!navigation;
  const confirmLabel = confirmInBar ? confirm?.label : undefined;
  const confirmOff = !!confirm?.disabled || !!confirm?.loading;
  const actions = useRef({});
  actions.current = {close: onClose, back: onBack, confirm: confirm?.onPress};
  const isBack = !!onBack;
  useLayoutEffect(() => {
    if (!systemBar) return;
    const titleStyle = {fontFamily: type.label.fontFamily, fontSize: type.label.fontSize, fontWeight: '600', color: colors.text};
    // iosTitle false: the bar's title view is an empty header element named by the title, so the bar
    // shows no text and VoiceOver still reads the sheet's name. The title stays the navigation item's
    // title.
    const headerTitle = iosTitle
      ? undefined
      : () => <View style={styles.barTitlePlace} accessible accessibilityRole="header" accessibilityLabel={title} testID={`${testID}-title`} />;
    // A page one level down: the system back button (chevron only), the slide and the edge swipe.
    if (isBack) {
      navigation.setOptions({title, headerTitle, headerTitleStyle: titleStyle, headerBackButtonDisplayMode: 'minimal', headerTintColor: colors.text});
      return;
    }
    navigation.setOptions({
      title,
      headerTitle,
      headerTitleStyle: titleStyle,
      unstable_headerLeftItems: () => [
        cancelLabel
          ? {type: 'button', label: cancelLabel, tintColor: colors.text, labelStyle: {fontFamily: type.label.fontFamily, fontSize: type.label.fontSize, color: colors.text}, onPress: () => actions.current.close?.()}
          : {type: 'button', label: 'Close', icon: {type: 'sfSymbol', name: 'xmark'}, tintColor: colors.text, onPress: () => actions.current.close?.()},
      ],
      unstable_headerRightItems: () =>
        confirmLabel
          ? [{type: 'button', label: confirmLabel, variant: 'prominent', tintColor: colors.accentFill, labelStyle: {fontFamily: type.label.fontFamily, fontSize: type.label.fontSize, fontWeight: '600', color: colors.textOnAccent}, disabled: confirmOff, onPress: () => actions.current.confirm?.()}]
          : [],
    });
  }, [navigation, systemBar, isBack, title, iosTitle, testID, confirmLabel, confirmOff, cancelLabel, colors, styles]);
  // Android: Back on a page one level down returns to the page before; it does not close the sheet.
  // (A swap of content inside one screen; on iOS 26 the native stack pops by itself.)
  // Only while this route has focus: another sheet over this one (a second request opened by a
  // deeplink) owns Back then. No navigation context (unit tests): always focused.
  const [focused, setFocused] = useState(() => navigation?.isFocused?.() ?? true);
  useEffect(() => {
    if (!navigation?.addListener) return undefined;
    setFocused(navigation.isFocused?.() ?? true);
    const offFocus = navigation.addListener('focus', () => setFocused(true));
    const offBlur = navigation.addListener('blur', () => setFocused(false));
    return () => {
      offFocus?.();
      offBlur?.();
    };
  }, [navigation]);
  useEffect(() => {
    if (!isBack || systemBar || !focused) return undefined;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      actions.current.back?.();
      return true;
    });
    return () => sub.remove();
  }, [isBack, systemBar, focused]);
  // One scroll view for every page of a screen that swaps its content: each page comes back at the
  // place the user left it, and a new page starts at the top.
  const scrollRef = useRef(null);
  const offsets = useRef({});
  const restore = useRef(null);
  const titleRef = useRef(null);
  const shownPage = useRef(page);
  useLayoutEffect(() => {
    if (shownPage.current === page) return;
    shownPage.current = page;
    restore.current = offsets.current[page] ?? 0;
    scrollRef.current?.scrollTo?.({y: restore.current, animated: false});
    // The new content sets its size (onContentSizeChange scrolls again then); a page of the same
    // height sends no size change, so the restore ends after a short time either way.
    const done = setTimeout(() => (restore.current = null), 400);
    // Screen readers: the new page starts at its title.
    if (titleRef.current) AccessibilityInfo.sendAccessibilityEvent?.(titleRef.current, 'focus');
    return () => clearTimeout(done);
  }, [page]);
  const restoreScroll = () => {
    if (restore.current == null) return;
    scrollRef.current?.scrollTo?.({y: restore.current, animated: false});
    restore.current = null;
  };
  // What lies over the scroll view: the iOS 26 bar at its top, the button area and the keyboard at its end.
  const over = useRef({top: 0, bottom: 0});
  const keyboard = useSheetKeyboard({active: fields && focused, scrollRef, covered: () => over.current});
  const typing = keyboard.height > 0;
  // The button ends the typing: a confirm sheet that opens with the keyboard up would be behind it.
  const pressTyping = () => {
    Keyboard.dismiss();
    confirm?.onPress?.();
  };
  const inContent = useStacked() && typing;
  const buttons = confirmInBar ? null : confirm ? (
    <>
      <SheetButton {...confirm} onPress={typing ? pressTyping : confirm.onPress} />
      {footer}
    </>
  ) : footer;
  const pinned = inContent ? null : buttons;
  // An in-app sheet over this one (the Share confirm step) blurs this sheet. On iOS this sheet is a
  // separate system view: a screen behind it is not part of the image.
  const root = useRef(null);
  // Android: the button bar shows when content is under it (a lighter fill and a line), and loses
  // both at the end of the content. Material 3 has no fade at a bar.
  const metrics = useRef({offset: 0, viewport: 0, content: 0});
  const [covered, setCovered] = useState(false);
  const measure = part => {
    Object.assign(metrics.current, part);
    const {viewport, content} = metrics.current;
    if (viewport > 0 && content > 0) setCovered(!contentEndInView(metrics.current));
  };
  const watchBar = FOOTER_ROW && !!pinned;
  const watch = !watchBar && page == null && !fields ? null : {
    onScroll: e => {
      const y = e.nativeEvent.contentOffset.y;
      keyboard.onOffset(y);
      if (page != null && restore.current == null) offsets.current[page] = y;
      if (watchBar) measure({offset: y});
    },
    scrollEventThrottle: 16,
    onLayout: watchBar ? e => measure({viewport: e.nativeEvent.layout.height}) : undefined,
    onContentSizeChange: (w, h) => {
      restoreScroll();
      if (watchBar) measure({content: h});
    },
  };
  // iOS 26 and later: the scroll view is the first view of the sheet, and react-native-screens gives such a scroll
  // view the size of the whole sheet, over the layout (RNSScreen.mm, applyFrameCorrectionForDescendantScrollView). So
  // it has that size here too, the button area lies over its end, and the end of the page stays above it: the inset is
  // the measured height of the area (one or two buttons, an error line, large text). With a `background` the scroll
  // view is not the first view, and the area is under it, as on Android and earlier iOS.
  const hasArea = !!(pinned || notice);
  const overlaid = hasArea && systemBar && !background;
  const bottomGap = typing ? 12 : Math.max(insets.bottom, 16) + 8;
  // Until the first layout: the height with one button at the default text size.
  const [areaHeight, setAreaHeight] = useState(16 + BUTTON_HEIGHT + bottomGap);
  // The system adds the safe area at the bottom by itself, except with `fill`.
  // The keyboard: the page ends at its top. Android reports its height without the navigation bar under it. iOS 26: the
  // scroll view keeps the size of the whole sheet, so the room is an inset and the button area moves up.
  const keyboardRoom = typing ? keyboard.height + (Platform.OS === 'android' ? insets.bottom : 0) : 0;
  const lifted = systemBar && !background ? keyboardRoom : 0;
  const inset = overlaid || lifted ? endInset({area: (overlaid ? areaHeight : 0) + lifted, safeBottom: insets.bottom, automatic: !fill}) : 0;
  over.current = {top: systemBar ? headerHeight : 0, bottom: lifted + (overlaid ? areaHeight : 0)};
  const top = (
    <View style={styles.top}>
      <View style={confirmInBar && {width: Math.max(BACK_SIZE, confirmWidth)}}>
        {isBack ? (
          <BackButton onPress={onBack} icon="back" label="Back" testID={`${testID}-back`} systemSheet={NATIVE_SHEET} />
        ) : (
          <BackButton onPress={onClose} icon="close" label="Close" testID={`${testID}-close`} systemSheet={NATIVE_SHEET} />
        )}
      </View>
      {visibleTitle ? (
        <Text ref={titleRef} style={[type.label, styles.title, TITLE_LEFT && styles.titleLeft]} accessibilityRole="header" numberOfLines={1} ellipsizeMode="tail">
          {title}
        </Text>
      ) : (
        <View ref={titleRef} style={styles.titlePlace} accessible accessibilityRole="header" accessibilityLabel={title} testID={`${testID}-title`} />
      )}
      {TITLE_LEFT ? null : confirmInBar ? (
        <SheetConfirmButton {...confirm} onLayout={e => setConfirmWidth(Math.ceil(e.nativeEvent.layout.width))} />
      ) : (
        <View style={styles.side} />
      )}
    </View>
  );
  // iOS below 26: the header row sits NATIVE_SHEET_TOP below the system grabber (iOS 26: the system
  // bar is the top row). Android below API 35: the sheet is the full window height (HomeShell), so the
  // top row moves down by the larger of the safe-area top (cutout included) and the status bar
  // height. API 35 and later: 0, as before.
  const paddingTop = (NATIVE_SHEET && !systemBar ? NATIVE_SHEET_TOP : 0) + tallSheetTopInset({ios: Platform.OS === 'ios', apiLevel: Platform.Version, topInset: Math.max(insets.top || 0, StatusBar.currentHeight || 0)});
  const body = (
    <View ref={root} collapsable={false} style={[styles.root, paddingTop > 0 && {paddingTop}, keyboardRoom > lifted && {paddingBottom: keyboardRoom}]} testID={testID}>
      {background ? (
        <View
          pointerEvents="none"
          style={styles.background}
          accessible={false}
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          testID={testID ? `${testID}-background` : undefined}>
          {background}
        </View>
      ) : null}
      {NATIVE_SHEET ? null : (
        <View style={styles.handleRow}>
          <View style={styles.handle} />
        </View>
      )}
      {systemBar ? null : top}
      {/* Figma: the buttons sit at the bottom of the sheet; the content scrolls above them and
          nothing is drawn behind them. */}
      {/* Android: nestedScrollEnabled lets the system bottom sheet see this scroll. Without it, a
          swipe down inside scrolled content closed the sheet (seen on 2026-12-11). */}
      <ScrollView
        ref={scrollRef}
        nestedScrollEnabled
        {...(fields ? {keyboardShouldPersistTaps: 'handled'} : null)}
        {...scrollProps}
        {...watch}
        style={styles.scroll}
        {...(inset ? {scrollIndicatorInsets: {bottom: inset}} : null)}
        contentInsetAdjustmentBehavior={systemBar ? (fill ? 'never' : 'automatic') : undefined}
        contentContainerStyle={[
          styles.content,
          !hasArea && {paddingBottom: bottomGap},
          fill && styles.fill,
          fill && systemBar && {paddingTop: styles.content.paddingTop + headerHeight},
          contentStyle,
          inset > 0 && {paddingBottom: (StyleSheet.flatten(contentStyle)?.paddingBottom ?? styles.content.paddingBottom) + inset},
        ]}>
        <FieldRevealProvider value={keyboard.field}>{children}</FieldRevealProvider>
        {inContent && buttons ? <PairRow style={pairRow ? null : styles.footer}>{buttons}</PairRow> : null}
        {confirmInBar && footer ? <View style={styles.footer}>{footer}</View> : null}
      </ScrollView>
      {hasArea ? (
        <View
          onLayout={overlaid ? e => setAreaHeight(Math.ceil(e.nativeEvent.layout.height)) : undefined}
          style={[styles.footerBar, overlaid && styles.footerOver, overlaid && lifted > 0 && {bottom: lifted}, FOOTER_ROW && styles.footerBarRow, FOOTER_ROW && pinned && covered && styles.footerBarCovered, FOOTER_ROW && pinned && covered && barFill && {backgroundColor: barFill}, {paddingBottom: bottomGap}]}>
          {/* A long message in large text scrolls in its own place, so the page and the buttons keep theirs. */}
          {notice ? (
            <ScrollView nestedScrollEnabled alwaysBounceVertical={false} style={[styles.noticeBox, {maxHeight: Math.round(windowHeight * 0.3)}, pinned && styles.notice]}>
              {notice}
            </ScrollView>
          ) : null}
          {pinned ? <PairRow style={pairRow ? null : styles.footer}>{pinned}</PairRow> : null}
        </View>
      ) : null}
    </View>
  );
  return (
    <SheetColors>
      <BackdropSourceContext.Provider value={root}>{body}</BackdropSourceContext.Provider>
    </SheetColors>
  );
}

const useStyles = themedStyles(colors => ({
  root: {flex: 1, backgroundColor: colors.sheetTall},
  // The whole sheet, also the top padding (an absolute child is placed in the padding box).
  background: {position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, overflow: 'hidden'},
  // Material 3 drag handle: 32 x 4, in a row that is 36 high.
  handleRow: {height: 36, alignItems: 'center', justifyContent: 'center'},
  handle: {width: 32, height: 4, borderRadius: 2, backgroundColor: colors.sheetHandle},
  // Android: the close circle's left edge is BACK_LEFT_ANDROID (20, as the cards below).
  top: {flexDirection: 'row', alignItems: 'center', paddingHorizontal: TITLE_LEFT ? BACK_LEFT_ANDROID : 16, gap: 8, ...(TITLE_LEFT ? {minHeight: BACK_SIZE} : null)},
  // marginVertical: at large text the title is higher than the close button and sets the row height
  // alone; with no room under it, its descenders reached the edge where the scroll view cuts the
  // content, so the content scrolled up against the title (Android, font size 200 %, QA 2026-12-15).
  // 8 above and below keep it clear. At the default size the row stays as high as the close button
  // (Android 28 + 16 < 48, iOS 19 + 16 < 44): no change there.
  title: {flex: 1, textAlign: 'center', color: colors.text, marginVertical: 8},
  titlePlace: {flex: 1, alignSelf: 'stretch'},
  // iOS 26: the title view of the system bar. It needs a size to be a VoiceOver element.
  barTitlePlace: {width: 120, height: 32},
  titleLeft: {...type.titlePage, textAlign: 'left', marginLeft: 8},
  side: {width: BACK_SIZE},
  scroll: {flex: 1},
  fill: {flexGrow: 1},
  content: {paddingHorizontal: 20, paddingTop: 24, paddingBottom: 24, gap: 24},
  footerBar: {paddingTop: 16, paddingHorizontal: 20},
  // Filled: no text of the page shows through a disabled button.
  footerOver: {position: 'absolute', left: 0, right: 0, bottom: 0, backgroundColor: colors.sheetTall},
  noticeBox: {flexGrow: 0},
  notice: {marginBottom: 12},
  // Figma: 300 wide buttons, 16 apart, 32 under the card.
  footer: {width: 300, maxWidth: '100%', alignSelf: 'center', gap: 16},
  // Android: the bar shows when content is under it.
  footerBarRow: {borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: 'transparent'},
  footerBarCovered: {backgroundColor: colors.surfaceRaised, borderTopColor: colors.border},
}));
