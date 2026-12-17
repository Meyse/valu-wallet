// Home parts of the credential flows (Figma "Home"): the open requests of this session as cards
// (issuer, what it is, time, Dismiss and See more), the "Requests & Credentials" empty state, and
// the activity rows of accepted credentials and passes.
import React, {useState} from 'react';
import {Image, StyleSheet, View} from 'react-native';
import {Text} from '../components/Text';
import {SvgXml} from 'react-native-svg';
import ValuButton from '../components/ValuButton';
import {colors, radius, type} from '../theme/tokens';
import {timeAgo} from '../state/welcomeState';
import {closeRequest, useOpenRequests, useSharedActivity} from './credentialRequests';
import {useStoredCredentials} from './useStoredCredentials';
import {cardTextColour, NEUTRAL_CARD_COLOUR} from './credentialFormat';
import {HOME_SVG} from '../home/homeArt';

// The two buttons are 40 high (design): 4 above and below reach 48 (accessibility rule 4). Not to
// the sides: the buttons are 8 apart.
const BUTTON_SLOP = {top: 4, bottom: 4};

const KIND_TAG = {offer: 'Credential', pass: 'Pass', credential: 'Credential', share: 'Request'};

// Variant of "See more" (DESIGN.md, Primary button: one filled button per view, and a full screen has
// no blue button). Home is a full screen: "See more" is the white primary button only when it is the
// one filled button on Home (one request card, no card above with its own button: backup or welcome).
// Otherwise it is the dark quiet button, as Dismiss next to it.
export const seeMoreVariant = ({requestCount, otherFilledButton}) =>
  requestCount === 1 && !otherFilledButton ? 'primary' : 'subtle';

// 40 x 40 tile in the card colour with the issuer mark (Figma Home "Activity") or else the logo
// text; dark or light, whichever reads better on that colour.
export function CredentialTile({colour = NEUTRAL_CARD_COLOUR, logo, logoImage, title}) {
  const ink = cardTextColour(colour);
  // An image the system cannot decode (for example a truncated PNG) shows the logo text, as the card does.
  // The state names the failed source, so a reused tile with a new source tries the new image.
  const uri = logoImage ? `data:${logoImage.mimetype};base64,${logoImage.base64}` : null;
  const [brokenUri, setBrokenUri] = useState(null);
  const broken = brokenUri === uri;
  return (
    <View style={[styles.tile, {backgroundColor: colour}]}>
      {logoImage && !broken ? (
        // Decorative: the row title names the card.
        <Image
          source={{uri}}
          style={[styles.tileImage, logoImage.transparent && {tintColor: ink}]}
          onError={() => setBrokenUri(uri)}
          accessibilityIgnoresInvertColors
          accessibilityElementsHidden
          importantForAccessibility="no"
        />
      ) : (
        <Text style={[type.labelSmall, {color: ink}]}>{logo || (title || '').charAt(0).toUpperCase()}</Text>
      )}
    </View>
  );
}

// A short test id of a request: a hash of its whole text (two requests can end with the same bytes).
export const requestTestId = hex => {
  let h = 0;
  for (let i = 0; i < hex.length; i++) h = (Math.imul(h, 31) + hex.charCodeAt(i)) >>> 0;
  return `home-request-${h.toString(16).padStart(8, '0')}`;
};

function RequestCard({item, onOpen, seeMore}) {
  const tag = KIND_TAG[item.kind] ?? 'Request';
  return (
    <View style={styles.card} testID={requestTestId(item.hex)}>
      <View style={styles.cardRow}>
        <CredentialTile logo={(item.title || '').charAt(0).toUpperCase()} />
        <View style={styles.cardText}>
          <View style={styles.titleRow}>
            <Text style={[type.label, styles.text, styles.flex]} numberOfLines={1} ellipsizeMode="middle">
              {item.title}
            </Text>
            <Text style={[type.caption, {color: item.kind === 'share' ? colors.androidActive : colors.highlight}]}>{tag}</Text>
          </View>
          {item.body ? (
            <Text style={[type.caption, styles.muted]} numberOfLines={2}>
              {item.body}
            </Text>
          ) : null}
          <Text style={[type.caption, styles.muted]}>{timeAgo(item.receivedAt)}</Text>
        </View>
      </View>
      <View style={styles.buttons}>
        <ValuButton label="Dismiss" variant="subtle" onPress={() => closeRequest(item.hex)} style={styles.button} hitSlop={BUTTON_SLOP} testID="home-request-dismiss" />
        <ValuButton label="See more" variant={seeMore} onPress={() => onOpen(item)} style={styles.button} hitSlop={BUTTON_SLOP} testID="home-request-open" />
      </View>
    </View>
  );
}

