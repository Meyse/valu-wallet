// Credential and pass card (Figma "Screens V3": Receive Credential, Receive Pass, View Credential).
// The colour, logo, photo and dates come from signed leaves (credentialFormat.js); a card without
// them gets the neutral colour and no logo.
// variant 'front': title, logo, photo (credential) or the first fields (pass), issue and expiry.
// variant 'full': every field. variant 'strip': the header only (a card under another in a stack).
// variant 'pass': an open pass (approved 2026-12-15): the large QR first, the pass number under it,
// then every other field. Expired: the QR is dimmed under the EXPIRED mark. Not verified: no QR.
// corner: the Figma sign in the bottom-right corner of a card the user can tap: 'info' (the card
// opens or shows every field) or 'close' (the full card goes back to its front). The parent owns
// the tap: the whole card is one control, the sign only shows that it is one.
import React, {useState} from 'react';
import QRCode from 'react-native-qrcode-svg';
import {Image, StyleSheet, View} from 'react-native';
import {Text, useStacked} from '../components/Text';
import Svg, {Circle, Defs, LinearGradient, Path, Rect, Stop} from 'react-native-svg';
import {fonts, radius, type} from '../theme/tokens';
import {cardFieldGroups} from './shareFields';
import {cardPalette, CARD_TEXT_DARK, PASS_QR_ECL, PASS_QR_QUIET_MODULES, passQrPayload, qrModuleCount, shortDate, shownName, shownValue} from './credentialFormat';

export const STRIP_HEIGHT = 52;

// Figma: linear-gradient(138deg, colour 33 %, end 91.5 %). The text sits on the colours that
// cardPalette checked.
const ANGLE = (138 * Math.PI) / 180;
const GRADIENT_FROM = 0.33;
const GRADIENT_TO = 0.915;

// Sized from the card's own layout: percent sizes left the gradient short of the right and bottom
// edges on Android once the card grew past its first layout. Also the card chip of a Credentials tab row.
export function CardGradient({palette, id, size}) {
  if (!size) return <View style={[StyleSheet.absoluteFill, {backgroundColor: palette.start}]} />;
  const {width, height} = size;
  // The CSS gradient line: through the centre at the angle, long enough to reach both corners.
  const dx = Math.sin(ANGLE);
  const dy = -Math.cos(ANGLE);
  const half = (Math.abs(width * dx) + Math.abs(height * dy)) / 2;
  const line = {x1: width / 2 - dx * half, y1: height / 2 - dy * half, x2: width / 2 + dx * half, y2: height / 2 + dy * half};
  return (
    <Svg style={StyleSheet.absoluteFill} width={width} height={height}>
      <Defs>
        <LinearGradient id={`${id}-fill`} gradientUnits="userSpaceOnUse" {...line}>
          <Stop offset={GRADIENT_FROM} stopColor={palette.start} />
          <Stop offset={GRADIENT_TO} stopColor={palette.end} />
        </LinearGradient>
      </Defs>
      <Rect x="0" y="0" width={width} height={height} fill={`url(#${id}-fill)`} />
    </Svg>
  );
}

// Figma info and close signs: 24 x 24, 1 px strokes in the card text colour.
function CornerSign({kind, ink}) {
  return (
    <View style={styles.sign} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden testID={`card-sign-${kind}`}>
      <Svg width={24} height={24} viewBox="0 0 24 24" fill="none">
        {kind === 'close' ? (
          <>
            <Circle cx="12" cy="12" r="10" fill="#000000" fillOpacity={0.08} />
            <Path d="M9 15L15 9M9 9L15 15" stroke={ink} strokeWidth={1.25} strokeLinecap="round" />
          </>
        ) : (
          <>
            <Path d="M12 11.6V15.6" stroke={ink} strokeWidth={1.25} strokeLinecap="round" />
            <Path d="M12 8.4L12.008 8.39" stroke={ink} strokeWidth={1.5} strokeLinecap="round" />
            <Circle cx="12" cy="12" r="8" stroke={ink} strokeWidth={1.25} />
          </>
        )}
      </Svg>
    </View>
  );
}

