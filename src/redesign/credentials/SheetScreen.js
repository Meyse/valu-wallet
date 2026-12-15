// Full-height sheet screen of the credential flows (Figma "Receive Credential", "Share Request"):
// close mark on the left, the title in the middle, the content, and the buttons at the bottom.
// A system sheet on both platforms (components/nativeSheet.js); it starts below the status bar.
// iOS draws its own grabber. Android: this screen draws the Material 3 drag handle.
import React, {useRef} from 'react';
import {Platform, ScrollView, StatusBar, StyleSheet, View} from 'react-native';
import {Text} from '../components/Text';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {BACK_LEFT_ANDROID, BackButton, BACK_SIZE} from '../components/Layout';
import {BackdropSourceContext} from '../components/backdropSource';
import {tallSheetTopInset} from '../components/sheetKind';
import {FULL_SHEET_FILL, NATIVE_SHEET, NATIVE_SHEET_TOP} from '../components/nativeSheet';
import {colors, type} from '../theme/tokens';

// Android: the title sits next to the close button, on the left, in the type of a full-screen page
// title (ScanRequest). iOS: centred, with an empty spacer on the right.
const TITLE_LEFT = Platform.OS === 'android';

// iosTitle false (the credential view, Max 2026-12-15): iOS shows no title, only the grabber and the
// X; the card names itself. The title stays the sheet's name for VoiceOver: an empty header element
// in the place of the title. Android keeps its title next to the X.
export default function SheetScreen({title, onClose, children, footer, testID, iosTitle = true}) {
  const visibleTitle = TITLE_LEFT || iosTitle;
  const insets = useSafeAreaInsets();
  // An in-app sheet over this one (the Share confirm step) blurs this sheet. On iOS this sheet is a
  // separate system view: a screen behind it is not part of the image.
  const root = useRef(null);
  // iOS: the header row sits NATIVE_SHEET_TOP below the system grabber. Android below API 35: the
  // sheet is the full window height (HomeShell), so the top row moves down by the larger of the
  // safe-area top (cutout included) and the status bar height. API 35 and later: 0, as before.
  const paddingTop = (NATIVE_SHEET ? NATIVE_SHEET_TOP : 0) + tallSheetTopInset({ios: Platform.OS === 'ios', apiLevel: Platform.Version, topInset: Math.max(insets.top || 0, StatusBar.currentHeight || 0)});
  const body = (
    <View ref={root} collapsable={false} style={[styles.root, paddingTop > 0 && {paddingTop}]} testID={testID}>
      {NATIVE_SHEET ? null : (
        <View style={styles.handleRow}>
          <View style={styles.handle} />
        </View>
      )}
      <View style={styles.top}>
        <BackButton onPress={onClose} icon="close" label="Close" testID={`${testID}-close`} systemSheet={NATIVE_SHEET} />
        {visibleTitle ? (
          <Text style={[type.label, styles.title, TITLE_LEFT && styles.titleLeft]} accessibilityRole="header" numberOfLines={1} ellipsizeMode="tail">
            {title}
          </Text>
        ) : (
          <View style={styles.titlePlace} accessible accessibilityRole="header" accessibilityLabel={title} testID={`${testID}-title`} />
        )}
        {TITLE_LEFT ? null : <View style={styles.side} />}
      </View>
      {/* Figma: the buttons sit at the bottom of the sheet; the content scrolls above them and
          nothing is drawn behind them. */}
      {/* Android: nestedScrollEnabled lets the system bottom sheet see this scroll. Without it, a
          swipe down inside scrolled content closed the sheet (seen on 2026-12-11). */}
      <ScrollView nestedScrollEnabled style={styles.scroll} contentContainerStyle={[styles.content, !footer && {paddingBottom: Math.max(insets.bottom, 16) + 8}]}>
        {children}
      </ScrollView>
      {footer ? (
        <View style={[styles.footerBar, {paddingBottom: Math.max(insets.bottom, 16) + 8}]}>
          <View style={styles.footer}>{footer}</View>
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
  titlePlace: {flex: 1, alignSelf: 'stretch'},
  titleLeft: {...type.titlePage, textAlign: 'left', marginLeft: 8},
  side: {width: BACK_SIZE},
  scroll: {flex: 1},
  content: {paddingHorizontal: 20, paddingTop: 24, paddingBottom: 24, gap: 24},
  footerBar: {paddingTop: 16, paddingHorizontal: 20},
  // Figma: 300 wide buttons, 16 apart, 32 under the card.
  footer: {width: 300, maxWidth: '100%', alignSelf: 'center', gap: 16},
});
