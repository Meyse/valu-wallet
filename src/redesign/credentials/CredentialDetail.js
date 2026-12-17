// View one credential or pass (Figma "View Credential" 2078:28638): one card per sheet (no pager).
// A credential: the full card with every field. A pass (approved 2026-12-15): the large QR first,
// then the pass facts (CredentialCard variant 'pass'). Then the issuer and the dates. iOS shows no
// sheet title (the card names itself); Android shows "Pass" or "Credential" next to the X. A system sheet from the bottom (HomeShell credentialSheets), like the other credential sheets. Read from the store by its key (route param id).
import React from 'react';
import {ActivityIndicator, StyleSheet, View} from 'react-native';
import {Text} from '../components/Text';
import SheetScreen from './SheetScreen';
import {colors, radius, type} from '../theme/tokens';
import CredentialCard from './CredentialCard';
import {useStoredCredentials} from './useStoredCredentials';
import {useIdentityName} from './identityNames';
import {isExpired, shownName} from './credentialFormat';
import {useExpiryClock} from './useExpiryClock';

const longDate = date =>
  date ? date.toLocaleDateString(undefined, {year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC'}) : null;

// An identity name wraps at its dots, not inside a word ("verification.VRSCTEST@"): a zero-width
// space after each dot is a break opportunity. Screen readers get the plain name.
const breakAtDots = name => (typeof name === 'string' ? name.replace(/\./g, '.\u200B') : name);

function Row({label, value, first, dots}) {
  return (
    <View style={[styles.row, !first && styles.rowDivider]}>
      <Text style={[type.body, styles.muted]}>{label}</Text>
      <Text style={[type.bodyStrong, styles.text, styles.value]} numberOfLines={2} ellipsizeMode="middle" accessibilityLabel={dots ? value : undefined}>
        {dots ? breakAtDots(value) : value}
      </Text>
    </View>
  );
}

export default function CredentialDetail({navigation, route}) {
  const {loaded, items} = useStoredCredentials();
  const stored = items.find(i => i.id === route.params?.id);
  // A pass that expires while the sheet is open dims its code and shows the mark then.
  const now = useExpiryClock([stored?.card.expiryDate?.getTime()]);
  const item = stored && !stored.expired && isExpired(stored.card, now) ? {...stored, expired: true} : stored;
  // The issuer by its on-chain name (the i-address while the lookup runs or when it fails).
  const issuerName = useIdentityName(item?.card.issuer?.name || item?.card.issuer?.iAddress, item?.signatureData?.systemID);

  return (
    <SheetScreen title={item?.card.kind === 'pass' ? 'Pass' : 'Credential'} iosTitle={false} onClose={() => navigation.goBack()} testID="credential-detail">
      {!loaded ? <ActivityIndicator color={colors.text} /> : null}
      {loaded && !item ? <Text style={[type.body, styles.muted]}>This card is no longer in this profile.</Text> : null}
      {item ? (
        <>
          <CredentialCard card={item.card} variant={item.card.kind === 'pass' ? 'pass' : 'full'} showDates={false} expired={item.expired} notVerified={!item.verified} testID="credential-detail-card" />
          {!item.verified ? (
            <Text style={[type.body, styles.muted]} testID="credential-detail-not-verified">
              The data of this card does not match what the issuer signed. ValuMe does not share it.
            </Text>
          ) : null}
          <View style={styles.group}>
            <Row label="Issuer" value={issuerName} first dots />
            {item.card.issueDate ? <Row label="Issued" value={longDate(item.card.issueDate)} /> : null}
            {item.card.expiryDate ? <Row label={item.expired ? 'Expired' : 'Expires'} value={longDate(item.card.expiryDate)} /> : null}
            <Row label="Type" value={item.card.kind === 'pass' ? 'Pass' : 'Credential'} />
            {/* A card shown under a plain name (the identity credential) keeps its signed name here. */}
            {shownName(item.card) !== item.card.name ? <Row label="Name" value={item.card.name} /> : null}
          </View>
        </>
      ) : null}
    </SheetScreen>
  );
}

const styles = StyleSheet.create({
  group: {borderRadius: radius.lg, backgroundColor: colors.fillSubtle, paddingHorizontal: 16},
  row: {flexDirection: 'row', justifyContent: 'space-between', gap: 16, paddingVertical: 14},
  rowDivider: {borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border},
  value: {flexShrink: 1, textAlign: 'right'},
  text: {color: colors.text},
  muted: {color: colors.textSecondary},
});
