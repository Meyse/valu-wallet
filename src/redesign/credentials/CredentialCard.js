// Credential and pass card (Figma "Screens V3": Receive Credential, Receive Pass, View Credential).
// The colour, logo, photo and dates come from signed leaves (credentialFormat.js); a card without
// them gets the neutral colour and no logo.
// variant 'front': title, logo, photo (credential) or the first fields (pass), issue and expiry.
// variant 'full': every field. variant 'strip': the header only (a card under another in a stack).
// corner: the Figma sign in the bottom-right corner of a card the user can tap: 'info' (the card
// opens or shows every field) or 'close' (the full card goes back to its front). The parent owns
// the tap: the whole card is one control, the sign only shows that it is one.
import React, {useState} from 'react';
import {Image, StyleSheet, Text, View} from 'react-native';
import Svg, {Circle, Defs, LinearGradient, Path, Rect, Stop} from 'react-native-svg';
import {fonts, radius, type} from '../theme/tokens';
import {cardPalette, CARD_TEXT_DARK, shortDate, shownValue} from './credentialFormat';

export const STRIP_HEIGHT = 52;

// Figma: linear-gradient(138deg, colour 33 %, end 91.5 %). The sheen fades out where the gradient
// starts, so the text in that corner sits on the colour that cardPalette checked.
const ANGLE = (138 * Math.PI) / 180;
const GRADIENT_FROM = 0.33;
const GRADIENT_TO = 0.915;

// Sized from the card's own layout: percent sizes left the gradient short of the right and bottom
// edges on Android once the card grew past its first layout.
function Background({palette, id, size}) {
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
        <LinearGradient id={`${id}-sheen`} gradientUnits="userSpaceOnUse" {...line}>
          <Stop offset="0" stopColor="#FFFFFF" stopOpacity={palette.sheenOpacity} />
          <Stop offset={GRADIENT_FROM} stopColor="#FFFFFF" stopOpacity="0" />
        </LinearGradient>
      </Defs>
      <Rect x="0" y="0" width={width} height={height} fill={`url(#${id}-fill)`} />
      {palette.sheenOpacity > 0 ? <Rect x="0" y="0" width={width} height={height} fill={`url(#${id}-sheen)`} /> : null}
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

// The issuer mark in the Figma soft square. The image is a white mark: it is drawn in the card text
// colour, so it reads on pale cards too. Without an image, the logo text sits in the square. The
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
          <Image
            source={{uri: `data:${image.mimetype};base64,${image.base64}`}}
            style={[styles.logoImage, {tintColor: ink}]}
            onError={() => setBroken(true)}
            accessibilityIgnoresInvertColors
            testID="card-logo-image"
          />
        ) : (
          <Text style={[type.labelSmall, {color: ink}]}>{card.logo}</Text>
        )}
      </View>
    </View>
  );
}

function Field({label, value, wide, ink}) {
  return (
    <View style={wide ? styles.fieldWide : styles.field}>
      <Text style={[type.caption, {color: ink}]}>{label}</Text>
      <Text style={[wide ? type.label : type.bodyStrong, {color: ink}]} selectable={false}>
        {shownValue(value)}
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
  const full = variant === 'full';
  const shownFields = full ? card.fields : isPass ? card.fields.slice(0, 4) : [];
  const label = `${card.name}, ${isPass ? 'pass' : 'credential'}${notVerified ? ', not verified' : expired ? ', expired' : notValid ? ', not valid' : ''}`;
  const mark = notVerified ? 'NOT VERIFIED' : expired ? 'EXPIRED' : notValid ? 'NOT VALID' : null;
  const palette = cardPalette(card.colour);
  const {ink} = palette;
  const [size, setSize] = useState(null);
  const onLayout = e => {
    const {width, height} = e.nativeEvent.layout;
    setSize(s => (s && s.width === width && s.height === height ? s : {width, height}));
  };
  const photo = card.photo && (full || !isPass) ? card.photo : null;
  // A pass shows its dates as two fields (Figma "Receive Pass"); a credential as one line.
  const dateLine = showDates && !(isPass && !full);
  const footer = !strip && (dateLine || corner);
  return (
    <View
      onLayout={onLayout}
      style={[styles.card, strip && styles.strip, !strip && {boxShadow: `0px 10px 24px -12px ${palette.end}`}, style]}
      testID={testID}
      accessible={strip}
      accessibilityLabel={strip ? label : undefined}>
      <View style={[StyleSheet.absoluteFill, styles.clip]}>
        <Background palette={palette} id={id} size={size} />
      </View>
      <View style={[StyleSheet.absoluteFill, styles.edge]} pointerEvents="none" />
      <View style={styles.header}>
        <Text style={[type.label, styles.title, {color: ink}]} numberOfLines={strip ? 1 : 2} accessibilityRole="header">
          {card.name}
        </Text>
        <Logo card={card} ink={ink} full={full} />
      </View>
      {strip ? null : (
        <View style={[styles.body, full && styles.bodyFull]}>
          {photo ? (
            <Image
              source={{uri: `data:${photo.mimetype};base64,${photo.base64}`}}
              style={[styles.photo, full && styles.photoLarge]}
              accessibilityLabel="Photo"
            />
          ) : null}
          {shownFields.length > 0 ? (
            <View style={full ? styles.fieldList : styles.fieldGrid}>
              {shownFields.map(f => (
                <Field key={f.key} label={f.label} value={f.value} wide={full} ink={ink} />
              ))}
            </View>
          ) : null}
          {showDates && isPass && !full ? <DateFields card={card} ink={ink} /> : null}
        </View>
      )}
      {footer ? (
        <View style={styles.footer}>
          {dateLine ? <Dates card={card} ink={ink} /> : <View />}
          {corner ? <CornerSign kind={corner} ink={ink} /> : null}
        </View>
      ) : null}
      {mark && !strip ? (
        <View style={[styles.expiredWrap, styles.markClip]} pointerEvents="none">
          <Text
            style={[styles.expired, (notVerified || (notValid && !expired)) && styles.notVerified, ink === CARD_TEXT_DARK && styles.markDark]}
            accessibilityLabel={notVerified ? 'Not verified' : expired ? 'Expired' : 'Not valid'}>
            {mark}
          </Text>
        </View>
      ) : null}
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
  strip: {minHeight: STRIP_HEIGHT + 16, justifyContent: 'flex-start'},
  header: {flexDirection: 'row', alignItems: 'flex-start', gap: 8, minHeight: 32},
  title: {flex: 1},
  logoRow: {flexDirection: 'row', alignItems: 'center', gap: 8},
  logo: {
    minWidth: 32,
    height: 32,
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
  footer: {flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 24},
  dates: {flexDirection: 'row', gap: 24},
  dateLabel: {fontFamily: fonts.semibold},
  sign: {width: 24, height: 24},
  expiredWrap: {...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center'},
  markClip: {borderRadius: radius.sm, overflow: 'hidden'},
  expired: {
    fontFamily: fonts.semibold,
    fontSize: 56,
    lineHeight: 64,
    color: '#FFFFFFE6',
    transform: [{rotate: '-40deg'}],
  },
  notVerified: {fontSize: 36, lineHeight: 44, transform: [{rotate: '-30deg'}]},
  markDark: {color: '#141414B3'},
});
