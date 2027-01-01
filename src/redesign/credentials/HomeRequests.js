// Home parts of the credential flows (Figma "Home"): the open requests of this session as rows of
// one card (issuer tile, name, issuer and time, tag, close mark; Max 2026-12-17), the "Requests &
// Credentials" empty state, and the activity rows of accepted credentials and passes.
import React, {useState} from 'react';
import {Image, Pressable, View} from 'react-native';
import {Text, useStacked} from '../components/Text';
import {SvgXml} from 'react-native-svg';
import Icon from '../components/Icon';
import Sheet from '../components/Sheet';
import {pressedStyle, rippleClip, useRipples} from '../components/press';
import {radius, type} from '../theme/tokens';
import {themedStyles, useColors} from '../theme/theme';
import {timeAgo} from '../state/welcomeState';
import {stopConnect, useConnectRows} from '../requests/connectRows';
import {closeRequest, useOpenRequests, useSharedActivity} from './credentialRequests';
import {useStoredCredentials} from './useStoredCredentials';
import {isAutoStored} from './credentialStore';
import {cardTextColour, NEUTRAL_CARD_COLOUR} from './credentialFormat';
import {breakAtDots} from './breakableId';
import {rowCloseLabel} from './rowClose';
import {HOME_SVG} from '../home/homeArt';
import {themedSvg} from '../theme/themedSvg';

const KIND_TAG = {offer: 'Credential', pass: 'Pass', credential: 'Credential'};

// The trailing close mark: the mark of the Home rows (home/IdentityRow.js), 20, in the status line
// colour with a 2 stroke.
const CLOSE_ICON = 20;

// One open request as a Home row (Max, 2026-12-17: no buttons on the card). An offer (credential or
// pass): the item's name ("HumanPass") as the title, the issuer and the time on the line under it. A
// request (a share, a sign-in, a payment): the requester as the title, what it asks and the time under it. `label`: the one
// screen reader element of the row (name, kind, issuer or ask, time).
export function requestRowFor(item, now = Date.now()) {
  const tag = KIND_TAG[item?.kind] ?? 'Request';
  const share = item?.kind != null && !KIND_TAG[item.kind];
  const title = share ? item.title : item?.body || item?.title || '';
  const from = share ? item.body : item?.body && item.title !== item.body ? item.title : null;
  const when = item?.receivedAt != null ? timeAgo(item.receivedAt, now) : null;
  const line = [from, when].filter(Boolean).join(' · ');
  const label = [title, share ? 'request' : `${tag.toLowerCase()} from ${from || 'an issuer'}`, share && from ? from : null, when].filter(Boolean).join(', ');
  return {title, line, tag, share, label};
}