// Open requests, or the empty state when there are none. showEmpty: no other card is on Home, so
// this area has the Figma height (header to "Activity") and Activity stays in place when a request
// card takes the place of the empty state. otherFilledButton: Home shows another filled button (the
// backup or welcome card), so "See more" is the quiet button.
export function HomeRequests({navigation, showEmpty, otherFilledButton = false}) {
  // Only checked requests: the sheet names them (issuer or requester, and the item) once the check
  // has passed. A request still being checked or refused has no title and is not shown.
  const requests = useOpenRequests().filter(r => r.title);
  const open = item => navigation.navigate(item.route, {requestHex: item.hex});
  if (requests.length === 0) {
    return showEmpty ? (
      <View style={[styles.area, styles.empty]} testID="home-requests-empty">
        <SvgXml xml={HOME_SVG.requestsHero} />
        <Text style={[type.titleSmall, styles.muted, styles.center]} accessibilityRole="header">
          Requests & Credentials
        </Text>
        <Text style={[type.body, styles.muted, styles.center]}>
          All new requests, credentials & Passes will appear here for you to approve or deny.
        </Text>
      </View>
    ) : null;
  }
  return (
    <View style={[styles.list, showEmpty && styles.area]} testID="home-requests">
      {requests.map(item => (
        <RequestCard key={item.hex} item={item} onOpen={open} seeMore={seeMoreVariant({requestCount: requests.length, otherFilledButton})} />
      ))}
    </View>
  );
}

// Activity rows for accepted credentials and passes, and for shares answered in this session. `loaded`: the stored items of the
// current store text were read and decrypted without an error (before that, an empty list does not
// mean "none").
export function useCredentialActivity() {
  const {items, loaded, current, error} = useStoredCredentials();
  const sharedRows = useSharedActivity().map(s => ({
    key: s.key,
    at: s.at,
    title: s.title,
    body: s.signedOnly ? 'Signed' : s.itemName ? `You shared your ${s.itemName}` : 'Shared',
    tile: {logo: s.title.charAt(0).toUpperCase()},
  }));
  const rows = items
    .filter(i => i.receivedAt != null)
    .map(i => ({
      key: `credential-${i.id}`,
      id: i.id,
      at: i.receivedAt,
      title: i.card.name,
      body: i.card.kind === 'pass' ? 'Pass Accepted' : 'You accepted a credential',
      // Data that fails its integrity check is not issuer-branded: the neutral tile, no issuer colour or logo image.
      tile: i.verified
        ? {colour: i.card.colour, logo: i.card.logo, logoImage: i.card.logoImage, title: i.card.name}
        : {logo: (i.card.name || '').charAt(0).toUpperCase()},
    }))
    .concat(sharedRows);
  // count: every stored item, also one without a time (it has no activity row but is real content), and each Shared row.
  return {rows, count: items.length + sharedRows.length, loaded: loaded && current && !error};
}

const styles = StyleSheet.create({
  flex: {flex: 1},
  text: {color: colors.text},
  muted: {color: colors.textSecondary},
  center: {textAlign: 'center'},
  tile: {width: 40, height: 40, borderRadius: 10, alignItems: 'center', justifyContent: 'center'},
  tileImage: {width: 28, height: 28, resizeMode: 'contain'},
  list: {paddingHorizontal: 16, gap: 12, marginTop: 24},
  card: {padding: 16, gap: 20, borderRadius: radius.lg, backgroundColor: colors.surfaceCard, borderWidth: 1, borderColor: colors.border},
  cardRow: {flexDirection: 'row', gap: 12},
  cardText: {flex: 1, gap: 2},
  titleRow: {flexDirection: 'row', alignItems: 'center', gap: 8},
  buttons: {flexDirection: 'row', gap: 8},
  button: {flex: 1, minHeight: 40, borderRadius: 20},
  // Figma Home 2078:34913: header bottom at 111, "Activity" at 486, with 32 above it in HomeScreen.
  // At least that height; on a taller phone the area grows (HomeScreen middle) and Activity stays at
  // the bottom (Screens V4 Home, Max 2026-12-16).
  area: {minHeight: 343},
  // Text column 323 wide on 393. Centred in the area between the header and Activity.
  empty: {flexGrow: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 35, gap: 16},
});
