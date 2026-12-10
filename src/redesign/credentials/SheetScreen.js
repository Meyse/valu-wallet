// Full-height sheet screen of the credential flows (Figma "Receive Credential", "Share Request"):
// close mark on the left, the title in the middle, the content, and the buttons at the bottom.
// iOS: a system sheet (components/nativeSheet.js) that draws its own grabber and starts below the
// status bar. Android: a full-screen card with a drawn handle.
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
    <View ref={root} collapsable={false} style={[styles.root, {paddingTop: NATIVE_SHEET ? NATIVE_SHEET_TOP : insets.top + 12}]} testID={testID}>
      {NATIVE_SHEET ? null : <View style={styles.grabber} />}
      <View style={styles.top}>
        <BackButton onPress={onClose} icon="close" label="Close" testID={`${testID}-close`} ownGlass />
        <Text style={[type.label, styles.title]} accessibilityRole="header" numberOfLines={1}>
          {title}
        </Text>
        <View style={styles.side} />
      </View>
      {/* Figma: the buttons sit at the bottom of the sheet; the content scrolls above them and
          nothing is drawn behind them. */}
      <ScrollView style={styles.scroll} contentContainerStyle={[styles.content, !footer && {paddingBottom: Math.max(insets.bottom, 16) + 8}]}>
        {children}
      </ScrollView>
      {footer ? (
        <View style={[styles.footerBar, {paddingBottom: Math.max(insets.bottom, 16) + 8}]}>
          <View style={styles.footer}>{footer}</View>
        </View>
      ) : null}
    </View>
  );
  return NATIVE_SHEET ? <BackdropSourceContext.Provider value={root}>{body}</BackdropSourceContext.Provider> : body;
}

const styles = StyleSheet.create({
  root: {flex: 1, backgroundColor: colors.surfaceCard},
  grabber: {alignSelf: 'center', width: 36, height: 5, borderRadius: 3, backgroundColor: '#FFFFFF52', marginBottom: 8},
  top: {flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, gap: 8},
  title: {flex: 1, textAlign: 'center', color: colors.text},
  side: {width: BACK_SIZE},
  scroll: {flex: 1},
  content: {paddingHorizontal: 20, paddingTop: 24, paddingBottom: 24, gap: 24},
  footerBar: {paddingTop: 16, paddingHorizontal: 20},
  // Figma: 300 wide buttons, 16 apart, 32 under the card.
  footer: {width: 300, maxWidth: '100%', alignSelf: 'center', gap: 16},
});
