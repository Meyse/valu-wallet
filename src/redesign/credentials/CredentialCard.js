// Credential and pass card (Figma "Screens V3": Receive Credential, Receive Pass, View Credential).
// The colour, logo text, photo and dates come from signed leaves (credentialFormat.js); a card
// without them gets the neutral colour and no logo.
// variant 'front': title, logo, photo (credential) or the first fields (pass), issue and expiry.
// variant 'full': every field. variant 'strip': the header only (a card under another in a stack).
import React, {useState} from 'react';
import {Image, StyleSheet, Text, View} from 'react-native';
import Svg, {Defs, LinearGradient, Rect, Stop} from 'react-native-svg';
import {colors, fonts, radius, type} from '../theme/tokens';
import {cardTextColour, CARD_TEXT_DARK, shortDate, shownValue} from './credentialFormat';

export const STRIP_HEIGHT = 52;

// A darker shade of the card colour for the far end of the gradient, as "#RRGGBB".
const shade = (hex, amount) => {
  const n = parseInt(hex.slice(1), 16);
  const f = c => Math.max(0, Math.round(c * (1 - amount))).toString(16).padStart(2, '0');
  return `#${f(n >> 16)}${f((n >> 8) & 255)}${f(n & 255)}`;
};
// A pale card keeps a lighter gradient so its dark text stays readable to the far corner.
const SHADE_LIGHT_TEXT = 0.35;
const SHADE_DARK_TEXT = 0.12;
// The card's text colour and gradient end: dark text on a pale card, light text on a dark one,
// whichever has the higher contrast over the whole gradient (credentialFormat.cardTextColour).
export const cardInk = colour => {
  const valid = typeof colour === 'string' && /^#[0-9a-fA-F]{6}$/.test(colour);
  if (!valid) return {ink: colors.text, end: colour};
  const dark = cardTextColour(colour, shade(colour, SHADE_DARK_TEXT)) === CARD_TEXT_DARK
    && cardTextColour(colour, shade(colour, SHADE_LIGHT_TEXT)) === CARD_TEXT_DARK;
  return dark ? {ink: CARD_TEXT_DARK, end: shade(colour, SHADE_DARK_TEXT)} : {ink: colors.text, end: shade(colour, SHADE_LIGHT_TEXT)};
};

// Sized from the card's own layout: percent sizes left the gradient short of the right and bottom
// edges on Android once the card grew past its first layout.
function Background({colour, end, id, size}) {
  if (!size) return <View style={[StyleSheet.absoluteFill, {backgroundColor: colour}]} />;
  const {width, height} = size;
  return (
    <Svg style={StyleSheet.absoluteFill} width={width} height={height}>
      <Defs>
        <LinearGradient id={id} x1="0" y1="0" x2="1" y2="1">
          <Stop offset="0" stopColor={colour} />
          <Stop offset="1" stopColor={end || colour} />
        </LinearGradient>
      </Defs>
      <Rect x="0" y="0" width={width} height={height} fill={`url(#${id})`} />
    </Svg>
  );
}

