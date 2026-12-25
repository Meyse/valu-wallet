// Credentials tab (Figma "View Credential" 2078:28487; order and Expired row approved by Max
// 2026-12-15, rows and empty state approved by Max 2026-12-15): "My Passes" first, then "My
// Credentials", from the encrypted attestation store. Passes are stacked cards: every card but the
// last of a stack shows only its header; the newest is the open front card. Credentials are one list
// of rows: the card colour chip, the name, the expiry line, an EXPIRED or NOT VERIFIED pill, a
// chevron. A tap on a card or a row opens that one card in the system sheet
// (RedesignCredentialDetail). Expired passes leave the stack: one "Expired" row with their count at
// the end of the Passes section; a tap expands it in place and lists them in the same row form
// (credentialSections.js). Nothing stored: the Home hexagon pattern and one quiet line, no button
// (Scan is on Home).
import React, {useState} from 'react';
import {ActivityIndicator, Image, Pressable, ScrollView, StyleSheet, View} from 'react-native';
import Svg, {Defs, LinearGradient, Rect, Stop, SvgXml} from 'react-native-svg';
import {Text, stackStyles, useStacked} from '../components/Text';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {pressedStyle, rippleClip, useRipples} from '../components/press';
import {radius, type} from '../theme/tokens';
import {themedStyles, useColors, useScheme} from '../theme/theme';
import {HEX_BACKGROUND, HOME_SVG} from '../home/homeArt';
import CredentialCard, {CARD_EDGE, CardGradient} from './CredentialCard';
import {credentialSections, rowStatus} from './credentialSections';
import {cardPalette} from './credentialFormat';
import {useStoredCredentials} from './useStoredCredentials';
import {useExpiryClock} from './useExpiryClock';
import {TAB_BAR_CLEARANCE} from '../home/tabBarMetrics';
import {themedSvg} from '../theme/themedSvg';

const cardLabel = item => `${item.card.name}${!item.verified ? ', not verified' : item.expired ? ', expired' : ''}`;

