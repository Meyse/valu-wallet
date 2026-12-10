// Credential and pass card (Figma "Screens V3": Receive Credential, Receive Pass, View Credential).
// The colour, logo text, photo and dates come from signed leaves (credentialFormat.js); a card
// without them gets the neutral colour and no logo.
// variant 'front': title, logo, photo (credential) or the first fields (pass), issue and expiry.
// variant 'full': every field. variant 'strip': the header only (a card under another in a stack).
import React, {useState} from 'react';
import {Image, StyleSheet, Text, View} from 'react-native';
import Svg, {Defs, LinearGradient, Rect, Stop} from 'react-native-svg';
import {colors, fonts, radius, type} from '../theme/tokens';
import {shortDate, shownValue} from './credentialFormat';

export const STRIP_HEIGHT = 52;

// A darker shade of the card colour for the far end of the gradient.
const shade = (hex, amount) => {
  const n = parseInt(hex.slice(1), 16);
  const f = c => Math.max(0, Math.round(c * (1 - amount)));
  return `rgb(${f(n >> 16)}, ${f((n >> 8) & 255)}, ${f(n & 255)})`;
};

// Sized from the card's own layout: percent sizes left the gradient short of the right and bottom
// edges on Android once the card grew past its first layout.
function Background({colour, id, size}) {
  if (!size) return <View style={[StyleSheet.absoluteFill, {backgroundColor: colour}]} />;
  const {width, height} = size;
  return (
    <Svg style={StyleSheet.absoluteFill} width={width} height={height}>
      <Defs>
        <LinearGradient id={id} x1="0" y1="0" x2="1" y2="1">
          <Stop offset="0" stopColor={colour} />
          <Stop offset="1" stopColor={shade(colour, 0.35)} />
        </LinearGradient>
      </Defs>
      <Rect x="0" y="0" width={width} height={height} fill={`url(#${id})`} />
    </Svg>
  );
}

function Field({label, value, wide}) {
  return (
    <View style={wide ? styles.fieldWide : styles.field}>
      <Text style={[type.caption, styles.fieldLabel]}>{label}</Text>
      <Text style={[wide ? type.label : type.bodyStrong, styles.fieldValue]} selectable={false}>
        {shownValue(value)}
      </Text>
    </View>
  );
}

function Dates({card}) {
  const issued = shortDate(card.issueDate);
  const expires = shortDate(card.expiryDate);
  if (!issued && !expires) return null;
  return (
    <View style={styles.dates}>
      {issued ? (
        <Text style={[type.caption, styles.date]}>
          <Text style={styles.dateLabel}>Iss. </Text>
          {issued}
        </Text>
      ) : null}
      {expires ? (
        <Text style={[type.caption, styles.date]}>
          <Text style={styles.dateLabel}>Exp. </Text>
          {expires}
        </Text>
      ) : null}
    </View>
  );
}

function DateFields({card}) {
  const issued = shortDate(card.issueDate);
  const expires = shortDate(card.expiryDate);
  if (!issued && !expires) return null;
  return (
    <View style={styles.fieldGrid}>
      {issued ? <Field label="Issued" value={issued} /> : null}
      {expires ? <Field label="Expires" value={expires} /> : null}
    </View>
  );
}

// notVerified: a stored card whose data no longer matches its MMR (credentialStore.listCredentials).
// showDates: false where the screen lists the dates itself (the detail screen's rows).
export default function CredentialCard({card, variant = 'front', expired = false, notVerified = false, showDates = true, style, testID}) {
  const isPass = card.kind === 'pass';
  const id = `card-${testID ?? card.attestationId ?? card.name}`.replace(/[^A-Za-z0-9_-]/g, '');
  const strip = variant === 'strip';
  const shownFields = variant === 'full' ? card.fields : isPass ? card.fields.slice(0, 4) : [];
  const label = `${card.name}, ${isPass ? 'pass' : 'credential'}${notVerified ? ', not verified' : expired ? ', expired' : ''}`;
  const mark = notVerified ? 'NOT VERIFIED' : expired ? 'EXPIRED' : null;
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
      <Background colour={card.colour} id={id} size={size} />
      <View style={styles.header}>
        <Text style={[type.label, styles.title]} numberOfLines={strip ? 1 : 2} accessibilityRole="header">
          {card.name}
        </Text>
        {card.logo ? (
          <View style={styles.logo}>
            <Text style={[type.labelSmall, styles.logoText]}>{card.logo}</Text>
          </View>
        ) : null}
      </View>
      {strip ? null : (
        <View style={styles.body}>
          {card.photo && (variant === 'full' || !isPass) ? (
            <Image
              source={{uri: `data:${card.photo.mimetype};base64,${card.photo.base64}`}}
              style={[styles.photo, variant === 'full' && styles.photoLarge]}
              accessibilityLabel="Photo"
            />
          ) : null}
          {shownFields.length > 0 ? (
            <View style={variant === 'full' ? styles.fieldList : styles.fieldGrid}>
              {shownFields.map(f => (
                <Field key={f.key} label={f.label} value={f.value} wide={variant === 'full'} />
              ))}
            </View>
          ) : null}
          {/* A pass shows its dates as two fields (Figma "Receive Pass"); a credential as one line. */}
          {!showDates ? null : isPass && variant !== 'full' ? <DateFields card={card} /> : <Dates card={card} />}
        </View>
      )}
      {mark && !strip ? (
        <View style={styles.expiredWrap} pointerEvents="none">
          <Text style={[styles.expired, notVerified && styles.notVerified]} accessibilityLabel={notVerified ? 'Not verified' : 'Expired'}>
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
  fieldLabel: {color: colors.text, opacity: 0.8},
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
});