// The issuer mark in the Figma soft square. A white mark on transparent is drawn in the card text
// colour, so it reads on pale cards too; an opaque image (JPEG, PNG without alpha) keeps its colours. Without an image, the logo text sits in the square. The
// full card also shows the logo text next to the image (Figma "Review Credential": "DVLA").
function Logo({card, ink, full}) {
  const [broken, setBroken] = useState(false);
  const image = card.logoImage && !broken ? card.logoImage : null;
  if (!image && !card.logo) return null;
  return (
    <View style={styles.logoRow}>
      {image && full && card.logo ? <Text style={[type.labelSmall, {color: ink}]}>{card.logo}</Text> : null}
      <View style={[styles.logo, image && styles.logoSquare]}>
        {image ? (
          // Decorative: the card name says whose card it is (the logo text is read where it shows).
          <Image
            source={{uri: `data:${image.mimetype};base64,${image.base64}`}}
            style={[styles.logoImage, image.transparent && {tintColor: ink}]}
            onError={() => setBroken(true)}
            accessibilityIgnoresInvertColors
            accessibilityElementsHidden
            importantForAccessibility="no"
            testID="card-logo-image"
          />
        ) : (
          <Text style={[type.labelSmall, {color: ink}]}>{card.logo}</Text>
        )}
      </View>
    </View>
  );
}

function Field({label, value, fieldKey, wide, ink}) {
  return (
    <View style={wide ? styles.fieldWide : styles.field}>
      <Text style={[type.caption, {color: ink}]}>{label}</Text>
      <Text style={[wide ? type.label : type.bodyStrong, {color: ink}]} selectable={false}>
        {shownValue(value, fieldKey)}
      </Text>
    </View>
  );
}

function Dates({card, ink}) {
  const issued = shortDate(card.issueDate);
  const expires = shortDate(card.expiryDate);
  if (!issued && !expires) return null;
  return (
    <View style={styles.dates}>
      {issued ? (
        <Text style={[type.caption, {color: ink}]}>
          <Text style={styles.dateLabel}>Iss. </Text>
          {issued}
        </Text>
      ) : null}
      {expires ? (
        <Text style={[type.caption, {color: ink}]}>
          <Text style={styles.dateLabel}>Exp. </Text>
          {expires}
        </Text>
      ) : null}
    </View>
  );
}

function DateFields({card, ink}) {
  const issued = shortDate(card.issueDate);
  const expires = shortDate(card.expiryDate);
  if (!issued && !expires) return null;
  return (
    <View style={styles.fieldGrid}>
      {issued ? <Field label="Issued" value={issued} ink={ink} /> : null}
      {expires ? <Field label="Expires" value={expires} ink={ink} /> : null}
    </View>
  );
}

// The QR of an open pass on a white tile (a code reads only dark on light), 75 % of the card
// width. The payload is PROVISIONAL (passQrPayload). The tile is the quiet zone: 4 modules of white
// around the symbol. Expired: the tile is dimmed and "Expired" shows next to it (the card's mark can
// land below the code on a long pass). The pass number shows under the code. A value too long for
// a QR code shows a line instead (the facts stay readable).
const QR_SHARE = 0.75;
const QR_MAX = 320;
function PassCode({card, width, expired, notVerified, ink}) {
  const payload = passQrPayload(card);
  const modules = payload ? qrModuleCount(payload.value) : null;
  const [failed, setFailed] = useState(null);
  if (notVerified) {
    return (
      <Text style={[type.body, {color: ink}]} testID="pass-code-not-verified">
        ValuMe does not show a code for this pass.
      </Text>
    );
  }
  if (!payload) return null;
  if (!modules || failed === payload.value) {
    return (
      <Text style={[type.body, {color: ink}]} testID="pass-code-unavailable">
        The code of this pass cannot be shown.
      </Text>
    );
  }
  const tile = Math.min(Math.round(width * QR_SHARE), QR_MAX);
  const unit = tile / (modules + PASS_QR_QUIET_MODULES * 2);
  return (
    <View style={styles.code}>
      <View
        style={[styles.qrTile, {width: tile, height: tile}, expired && styles.qrExpired]}
        accessible
        accessibilityRole="image"
        accessibilityLabel={expired ? 'QR code of the pass, expired' : 'QR code of the pass'}
        testID="pass-code">
        <QRCode
          value={payload.value}
          size={unit * modules}
          quietZone={unit * PASS_QR_QUIET_MODULES}
          ecl={PASS_QR_ECL}
          color="#000000"
          backgroundColor="#FFFFFF"
          onError={() => setFailed(payload.value)}
        />
      </View>
      {expired ? (
        <Text style={[type.label, styles.codeText, {color: ink}]} importantForAccessibility="no" accessibilityElementsHidden testID="pass-code-expired">
          Expired
        </Text>
      ) : null}
      {payload.field ? (
        <Text style={[type.label, styles.codeText, {color: ink}]} accessibilityLabel={`${payload.field.label}: ${payload.field.value}`} testID="pass-code-number">
          {payload.field.value}
        </Text>
      ) : null}
    </View>
  );
}