function Stack({items, onOpen, testID}) {
  const styles = useStyles();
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

// Decorative credential card of the empty state (the title says it), drawn as in the approved mockup.
const EMPTY_CARD =
  '<svg width="48" height="48" viewBox="0 0 48 48" fill="none" xmlns="http://www.w3.org/2000/svg" stroke="#EBEBEB" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">' +
  '<path d="M13 12h18.5a3.5 3.5 0 0 1 3.5 3.5V16"/><rect x="8" y="16" width="32" height="22" rx="3.5"/>' +
  '<circle cx="18" cy="25.5" r="3"/><path d="M13 33c.6-2.4 2.6-3.6 5-3.6s4.4 1.2 5 3.6M28 24h7M28 29h5"/>' +
  '</svg>';

const CHIP = {width: 46, height: 30};

// The card's own gradient, small: the colour is the card's sign in a row. Decorative (the row names it).
function CardChip({card, id}) {
  const styles = useStyles();
  return (
    <View style={styles.chip} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
      <CardGradient palette={cardPalette(card.colour)} id={id} size={CHIP} />
      <View style={[StyleSheet.absoluteFill, styles.chipEdge]} />
    </View>
  );
}

// One row of a card (a credential, or an expired pass in the open Expired row). From 130 % system
// text the pill goes under the name (accessibility rule 6).
function CardRow({item, onOpen, last, hideExpired, testID}) {
  const colors = useColors();
  const {RIPPLE} = useRipples();
  const styles = useStyles();
  const stacked = useStacked();
  const {line, mark, label} = rowStatus(item, {hideExpired});
  return (
    <Pressable
      onPress={() => onOpen(item)}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint="Opens the card"
      testID={testID}
      android_ripple={RIPPLE}
      style={({pressed}) => [rippleClip, styles.row, pressedStyle(pressed, styles.rowPressed)]}>
      <View style={styles.rowIcon}>
        <CardChip card={item.card} id={`chip-${testID}`.replace(/[^A-Za-z0-9_-]/g, '')} />
      </View>
      <View style={[styles.rowText, !last && styles.line]}>
        <View style={[styles.rowMain, stacked && stackStyles.column]}>
          <View style={[styles.rowLabel, stacked && stackStyles.part]}>
            <Text style={[type.label, styles.text]} numberOfLines={1}>
              {item.card.name}
            </Text>
            {line ? <Text style={[type.bodySmall, styles.muted]}>{line}</Text> : null}
          </View>
          {mark ? (
            <View style={styles.pill} testID={`${testID}-mark`}>
              <Text style={[type.labelSmall, styles.text, styles.pillText]}>{mark}</Text>
            </View>
          ) : null}
        </View>
        <View style={styles.chevron}>
          <SvgXml xml={themedSvg(HOME_SVG.rowChevron, colors)} />
        </View>
      </View>
    </Pressable>
  );
}

// One row in the Activity row form (ActivityList): "Expired", the count, a chevron that points down
// when open. Open: one card row per expired pass under it, each opens its card.
function ExpiredPasses({items, onOpen}) {
  const colors = useColors();
  const {RIPPLE} = useRipples();
  const styles = useStyles();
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
          <SvgXml xml={themedSvg(CLOCK, colors)} width={24} height={24} />
        </View>
        <View style={[styles.rowText, open && styles.line]}>
          <Text style={[type.label, styles.rowTitle]}>Expired</Text>
          <Text style={[type.body, styles.muted]}>{items.length}</Text>
          <View style={[styles.chevron, open && styles.chevronOpen]}>
            <SvgXml xml={themedSvg(HOME_SVG.rowChevron, colors)} />
          </View>
        </View>
      </Pressable>
      {open
        ? items.map((item, i) => (
            <CardRow key={item.id} item={item} onOpen={onOpen} last={i === items.length - 1} hideExpired testID={`passes-expired-${item.id.slice(0, 8)}`} />
          ))
        : null}
    </View>
  );
}

// The Home hexagon pattern behind the top of the screen and the status bar, with a soft fade at its
// lower edge. A picture only: out of the accessibility tree.
function HexBackdrop() {
  const colors = useColors();
  const styles = useStyles();
  return (
    <View pointerEvents="none" style={styles.hex} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
      <Image source={HEX_BACKGROUND.source[useScheme()]} style={styles.hexImage} resizeMode="cover" accessible={false} importantForAccessibility="no" accessibilityElementsHidden accessibilityIgnoresInvertColors />
      <Svg style={StyleSheet.absoluteFill} width="100%" height="100%">
        <Defs>
          <LinearGradient id="credentials-hex-fade" x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0.5" stopColor={colors.surface} stopOpacity={0} />
            <Stop offset="1" stopColor={colors.surface} stopOpacity={1} />
          </LinearGradient>
        </Defs>
        <Rect x="0" y="0" width="100%" height="100%" fill="url(#credentials-hex-fade)" />
      </Svg>
    </View>
  );
}

