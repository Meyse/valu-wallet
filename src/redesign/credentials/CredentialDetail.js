// View one credential or pass (Figma "View Credential" 2078:28638): the full card with every field,
// the issuer, and the dates. Read from the store by its key (route param id).
import React from 'react';
import {ActivityIndicator, ScrollView, StyleSheet, Text, View} from 'react-native';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {BackButton} from '../components/Layout';
import {colors, radius, type} from '../theme/tokens';
import CredentialCard from './CredentialCard';
import {useStoredCredentials} from './useStoredCredentials';
import {useIdentityName} from './identityNames';

const longDate = date =>
  date ? date.toLocaleDateString(undefined, {year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC'}) : null;

function Row({label, value, first}) {
  return (
    <View style={[styles.row, !first && styles.rowDivider]}>
      <Text style={[type.body, styles.muted]}>{label}</Text>
      <Text style={[type.bodyStrong, styles.text, styles.value]} numberOfLines={2} ellipsizeMode="middle">
        {value}
      </Text>
    </View>
  );
}

export default function CredentialDetail({navigation, route}) {
  const insets = useSafeAreaInsets();
  const {loaded, items} = useStoredCredentials();
  const item = items.find(i => i.id === route.params?.id);
  // The issuer by its on-chain name (the i-address while the lookup runs or when it fails).
  const issuerName = useIdentityName(item?.card.issuer?.name || item?.card.issuer?.iAddress, item?.signatureData?.systemID);

  return (
    <View style={[styles.root, {paddingTop: insets.top + 12}]} testID="credential-detail">
      <View style={styles.top}>
        <BackButton onPress={() => navigation.goBack()} icon="close" label="Close" testID="credential-detail-close" ownGlass />
      </View>
      <ScrollView contentContainerStyle={[styles.content, {paddingBottom: insets.bottom + 32}]}>
        {!loaded ? <ActivityIndicator color={colors.text} /> : null}
        {loaded && !item ? <Text style={[type.body, styles.muted]}>This card is no longer in the wallet.</Text> : null}
        {item ? (
          <>
            <CredentialCard card={item.card} variant="full" showDates={false} expired={item.expired} notVerified={!item.verified} testID="credential-detail-card" />
            {!item.verified ? (
              <Text style={[type.body, styles.muted]} testID="credential-detail-not-verified">
                The data of this card does not match what the issuer signed. The wallet does not share it.
              </Text>
            ) : null}
            <View style={styles.group}>
              <Row label="Issuer" value={issuerName} first />
              {item.card.issueDate ? <Row label="Issued" value={longDate(item.card.issueDate)} /> : null}
              {item.card.expiryDate ? (
                <Row label={item.expired ? 'Expired' : 'Expires'} value={longDate(item.card.expiryDate)} />
              ) : null}
              <Row label="Type" value={item.card.kind === 'pass' ? 'Pass' : 'Credential'} />
            </View>
          </>
        ) : null}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {flex: 1, backgroundColor: colors.surface},
  top: {paddingHorizontal: 16},
  content: {paddingHorizontal: 16, paddingTop: 24, gap: 32},
  group: {borderRadius: radius.lg, backgroundColor: colors.fillSubtle, paddingHorizontal: 16},
  row: {flexDirection: 'row', justifyContent: 'space-between', gap: 16, paddingVertical: 14},
  rowDivider: {borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border},
  value: {flexShrink: 1, textAlign: 'right'},
  text: {color: colors.text},
  muted: {color: colors.textSecondary},
});
