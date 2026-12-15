// Credentials tab (Figma "View Credential" 2078:28487; order and Expired row approved by Max
// 2026-12-15): "My Passes" first, then "My Credentials", as stacked cards from the encrypted
// attestation store. Every card but the last of a stack shows only its header; the newest is the
// open front card. A tap opens that one card in the system sheet (RedesignCredentialDetail).
// Expired passes leave the stack: one "Expired" row with their count at the end of the Passes
// section; a tap expands it in place and lists them (credentialSections.js). Expired credentials
// stay in their stack with the EXPIRED mark.
import React, {useState} from 'react';
import {ActivityIndicator, Pressable, ScrollView, StyleSheet, View} from 'react-native';
import {SvgXml} from 'react-native-svg';
import {Text} from '../components/Text';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import ValuButton from '../components/ValuButton';
import {RIPPLE, pressedStyle, rippleClip} from '../components/press';
import {colors, radius, type} from '../theme/tokens';
import {HOME_SVG} from '../home/homeArt';
import CredentialCard from './CredentialCard';
import {CredentialTile} from './HomeRequests';
import {credentialSections} from './credentialSections';
import {shortDate} from './credentialFormat';
import {useStoredCredentials} from './useStoredCredentials';
import {useExpiryClock} from './useExpiryClock';
import {TAB_BAR_CLEARANCE} from '../home/tabBarMetrics';

const cardLabel = item => `${item.card.name}${!item.verified ? ', not verified' : item.expired ? ', expired' : ''}`;

function Stack({items, onOpen, testID}) {
  return (
    <View testID={testID}>
      {items.map((item, i) => {
        const last = i === items.length - 1;
        return (
          // DESIGN.md "Press feedback": the credential cards keep their own press look (no ripple).
          <Pressable
            key={item.id}
            onPress={() => onOpen(item)}
            accessibilityRole="button"
            accessibilityLabel={cardLabel(item)}
            accessibilityHint="Opens the card"
            style={({pressed}) => [i > 0 && styles.overlap, pressed && styles.pressed]}>
            <CredentialCard card={item.card} variant={last ? 'front' : 'strip'} corner={last ? 'info' : null} expired={item.expired} notVerified={!item.verified} testID={`credential-${item.id.slice(0, 8)}`} />
          </Pressable>
        );
      })}
    </View>
  );
}

// Decorative clock of the Expired row (the word "Expired" says it).
const CLOCK =
  '<svg width="24" height="24" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg">' +
  '<circle cx="12" cy="12" r="9" fill="none" stroke="#EBEBEB" stroke-width="1.6"/>' +
  '<path d="M12 7V12L15 14" fill="none" stroke="#EBEBEB" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>' +
  '</svg>';

const expiredLine = card => (card.expiryUnreadable || !card.expiryDate ? 'Expired' : `Expired ${shortDate(card.expiryDate)}`);

// One row in the Activity row form (ActivityList): "Expired", the count, a chevron that points down
// when open. Open: one row per expired pass under it, each opens its card.
function ExpiredPasses({items, onOpen}) {
  const [open, setOpen] = useState(false);
  return (
    <View style={styles.group} testID="passes-expired">
      <Pressable
        onPress={() => setOpen(o => !o)}
        accessibilityRole="button"
        accessibilityLabel={`Expired passes, ${items.length}`}
        accessibilityState={{expanded: open}}
        testID="passes-expired-toggle"
        android_ripple={RIPPLE}
        style={({pressed}) => [rippleClip, styles.row, pressedStyle(pressed, styles.rowPressed)]}>
        <View style={styles.rowIcon}>
          <SvgXml xml={CLOCK} width={24} height={24} />
        </View>
        <View style={[styles.rowText, open && styles.line]}>
          <Text style={[type.label, styles.rowTitle]}>Expired</Text>
          <Text style={[type.body, styles.muted]}>{items.length}</Text>
          <View style={[styles.chevron, open && styles.chevronOpen]}>
            <SvgXml xml={HOME_SVG.rowChevron} />
          </View>
        </View>
      </Pressable>
      {open
        ? items.map((item, i) => (
            <Pressable
              key={item.id}
              onPress={() => onOpen(item)}
              accessibilityRole="button"
              accessibilityLabel={`${item.card.name}, ${expiredLine(item.card)}${!item.verified ? ', not verified' : ''}`}
              accessibilityHint="Opens the card"
              testID={`passes-expired-${item.id.slice(0, 8)}`}
              android_ripple={RIPPLE}
              style={({pressed}) => [rippleClip, styles.row, pressedStyle(pressed, styles.rowPressed)]}>
              <View style={styles.rowIcon}>
                <CredentialTile colour={item.card.colour} logo={item.card.logo} logoImage={item.card.logoImage} title={item.card.name} />
              </View>
              <View style={[styles.rowText, i < items.length - 1 && styles.line]}>
                <View style={styles.rowLabel}>
                  <Text style={[type.label, styles.text]} numberOfLines={1}>
                    {item.card.name}
                  </Text>
                  <Text style={[type.bodySmall, styles.muted]}>{expiredLine(item.card)}</Text>
                </View>
                <View style={styles.chevron}>
                  <SvgXml xml={HOME_SVG.rowChevron} />
                </View>
              </View>
            </Pressable>
          ))
        : null}
    </View>
  );
}