// 40 x 40 tile in the card colour with the issuer mark (Figma Home "Activity") or else the logo
// text; dark or light, whichever reads better on that colour.
export function CredentialTile({colour = NEUTRAL_CARD_COLOUR, logo, logoImage, title}) {
  const styles = useStyles();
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

// One request row in the form of the Home rows (home/IdentityRow.js: 40 tile, title 16 / 19 / 600,
// one status line, one trailing slot centred in the row, its centre 28 from the card edge). A tap on
// the row opens the sheet; the close mark is a button of its own (48 touch area) that dismisses the
// request, as "Dismiss" did.
// onClose null: no close mark (an approval on its way cannot stop).
function RequestRow({item, onOpen, onClose, closeLabel, first}) {
  const colors = useColors();
  const {RIPPLE, RIPPLE_ICON} = useRipples();
  const styles = useStyles();
  const row = requestRowFor(item);
  const id = item.hex ? requestTestId(item.hex) : `home-connect-${item.jobId.slice(0, 8)}`;
  // Large system text (130 % and up): the tag goes under the title, so the title keeps the width.
  const stacked = useStacked();
  const tag = <Text style={[type.caption, {color: row.share ? colors.androidActive : colors.highlight}]}>{row.tag}</Text>;
  return (
    <View testID={id}>
      {first ? null : <View style={styles.rowDivider} />}
      <Pressable
        onPress={() => onOpen(item)}
        accessibilityRole="button"
        accessibilityLabel={row.label}
        accessibilityHint="Opens details"
        android_ripple={RIPPLE}
        testID="home-request-open"
        style={({pressed}) => [rippleClip, styles.row, pressedStyle(pressed, {opacity: 0.7})]}>
        <CredentialTile logo={(item.title || '').charAt(0).toUpperCase()} />
        <View style={styles.rowText}>
          <View style={styles.titleRow}>
            {/* The name of a requester: one line, cut at its end; the sheet shows it in full. With larger text it wraps, at
                its dots. The name of an item and the line under it always wrap. */}
            <Text style={[type.label, styles.text, styles.flex]} numberOfLines={row.share ? 1 : undefined} ellipsizeMode="tail">
              {row.share ? breakAtDots(row.title) : row.title}
            </Text>
            {stacked ? null : tag}
          </View>
          {stacked ? tag : null}
          {row.line ? <Text style={[type.bodySmall, styles.lineText]}>{row.line}</Text> : null}
        </View>
        <View style={styles.trail} />
      </Pressable>
      {onClose ? (
        <Pressable
          onPress={onClose}
          accessibilityRole="button"
          accessibilityLabel={closeLabel ?? rowCloseLabel({title: row.title})}
          android_ripple={RIPPLE_ICON}
          testID="home-request-dismiss"
          style={({pressed}) => [styles.close, pressedStyle(pressed, {opacity: 0.7})]}>
          <Icon name="close" size={CLOSE_ICON} color={colors.trail} />
        </Pressable>
      ) : null}
    </View>
  );
}

// Open requests, or the empty state when there are none. showEmpty: no other card is on Home, so
// this area has the Figma height (header to "Activity") and Activity stays in place when the
// request card takes the place of the empty state. below: a Home row or card is above this one (the
// card then sits 12 under it, as the second of two rows).
export function HomeRequests({navigation, showEmpty, below = false}) {
  const colors = useColors();
  const styles = useStyles();
  // Only checked requests: the sheet names them (issuer or requester, and the item) once the check
  // has passed. A request still being checked or refused has no title and is not shown.
  const requests = useOpenRequests().filter(r => r.title);
  const connects = useConnectRows();
  // A connect request, while Home asks before its close mark cancels it: {jobId, title, body, button, busy, failed}.
  const [asking, setAsking] = useState(null);
  const stop = async item => {
    setAsking(a => (a ? {...a, busy: true, failed: false} : a));
    try {
      await stopConnect(item.jobId);
      setAsking(null);
    } catch (e) {
      setAsking({...item, busy: false, failed: true});
    }
  };
  const open = item => navigation.navigate(item.route, {requestHex: item.hex, ...(item.link ? {link: item.link} : null), ...(item.skipBackup ? {skipBackup: true} : null)});
  if (requests.length === 0 && connects.length === 0) {
    return showEmpty ? (
      <View style={[styles.area, styles.empty]} testID="home-requests-empty">
        <SvgXml xml={themedSvg(HOME_SVG.requestsHero, colors)} />
        <Text style={[type.titleSmall, styles.muted, styles.center]} accessibilityRole="header">
          Requests & Credentials
        </Text>
        <Text style={[type.body, styles.muted, styles.center]}>
          All new requests, credentials & Passes will appear here for you to approve or deny.
        </Text>
      </View>
    ) : null;
  }
  // Several open requests: rows of one card, a 1 px line between them, the newest first, whatever their kind.
  const rows = [...requests, ...connects].sort((a, b) => (b.receivedAt ?? 0) - (a.receivedAt ?? 0));
  return (
    <>
      <View style={[styles.card, below && styles.cardBelow]} testID="home-requests">
        {rows.map((item, index) =>
          item.hex ? (
            <RequestRow key={item.hex} item={item} onOpen={open} onClose={() => closeRequest(item.hex)} first={index === 0} />
          ) : (
            <RequestRow
              key={item.key}
              item={item}
              onOpen={() => item.open(navigation)}
              onClose={item.close ? () => setAsking({jobId: item.jobId, ...item.close}) : null}
              closeLabel={`${item.close?.button}, ${item.title}`}
              first={index === 0}
            />
          ),
        )}
      </View>
      <Sheet
        visible={!!asking}
        onClose={() => !asking?.busy && setAsking(null)}
        swipe={!asking?.busy}
        holdsAction
        icon={<Icon name="shieldAlertYellow" />}
        title={asking?.failed ? 'This did not work' : asking?.title ?? ''}
        body={asking?.failed ? 'Nothing changed: the request is still open. Try again.' : asking?.body}
        testID="home-connect-close"
        buttons={[
          {label: asking?.failed ? 'Try again' : asking?.button ?? '', variant: 'accent', onPress: () => stop(asking), loading: asking?.busy, testID: 'home-connect-close-confirm'},
          {label: 'Not now', onPress: () => setAsking(null), disabled: asking?.busy, testID: 'home-connect-close-cancel'},
        ]}
      />
    </>
  );
}

// Activity rows for accepted credentials and passes, and for requests answered (shares, sign-ins). `loaded`: the stored items of the
// current store text were read and decrypted without an error (before that, an empty list does not
// mean "none").
export function useCredentialActivity() {
  const {items, loaded, current, error} = useStoredCredentials();
  const sharedRows = useSharedActivity().map(s => ({
    key: s.key,
    at: s.at,
    title: s.title,
    body: s.line ? s.line : s.signedOnly ? 'Signed' : s.itemName ? `You shared your ${s.itemName}` : 'Shared',
    tile: {logo: s.title.charAt(0).toUpperCase()},
  }));
  const rows = items
    .filter(i => i.receivedAt != null)
    .map(i => ({
      key: `credential-${i.id}`,
      id: i.id,
      at: i.receivedAt,
      title: i.card.name,
      // A pass Home stored by itself (the HumanPass, no Accept): "Pass received" (Max, 2026-12-18).
      body: i.card.kind === 'pass' ? (isAutoStored(i.entry) ? 'Pass received' : 'Pass Accepted') : 'You accepted a credential',
      // Data that fails its integrity check is not issuer-branded: the neutral tile, no issuer colour or logo image.
      tile: i.verified
        ? {colour: i.card.colour, logo: i.card.logo, logoImage: i.card.logoImage, title: i.card.name}
        : {logo: (i.card.name || '').charAt(0).toUpperCase()},
    }))
    .concat(sharedRows);
  // count: every stored item, also one without a time (it has no activity row but is real content), and each Shared row.
  return {rows, count: items.length + sharedRows.length, loaded: loaded && current && !error};
}

const useStyles = themedStyles(colors => ({
  flex: {flex: 1},
  text: {color: colors.text},
  muted: {color: colors.textSecondary},
  center: {textAlign: 'center'},
  tile: {width: 40, height: 40, borderRadius: 10, alignItems: 'center', justifyContent: 'center'},
  tileImage: {width: 28, height: 28, resizeMode: 'contain'},
  // The card of the Home rows (home/IdentityRow.js): 33 under the header, 12 under a row above.
  card: {marginTop: 33, marginHorizontal: 16, borderRadius: radius.lg, backgroundColor: colors.surfaceCard, overflow: 'hidden'},
  cardBelow: {marginTop: 12},
  row: {flexDirection: 'row', alignItems: 'center', gap: 16, padding: 16},
  rowText: {flex: 1, gap: 4},
  titleRow: {flexDirection: 'row', alignItems: 'flex-start', gap: 8},
  // The status line colour of the Home rows (textSecondary at 80 %).
  lineText: {color: colors.textSecondary, opacity: 0.8},
  // The 1 px line between two rows, as in the Activity list: under the text column (16 + 40 + 16
  // from the left), to the card's inner edge.
  rowDivider: {height: 1, marginLeft: 72, marginRight: 16, backgroundColor: colors.borderSubtle},
  // The empty trailing slot: 24 wide at 16 from the edge (centre 28); the close button covers it.
  trail: {width: 24},
  close: {position: 'absolute', top: 0, bottom: 0, right: 4, width: 48, alignItems: 'center', justifyContent: 'center'},
  // Figma Home 2078:34913: header bottom at 111, "Activity" at 486, with 32 above it in HomeScreen.
  // At least that height; on a taller phone the area grows (HomeScreen middle) and Activity stays at
  // the bottom (Screens V4 Home, Max 2026-12-16).
  area: {minHeight: 343},
  // Text column 323 wide on 393. Centred in the area between the header and Activity.
  empty: {flexGrow: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 35, gap: 16},
}));
