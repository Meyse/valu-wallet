// Full-height sheet screen of the credential flows (Figma "Receive Credential", "Share Request"):
// close mark on the left, the title in the middle, the content, and the buttons at the bottom.
// A system sheet on both platforms (components/nativeSheet.js); it starts below the status bar.
// iOS draws its own grabber. Android: this screen draws the Material 3 drag handle.
import React, {useRef} from 'react';
import {ScrollView, StyleSheet, Text, View} from 'react-native';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {BackButton, BACK_SIZE} from '../components/Layout';
import {BackdropSourceContext} from '../components/backdropSource';
import {NATIVE_SHEET, NATIVE_SHEET_TOP} from '../components/nativeSheet';
import {colors, type} from '../theme/tokens';

export default function SheetScreen({title, onClose, children, footer, testID}) {
  const insets = useSafeAreaInsets();
  // An in-app sheet over this one (the Share confirm step) blurs this sheet. On iOS this sheet is a
  // separate system view: a screen behind it is not part of the image.
  const root = useRef(null);
  const body = (
    <View ref={root} collapsable={false} style={[styles.root, NATIVE_SHEET && {paddingTop: NATIVE_SHEET_TOP}]} testID={testID}>
      {NATIVE_SHEET ? null : (
        <View style={styles.handleRow}>
          <View style={styles.handle} />
        </View>
      )}
      <View style={styles.top}>
        <BackButton onPress={onClose} icon="close" label="Close" testID={`${testID}-close`} ownGlass />
        <Text style={[type.label, styles.title]} accessibilityRole="header" numberOfLines={1}>
          {title}
        </Text>
        <View style={styles.side} />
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
  root: {flex: 1, backgroundColor: colors.surfaceCard},
  // Material 3 drag handle: 32 x 4, in a row that is 36 high.
  handleRow: {height: 36, alignItems: 'center', justifyContent: 'center'},
  handle: {width: 32, height: 4, borderRadius: 2, backgroundColor: '#FFFFFF66'},
  top: {flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, gap: 8},
  title: {flex: 1, textAlign: 'center', color: colors.text},
  side: {width: BACK_SIZE},
  scroll: {flex: 1},
  content: {paddingHorizontal: 20, paddingTop: 24, paddingBottom: 24, gap: 24},
  footerBar: {paddingTop: 16, paddingHorizontal: 20},
  // Figma: 300 wide buttons, 16 apart, 32 under the card.
  footer: {width: 300, maxWidth: '100%', alignSelf: 'center', gap: 16},
});
