// Full-height sheet screen of the credential flows (Figma "Receive Credential", "Share Request"):
// close mark on the left, the title in the middle, the content, and the buttons at the bottom.
// A system sheet on both platforms (components/nativeSheet.js); it starts below the status bar.
// iOS draws its own grabber. Android: this screen draws the Material 3 drag handle.
import React, {useLayoutEffect, useRef, useState} from 'react';
import {Platform, ScrollView, StyleSheet, View} from 'react-native';
import {Text} from '../components/Text';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {BACK_LEFT_ANDROID, BackButton, BACK_SIZE, SheetConfirmButton} from '../components/Layout';
import ValuButton, {PairRow, pairButton, pairRow} from '../components/ValuButton';
import {NavigationContext} from '@react-navigation/native';
import {BackdropSourceContext} from '../components/backdropSource';
import {FULL_SHEET_FILL, NATIVE_SHEET, NATIVE_SHEET_TOP, SYSTEM_BAR} from '../components/nativeSheet';
import {colors, type} from '../theme/tokens';
import {contentEndInView} from './sheetScroll';

// Android: the title sits next to the close button, on the left, in the type of a full-screen page
// title (ScanRequest). iOS: centred, with an empty spacer on the right.
const TITLE_LEFT = Platform.OS === 'android';

// Android: the two buttons are one row, as in the Android system panels: the second action at the
// left, the confirm action at the right. iOS: the Figma column, the confirm button above the second.
const FOOTER_ROW = Platform.OS === 'android';

// A button of the sheet footer. Only the confirm button has the blue fill. `second`: the other
// action of a pair (Decline, Close), the dark button. `alone`: the one button of a footer with a
// single action, the white button.
export function SheetButton({second = false, alone = false, ...props}) {
  return <ValuButton variant={alone ? 'secondary' : second ? 'subtle' : 'accent'} style={pairButton} {...props} />;
}