// notVerified: a stored card whose data no longer matches its MMR (credentialStore.listCredentials).
// showDates: false where the screen lists the dates itself (the detail screen's rows).
// notValid: a card the wallet refused (shown on the refusal sheet with a "NOT VALID" mark).
export default function CredentialCard({
  card,
  variant = 'front',
  corner = null,
  expired = false,
  notVerified = false,
  notValid = false,
  showDates = true,
  style,
  testID,
}) {
  const isPass = card.kind === 'pass';
  const id = `card-${testID ?? card.attestationId ?? card.name}`.replace(/[^A-Za-z0-9_-]/g, '');
  const strip = variant === 'strip';
  const openPass = variant === 'pass' && isPass;
  const full = variant === 'full' || openPass;
  // An open pass shows its number under the code, not again as a field.
  const codeField = openPass && !notVerified ? passQrPayload(card)?.field : null;
  const shownFields = full ? card.fields.filter(f => f !== codeField) : isPass ? card.fields.slice(0, 4) : [];
  const label = `${shownName(card)}, ${isPass ? 'pass' : 'credential'}${notVerified ? ', not verified' : expired ? ', expired' : notValid ? ', not valid' : ''}`;
  const mark = notVerified ? 'NOT VERIFIED' : expired ? 'EXPIRED' : notValid ? 'NOT VALID' : null;
  const palette = cardPalette(card.colour);
  const {ink} = palette;
  const [size, setSize] = useState(null);
  // Large system text: the fields of an open pass take one row each (accessibility rule 6).
  const stacked = useStacked();
  const onLayout = e => {
    const {width, height} = e.nativeEvent.layout;
    setSize(s => (s && s.width === width && s.height === height ? s : {width, height}));
  };
  const photo = card.photo && (full || !isPass) ? card.photo : null;
  // A pass shows its dates as two fields (Figma "Receive Pass"); a credential as one line.
  const dateLine = showDates && !(isPass && !full);
  const footer = !strip && (dateLine || corner);
  const stamp = mark && !strip ? (
        <View style={[styles.expiredWrap, styles.markClip]} pointerEvents="none">
          <Text
            style={[styles.expired, (notVerified || (notValid && !expired)) && styles.notVerified, ink === CARD_TEXT_DARK && styles.markDark, full && styles.markBehind, full && ink === CARD_TEXT_DARK && styles.markBehindDark]}
            accessibilityLabel={notVerified ? 'Not verified' : expired ? 'Expired' : 'Not valid'}>
            {mark}
          </Text>
        </View>
  ) : null;
  return (
    <View
      onLayout={onLayout}
      style={[styles.card, strip && styles.strip, !strip && {boxShadow: `0px 10px 24px -12px ${palette.end}`}, style]}
      testID={testID}
      accessible={strip}
      accessibilityLabel={strip ? label : undefined}>
      <View style={[StyleSheet.absoluteFill, styles.clip]}>
        <CardGradient palette={palette} id={id} size={size} />
      </View>
      <View style={[StyleSheet.absoluteFill, styles.edge]} pointerEvents="none" />
      {full ? stamp : null}
      <View style={styles.header}>
        <Text style={[type.label, styles.title, {color: ink}]} numberOfLines={strip ? 1 : 2} accessibilityRole="header">
          {shownName(card)}
        </Text>
        <Logo card={card} ink={ink} full={full} />
      </View>
      {strip ? null : (
        <View style={[styles.body, full && styles.bodyFull]}>
          {openPass && size ? <PassCode card={card} width={size.width} expired={expired} notVerified={notVerified} ink={ink} /> : null}
          {photo ? (
            <Image
              source={{uri: `data:${photo.mimetype};base64,${photo.base64}`}}
              style={[styles.photo, full && styles.photoLarge]}
              accessibilityIgnoresInvertColors
              accessibilityLabel="Photo"
            />
          ) : null}
          {shownFields.length > 0 && full && !openPass ? (
            // An open credential: its fields in groups (personal data, document, technical data
            // last), with a heading per group when there is more than one.
            cardFieldGroups(shownFields).map(g => (
              <View key={g.title ?? 'fields'} style={styles.fieldList} testID={g.title ? `card-group-${g.title.split(' ')[0].toLowerCase()}` : undefined}>
                {g.title ? (
                  <Text style={[type.labelSmall, {color: ink}]} accessibilityRole="header">
                    {g.title}
                  </Text>
                ) : null}
                {g.fields.map(f => (
                  <Field key={f.key} label={f.label} value={f.value} fieldKey={f.key} wide ink={ink} />
                ))}
              </View>
            ))
          ) : shownFields.length > 0 ? (
            <View style={full && (!openPass || stacked) ? styles.fieldList : styles.fieldGrid}>
              {shownFields.map(f => (
                <Field key={f.key} label={f.label} value={f.value} fieldKey={f.key} wide={full && (!openPass || stacked)} ink={ink} />
              ))}
            </View>
          ) : null}
          {showDates && isPass && !full ? <DateFields card={card} ink={ink} /> : null}
        </View>
      )}
      {footer ? (
        <View style={styles.footer}>
          {dateLine ? <Dates card={card} ink={ink} /> : null}
          {corner ? <CornerSign kind={corner} ink={ink} /> : null}
        </View>
      ) : null}
      {full ? null : stamp}
    </View>
  );
}

