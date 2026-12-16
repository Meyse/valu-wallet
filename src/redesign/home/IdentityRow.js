// The identity check row on Home (design A3): one row built as the Activity row (ActivityList.js:
// 40 px leading tile, title, one status line, chevron) in its own card, with the pass-card graphic
// as the tile. One tap opens the identity sheet. Screen readers: one element, the title and the
// status line, hint "Opens details", role button.
// busy: the check is starting (Verify now was pressed): the row does not open, a spinner takes the
// place of the chevron, and screen readers hear it as busy (it stays focusable).
import React from 'react';
import {ActivityIndicator, Pressable, StyleSheet, View} from 'react-native';
import {SvgXml} from 'react-native-svg';
import {Text} from '../components/Text';
import {RIPPLE, pressedStyle, rippleClip} from '../components/press';
import {colors, radius, type} from '../theme/tokens';
import {HOME_SVG} from './homeArt';
import PassFan from '../credentials/PassFan';
import {breakableId} from '../credentials/breakableId';
import {identityRowLabel} from '../credentials/identityRow';

// row: identityRowFor(...) (or valuIdRowFor(...), credentials/valuIdRow.js: the Valu ID row in the
// same form). loadError: S9 (the badge). art (optional): the tile in place of the pass-card fan.
// style (optional): the card's place (the second of two rows sits closer).
export default function IdentityRow({row, loadError, busy = false, onPress, art, style, testID = 'home-identity-row'}) {
  return (
    <View style={[styles.card, style]}>
      <Pressable
        testID={testID}
        onPress={busy ? undefined : onPress}
        accessibilityRole="button"
        accessibilityLabel={identityRowLabel(row)}
        accessibilityHint={busy ? undefined : 'Opens details'}
        accessibilityState={{busy}}
        android_ripple={busy ? undefined : RIPPLE}
        style={({pressed}) => [rippleClip, styles.row, !busy && pressedStyle(pressed, {opacity: 0.7})]}>
        <View style={styles.tileSlot}>
          {art ?? <PassFan state={row.state} loadError={loadError} size="tile" testID={`${testID}-art`} />}
        </View>
        <View style={styles.text}>
          <View style={styles.titleRow}>
            {/* The title and the status line wrap (a 360 dp phone, larger text): never cut off. */}
            <Text style={[type.label, styles.title]}>{row.title}</Text>
            {busy ? (
              <View style={styles.spinner}>
                <ActivityIndicator size="small" color={colors.textSecondary} testID={`${testID}-busy`} />
              </View>
            ) : (
              <View style={styles.chevron}>
                <SvgXml xml={HOME_SVG.rowChevron} />
              </View>
            )}
          </View>
          <Text style={[type.bodySmall, styles.muted]}>{row.fqn && row.line === row.fqn ? breakableId(row.line) : row.line}</Text>
        </View>
      </Pressable>
    </View>
  );
}

// The Activity row measures (ActivityList.js); the card has the row radius on all sides, so the
// ripple is cut to it.
const styles = StyleSheet.create({
  card: {marginTop: 33, marginHorizontal: 16, borderRadius: radius.lg, backgroundColor: colors.surfaceCard, overflow: 'hidden'},
  row: {flexDirection: 'row', gap: 16, paddingTop: 16, paddingHorizontal: 16},
  tileSlot: {paddingBottom: 16},
  text: {flex: 1, paddingBottom: 16, gap: 4},
  titleRow: {flexDirection: 'row', justifyContent: 'space-between', gap: 8, minHeight: 24},
  title: {flex: 1, color: colors.text},
  chevron: {width: 16, height: 24, paddingTop: 2, alignItems: 'flex-end'},
  // The small system spinner (20) in the place of the chevron.
  spinner: {width: 20, height: 24, alignItems: 'flex-end', justifyContent: 'center'},
  muted: {color: colors.textSecondary, opacity: 0.8},
});