function Field({label, value, wide, ink}) {
  return (
    <View style={wide ? styles.fieldWide : styles.field}>
      <Text style={[type.caption, styles.fieldLabel, {color: ink}]}>{label}</Text>
      <Text style={[wide ? type.label : type.bodyStrong, styles.fieldValue, {color: ink}]} selectable={false}>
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
        <Text style={[type.caption, styles.date, {color: ink}]}>
          <Text style={styles.dateLabel}>Iss. </Text>
          {issued}
        </Text>
      ) : null}
      {expires ? (
        <Text style={[type.caption, styles.date, {color: ink}]}>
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
export default function CredentialCard({card, variant = 'front', expired = false, notVerified = false, notValid = false, showDates = true, style, testID}) {
  const isPass = card.kind === 'pass';
  const id = `card-${testID ?? card.attestationId ?? card.name}`.replace(/[^A-Za-z0-9_-]/g, '');
  const strip = variant === 'strip';
  const shownFields = variant === 'full' ? card.fields : isPass ? card.fields.slice(0, 4) : [];
  const label = `${card.name}, ${isPass ? 'pass' : 'credential'}${notVerified ? ', not verified' : expired ? ', expired' : notValid ? ', not valid' : ''}`;
  const mark = notVerified ? 'NOT VERIFIED' : expired ? 'EXPIRED' : notValid ? 'NOT VALID' : null;
  const {ink, end} = cardInk(card.colour);
  const [size, setSize] = useState(null);
  const onLayout = e => {
    const {width, height} = e.nativeEvent.layout;
    setSize(s => (s && s.width === width && s.height === height ? s : {width, height}));
  };
  return (
    <View
      onLayout={onLayout}
      style={[styles.card, strip && styles.strip, style]}
      testID={testID}
      accessible={strip}
      accessibilityLabel={strip ? label : undefined}>
      <Background colour={card.colour} end={end} id={id} size={size} />
      <View style={styles.header}>
        <Text style={[type.label, styles.title, {color: ink}]} numberOfLines={strip ? 1 : 2} accessibilityRole="header">
          {card.name}
        </Text>
        {card.logo ? (
          <View style={styles.logo}>
            <Text style={[type.labelSmall, styles.logoText, {color: ink}]}>{card.logo}</Text>
          </View>
        ) : null}
      </View>
      {strip ? null : (
        <View style={styles.body}>
          {card.photo && (variant === 'full' || !isPass) ? (
            <Image
              source={{uri: `data:${card.photo.mimetype};base64,${card.photo.base64}`}}
              style={[styles.photo, variant === 'full' && styles.photoLarge]}
              accessibilityIgnoresInvertColors
              accessibilityLabel="Photo"
            />
          ) : null}
          {shownFields.length > 0 ? (
            <View style={variant === 'full' ? styles.fieldList : styles.fieldGrid}>
              {shownFields.map(f => (
                <Field key={f.key} label={f.label} value={f.value} wide={variant === 'full'} ink={ink} />
              ))}
            </View>
          ) : null}
          {/* A pass shows its dates as two fields (Figma "Receive Pass"); a credential as one line. */}
          {!showDates ? null : isPass && variant !== 'full' ? <DateFields card={card} ink={ink} /> : <Dates card={card} ink={ink} />}
        </View>
      )}
      {mark && !strip ? (
        <View style={styles.expiredWrap} pointerEvents="none">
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
  // Figma 2078:31530: 353 x 220, radius 12, padding 12 (16 on the left).
  card: {
    borderRadius: radius.sm,
    overflow: 'hidden',
    paddingLeft: 16,
    paddingRight: 12,
    paddingVertical: 12,
    minHeight: 220,
  },
  strip: {minHeight: STRIP_HEIGHT + 16},
  header: {flexDirection: 'row', alignItems: 'flex-start', gap: 8, minHeight: 32},
  title: {flex: 1, color: colors.text},
  logo: {
    minWidth: 32,
    height: 32,
    paddingHorizontal: 4,
    borderRadius: 10.667,
    backgroundColor: '#00000014',
    alignItems: 'center',
    justifyContent: 'center',
  },
  logoText: {color: colors.text},
  body: {flex: 1, marginTop: 12, gap: 16},
  // Figma photo: about 80 on the card front, 112 on the full card, corner radius 8.
  photo: {width: 80, height: 80, borderRadius: 8, overflow: 'hidden', resizeMode: 'cover'},
  photoLarge: {width: 112, height: 112},
  fieldGrid: {flexDirection: 'row', flexWrap: 'wrap', rowGap: 16},
  fieldList: {gap: 16},
  field: {width: '50%', gap: 2},
  fieldWide: {gap: 2},
  fieldLabel: {color: colors.text},
  fieldValue: {color: colors.text},
  dates: {flexDirection: 'row', gap: 24, marginTop: 'auto'},
  date: {color: colors.text},
  dateLabel: {fontFamily: fonts.semibold},
  expiredWrap: {...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center'},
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