const styles = StyleSheet.create({
  // Figma 2078:31530: 353 x 220, radius 12, padding 12 (16 on the left), header, body and footer
  // spread over the height. A 1 px light edge and a soft glow in the card's own colour below it.
  card: {
    borderRadius: radius.sm,
    paddingLeft: 16,
    paddingRight: 12,
    paddingVertical: 12,
    minHeight: 220,
    justifyContent: 'space-between',
    gap: 24,
  },
  clip: {borderRadius: radius.sm, overflow: 'hidden'},
  edge: {borderRadius: radius.sm, borderWidth: 1, borderColor: '#FFFFFF24'},
  // The next card covers the bottom 16 (CredentialsTab overlap): a title that wraps at a large
  // system text size stays clear of it.
  strip: {minHeight: STRIP_HEIGHT + 16, paddingBottom: 24, justifyContent: 'flex-start'},
  header: {flexDirection: 'row', alignItems: 'flex-start', gap: 8, minHeight: 32},
  title: {flex: 1},
  logoRow: {flexDirection: 'row', alignItems: 'center', gap: 8},
  logo: {
    minWidth: 32,
    minHeight: 32,
    paddingHorizontal: 4,
    borderRadius: 10.667,
    backgroundColor: '#00000014',
    alignItems: 'center',
    justifyContent: 'center',
  },
  logoSquare: {width: 32, paddingHorizontal: 0},
  // Figma emblem: 26 x 23 in the 32 x 32 square.
  logoImage: {width: 24, height: 24, resizeMode: 'contain'},
  body: {gap: 24},
  bodyFull: {flex: 1},
  // Figma photo: 80 on the card front, 124 on the full card.
  photo: {width: 80, height: 80, borderRadius: 8, overflow: 'hidden', resizeMode: 'cover'},
  photoLarge: {width: 124, height: 124},
  fieldGrid: {flexDirection: 'row', flexWrap: 'wrap', rowGap: 24},
  fieldList: {gap: 24},
  field: {width: '50%', gap: 4},
  fieldWide: {gap: 4},
  footer: {flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, minHeight: 24},
  // At a large system text size the expiry date wraps under the issue date (rule 6).
  dates: {flexShrink: 1, flexDirection: 'row', flexWrap: 'wrap', columnGap: 24, rowGap: 4},
  dateLabel: {fontFamily: fonts.semibold},
  code: {alignItems: 'center', gap: 8},
  // The QR tile: white, radius 14 (the prototype of 2026-12-15); the quiet zone is inside it.
  qrTile: {backgroundColor: '#FFFFFF', borderRadius: 14, alignItems: 'center', justifyContent: 'center', overflow: 'hidden'},
  qrExpired: {opacity: 0.28},
  codeText: {textAlign: 'center'},
  // marginStart auto: the sign stays at the trailing edge also when there are no dates.
  sign: {width: 24, height: 24, marginStart: 'auto'},
  expiredWrap: {...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center'},
  markClip: {borderRadius: radius.sm, overflow: 'hidden'},
  expired: {
    fontFamily: fonts.semibold,
    fontSize: 56,
    lineHeight: 64,
    // a11y-reason: the mark lies on the issuer's card colour, which the contrast test cannot know
    // (a person checks it); the detail rows say "Expired" in plain text too.
    color: '#FFFFFFE6',
    transform: [{rotate: '-40deg'}],
  },
  notVerified: {fontSize: 36, lineHeight: 44, transform: [{rotate: '-30deg'}]},
  // a11y-reason: the mark on a light issuer card colour (see `expired` above).
  markDark: {color: '#141414B3'},
  // An open card: the mark lies behind the fields at low strength, so every value stays readable.
  // a11y-reason: decorative mark behind text; the detail rows and the card label say "Expired".
  markBehind: {color: '#FFFFFF2E'},
  // a11y-reason: the same decorative mark on a light issuer card colour.
  markBehindDark: {color: '#14141426'},
});