export default function CredentialsTab({navigation}) {
  const insets = useSafeAreaInsets();
  const {loaded, items, error} = useStoredCredentials();
  // A pass that expires while the tab is open moves to the Expired row then.
  const now = useExpiryClock(items.map(i => i.card.expiryDate?.getTime()));
  const {passes, expiredPasses, credentials} = credentialSections(items, now);
  const open = item => navigation.navigate('RedesignCredentialDetail', {id: item.id});
  const scan = () => navigation.navigate('RedesignScanRequest');

  return (
    <View style={styles.root}>
      <ScrollView
        style={styles.root}
        contentContainerStyle={[styles.content, {paddingTop: insets.top + 24, paddingBottom: TAB_BAR_CLEARANCE + insets.bottom + 48}]}
        testID="credentials-tab">
        {!loaded ? <ActivityIndicator color={colors.text} /> : null}
        {loaded && error ? (
          <Text style={[type.body, styles.muted]}>The wallet could not read your credentials. Lock and open the profile, then try again.</Text>
        ) : null}
        {loaded && !error && items.length === 0 ? (
          <View style={styles.empty} testID="credentials-empty">
            <Text style={[type.title, styles.text]} accessibilityRole="header">
              No credentials yet
            </Text>
            <Text style={[type.body, styles.muted]}>Scan the QR code of an issuer to add a credential or a pass.</Text>
            <ValuButton label="Scan QR code" variant="accent" onPress={scan} testID="credentials-scan" />
          </View>
        ) : null}
        {passes.length > 0 || expiredPasses.length > 0 ? (
          <View style={styles.section}>
            <Text style={[type.titleSmall, styles.text]} accessibilityRole="header">
              My Passes
            </Text>
            {passes.length > 0 ? <Stack items={[...passes].reverse()} onOpen={open} testID="passes-list" /> : null}
            {expiredPasses.length > 0 ? <ExpiredPasses items={expiredPasses} onOpen={open} /> : null}
          </View>
        ) : null}
        {credentials.length > 0 ? (
          <View style={styles.section}>
            <Text style={[type.titleSmall, styles.text]} accessibilityRole="header">
              My Credentials
            </Text>
            <Stack items={[...credentials].reverse()} onOpen={open} testID="credentials-list" />
          </View>
        ) : null}
      </ScrollView>
      {/* The cards scroll under the status bar: a backdrop keeps the clock readable. */}
      <View pointerEvents="none" style={[styles.statusBackdrop, {height: insets.top}]} />
    </View>
  );
}

const styles = StyleSheet.create({
  root: {flex: 1, backgroundColor: colors.surface},
  statusBackdrop: {position: 'absolute', top: 0, left: 0, right: 0, backgroundColor: colors.surface},
  content: {paddingHorizontal: 16, gap: 40},
  section: {gap: 16},
  overlap: {marginTop: -16},
  pressed: {opacity: 0.85},
  text: {color: colors.text},
  muted: {color: colors.textSecondary},
  empty: {gap: 16, paddingTop: 40},
  // The Activity card form (ActivityList): one card, rows with a line under the text.
  group: {borderRadius: radius.lg, backgroundColor: colors.fillSubtle, paddingHorizontal: 16, overflow: 'hidden'},
  row: {flexDirection: 'row', gap: 16, marginHorizontal: -16, paddingHorizontal: 16, minHeight: 56},
  rowPressed: {backgroundColor: colors.fillSubtle},
  rowIcon: {justifyContent: 'center', paddingVertical: 12},
  rowText: {flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 12},
  rowTitle: {flex: 1, color: colors.text},
  rowLabel: {flex: 1, gap: 2},
  line: {borderBottomWidth: 1, borderBottomColor: colors.borderSubtle},
  chevron: {width: 20, height: 20},
  chevronOpen: {transform: [{rotate: '90deg'}]},
});
