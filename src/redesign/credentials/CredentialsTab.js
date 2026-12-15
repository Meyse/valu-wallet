// Credentials tab (Figma "View Credential" 2078:28487): "My Credentials" and "My Passes" as stacked
// cards from the encrypted attestation store. Every card but the last of a stack shows only its
// header; the newest is the open front card. A tap opens the detail. Expired cards carry the EXPIRED mark.
import React from 'react';
import {ActivityIndicator, Pressable, ScrollView, StyleSheet, View} from 'react-native';
import {Text} from '../components/Text';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import ValuButton from '../components/ValuButton';
import {colors, type} from '../theme/tokens';
import CredentialCard from './CredentialCard';
import {useStoredCredentials} from './useStoredCredentials';
import {TAB_BAR_CLEARANCE} from '../home/tabBarMetrics';

function Stack({items, onOpen, testID}) {
  return (
    <View testID={testID}>
      {items.map((item, i) => {
        const last = i === items.length - 1;
        return (
          <Pressable
            key={item.id}
            onPress={() => onOpen(item)}
            accessibilityRole="button"
            accessibilityLabel={`${item.card.name}${!item.verified ? ', not verified' : item.expired ? ', expired' : ''}`}
            accessibilityHint="Opens the card"
            style={({pressed}) => [i > 0 && styles.overlap, pressed && styles.pressed]}>
            <CredentialCard card={item.card} variant={last ? 'front' : 'strip'} corner={last ? 'info' : null} expired={item.expired} notVerified={!item.verified} testID={`credential-${item.id.slice(0, 8)}`} />
          </Pressable>
        );
      })}
    </View>
  );
}

export default function CredentialsTab({navigation}) {
  const insets = useSafeAreaInsets();
  const {loaded, items, error} = useStoredCredentials();
  const credentials = items.filter(i => i.card.kind !== 'pass');
  const passes = items.filter(i => i.card.kind === 'pass');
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
        {credentials.length > 0 ? (
          <View style={styles.section}>
            <Text style={[type.titleSmall, styles.text]} accessibilityRole="header">
              My Credentials
            </Text>
            <Stack items={[...credentials].reverse()} onOpen={open} testID="credentials-list" />
          </View>
        ) : null}
        {passes.length > 0 ? (
          <View style={styles.section}>
            <Text style={[type.titleSmall, styles.text]} accessibilityRole="header">
              My Passes
            </Text>
            <Stack items={[...passes].reverse()} onOpen={open} testID="passes-list" />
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
});