export default function CredentialsTab({navigation}) {
  const colors = useColors();
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const {loaded, items, error} = useStoredCredentials();
  // A pass that expires while the tab is open moves to the Expired row then.
  const now = useExpiryClock(items.map(i => i.card.expiryDate?.getTime()));
  const {passes, expiredPasses, credentials} = credentialSections(items, now);
  const open = item => navigation.navigate('RedesignCredentialDetail', {id: item.id});
  const empty = loaded && !error && items.length === 0;
  // Oldest first, as the cards stood in the stack before (the newest at the bottom).
  const credentialRows = [...credentials].reverse();

  return (
    <View style={styles.root}>
      {empty ? <HexBackdrop /> : null}
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={[styles.content, {paddingTop: insets.top + 24, paddingBottom: TAB_BAR_CLEARANCE + insets.bottom + 48}]}
        testID="credentials-tab">
        {!loaded ? <ActivityIndicator color={colors.text} /> : null}
        {loaded && error ? (
          <Text style={[type.body, styles.muted]}>Valu Wallet could not read your credentials. Lock Valu Wallet and open it again, then try again.</Text>
        ) : null}
        {empty ? (
          <View style={styles.empty} testID="credentials-empty">
            <View importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
              <SvgXml xml={themedSvg(EMPTY_CARD, colors)} width={48} height={48} />
            </View>
            <Text style={[type.titleSmall, styles.text, styles.center]} accessibilityRole="header">
              No credentials yet
            </Text>
            <Text style={[type.body, styles.muted, styles.center]}>Credentials and passes you accept appear here.</Text>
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
            <View style={styles.group} testID="credentials-list">
              {credentialRows.map((item, i) => (
                <CardRow key={item.id} item={item} onOpen={open} last={i === credentialRows.length - 1} testID={`credential-${item.id.slice(0, 8)}`} />
              ))}
            </View>
          </View>
        ) : null}
      </ScrollView>
      {/* The content scrolls under the status bar: a backdrop keeps the clock readable. The empty
          state does not scroll under it and shows the hexagons there, as Home. */}
      {empty ? null : <View pointerEvents="none" style={[styles.statusBackdrop, {height: insets.top}]} />}
    </View>
  );
}

const useStyles = themedStyles(colors => ({
  root: {flex: 1, backgroundColor: colors.surface},
  scroll: {flex: 1},
  statusBackdrop: {position: 'absolute', top: 0, left: 0, right: 0, backgroundColor: colors.surface},
  content: {paddingHorizontal: 16, gap: 40},
  section: {gap: 16},
  overlap: {marginTop: -16},
  pressed: {opacity: 0.85},
  text: {color: colors.text},
  muted: {color: colors.textSecondary},
  // The approved mockup (option A): the icon, title and line in the middle of the upper half.
  empty: {gap: 16, paddingTop: 168, paddingHorizontal: 19, alignItems: 'center'},
  center: {textAlign: 'center'},
  hex: {position: 'absolute', top: 0, left: 0, width: '100%', aspectRatio: HEX_BACKGROUND.aspectRatio},
  // A bundled image keeps its asset size unless the style sets one: the full backdrop, as the fade.
  hexImage: {position: 'absolute', top: 0, left: 0, width: '100%', height: '100%'},
  // The Activity card form (ActivityList): one card, rows with a line under the text.
  group: {borderRadius: radius.lg, backgroundColor: colors.fillSubtle, paddingHorizontal: 16, overflow: 'hidden'},
  row: {flexDirection: 'row', gap: 16, marginHorizontal: -16, paddingHorizontal: 16, minHeight: 56},
  rowPressed: {backgroundColor: colors.fillRowPressed},
  rowIcon: {justifyContent: 'center', paddingVertical: 12},
  rowText: {flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 12},
  rowTitle: {flex: 1, color: colors.text},
  rowMain: {flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8},
  rowLabel: {flex: 1, gap: 2},
  // The card colour chip (Max's mockup): 46 x 30, radius 7, a 1 px light edge as on the card.
  chip: {width: CHIP.width, height: CHIP.height, borderRadius: 7, overflow: 'hidden'},
  chipEdge: {borderRadius: 7, borderWidth: 1, borderColor: CARD_EDGE},
  // The EXPIRED or NOT VERIFIED pill: a word, not only a colour (accessibility rule 3).
  pill: {borderRadius: radius.full, borderWidth: 1, borderColor: colors.borderField, paddingHorizontal: 10, paddingVertical: 3},
  pillText: {letterSpacing: 0.5},
  line: {borderBottomWidth: 1, borderBottomColor: colors.borderSubtle},
  chevron: {width: 20, height: 20},
  chevronOpen: {transform: [{rotate: '90deg'}]},
}));