// `confirm` ({label, onPress, loading, disabled, testID}): the confirm action of the sheet.
// iOS: it is in the top row, at the right; the rest of the footer (Decline) is at the end of the
// content and scrolls with it, so no button covers the content. Android: it is the first button of
// the footer row (the right one).
// `notice`: a message that must stay in view (a send error). It is pinned at the bottom, above the
// buttons when they are pinned too.
export default function SheetScreen({title, onClose, children, footer, confirm, notice, testID}) {
  const insets = useSafeAreaInsets();
  const confirmInBar = !FOOTER_ROW && !!confirm;
  // iOS: the title stays in the middle of the row: both sides are as wide as the wider one.
  const [confirmWidth, setConfirmWidth] = useState(BACK_SIZE);
  // iOS 26 and later: the top row is the system navigation bar of the sheet (nativeSheet.js,
  // SYSTEM_BAR). Earlier iOS and Android: this screen draws the row, above the scroll view.
  const navigation = React.useContext(NavigationContext);
  const systemBar = SYSTEM_BAR && !!navigation;
  const confirmLabel = confirm?.label;
  const confirmOff = !!confirm?.disabled || !!confirm?.loading;
  const actions = useRef({});
  actions.current = {close: onClose, confirm: confirm?.onPress};
  useLayoutEffect(() => {
    if (!systemBar) return;
    navigation.setOptions({
      title,
      headerTitleStyle: {fontFamily: type.label.fontFamily, fontSize: type.label.fontSize, fontWeight: '600', color: colors.text},
      unstable_headerLeftItems: () => [
        {type: 'button', label: 'Close', icon: {type: 'sfSymbol', name: 'xmark'}, tintColor: colors.text, onPress: () => actions.current.close?.()},
      ],
      unstable_headerRightItems: () =>
        confirmLabel
          ? [{type: 'button', label: confirmLabel, variant: 'prominent', tintColor: colors.accentFill, labelStyle: {fontFamily: type.label.fontFamily, fontSize: type.label.fontSize, fontWeight: '600', color: colors.text}, disabled: confirmOff, onPress: () => actions.current.confirm?.()}]
          : [],
    });
  }, [navigation, systemBar, title, confirmLabel, confirmOff]);
  const pinned = confirmInBar ? null : confirm ? (
    <>
      <SheetButton {...confirm} />
      {footer}
    </>
  ) : footer;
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
  const watch = FOOTER_ROW && pinned
    ? {
        onScroll: e => measure({offset: e.nativeEvent.contentOffset.y}),
        scrollEventThrottle: 16,
        onLayout: e => measure({viewport: e.nativeEvent.layout.height}),
        onContentSizeChange: (w, h) => measure({content: h}),
      }
    : null;
  const top = (
    <View style={styles.top}>
      <View style={confirmInBar && {width: Math.max(BACK_SIZE, confirmWidth)}}>
        <BackButton onPress={onClose} icon="close" label="Close" testID={`${testID}-close`} systemSheet={NATIVE_SHEET} />
      </View>
      <Text style={[type.label, styles.title, TITLE_LEFT && styles.titleLeft]} accessibilityRole="header" numberOfLines={1} ellipsizeMode="tail">
        {title}
      </Text>
      {TITLE_LEFT ? null : confirmInBar ? (
        <SheetConfirmButton {...confirm} onLayout={e => setConfirmWidth(Math.ceil(e.nativeEvent.layout.width))} />
      ) : (
        <View style={styles.side} />
      )}
    </View>
  );
  const body = (
    <View ref={root} collapsable={false} style={[styles.root, NATIVE_SHEET && !systemBar && {paddingTop: NATIVE_SHEET_TOP}]} testID={testID}>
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
      <ScrollView nestedScrollEnabled {...watch} style={styles.scroll} contentInsetAdjustmentBehavior={systemBar ? 'automatic' : undefined} contentContainerStyle={[styles.content, !pinned && !notice && {paddingBottom: Math.max(insets.bottom, 16) + 8}]}>
        {children}
        {confirmInBar && footer ? <View style={styles.footer}>{footer}</View> : null}
      </ScrollView>
      {pinned || notice ? (
        <View style={[styles.footerBar, FOOTER_ROW && styles.footerBarRow, FOOTER_ROW && pinned && covered && styles.footerBarCovered, {paddingBottom: Math.max(insets.bottom, 16) + 8}]}>
          {notice ? <View style={pinned ? styles.notice : null}>{notice}</View> : null}
          {pinned ? <PairRow style={pairRow ? null : styles.footer}>{pinned}</PairRow> : null}
        </View>
      ) : null}
    </View>
  );
  return <BackdropSourceContext.Provider value={root}>{body}</BackdropSourceContext.Provider>;
}

const styles = StyleSheet.create({
  root: {flex: 1, backgroundColor: FULL_SHEET_FILL},
  // Material 3 drag handle: 32 x 4, in a row that is 36 high.
  handleRow: {height: 36, alignItems: 'center', justifyContent: 'center'},
  handle: {width: 32, height: 4, borderRadius: 2, backgroundColor: '#FFFFFF66'},
  // Android: the close circle's left edge is BACK_LEFT_ANDROID (20, as the cards below).
  top: {flexDirection: 'row', alignItems: 'center', paddingHorizontal: TITLE_LEFT ? BACK_LEFT_ANDROID : 16, gap: 8, ...(TITLE_LEFT ? {minHeight: BACK_SIZE} : null)},
  title: {flex: 1, textAlign: 'center', color: colors.text},
  titleLeft: {...type.titlePage, textAlign: 'left', marginLeft: 8},
  side: {width: BACK_SIZE},
  scroll: {flex: 1},
  content: {paddingHorizontal: 20, paddingTop: 24, paddingBottom: 24, gap: 24},
  footerBar: {paddingTop: 16, paddingHorizontal: 20},
  notice: {marginBottom: 12},
  // Figma: 300 wide buttons, 16 apart, 32 under the card.
  footer: {width: 300, maxWidth: '100%', alignSelf: 'center', gap: 16},
  // Android: the bar shows when content is under it.
  footerBarRow: {borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: 'transparent'},
  footerBarCovered: {backgroundColor: colors.surfaceRaised, borderTopColor: colors.border},
});
