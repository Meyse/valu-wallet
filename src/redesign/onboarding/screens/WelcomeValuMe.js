// Welcome to Valu Wallet (Figma C 2224:10985 and V4 2185:39957, 2185:40256; mockup v2, Max 2026-12-16):
// the end of "I'm new to Valu". The V4 hexagon card (293 x 326, hexagon.svg of the spec): fill black
// at 32 %, a 4 pt stroke inside the edge in the chosen profile colour. In it the photo in the
// blue-to-green ring with the icon chip under the texts, or, with no photo, the icon on its colour
// (no chip then: the icon shows once); under it the full Valu ID of the claim (Max 2026-12-17, as
// Home's Valu ID row shows it, <name>_<4 digits>.valuid@) in the place of the profile name, or the
// profile name when there is no ID (skipped, refused, failed): one line, never both. No "Registering"
// (Home's row says it) and no blue badge on the photo (it reads as "verified" before HumanPass). A short text and "Get started", which ends onboarding (Home opens).
// The chain is checked while this screen shows (state/valuIdClaim.js useValuIdRecheck); after the
// user leaves, Home and the Profile tab keep checking. No way back.
// Large system text: the hexagon frame takes the column's width and grows taller around the card
// (hexPath.js hexFrameFor), so the name and the photo are never cut.
// A short phone (QA 2, 360 x 640): the hexagon, the photo, the icon and the gaps are made smaller
// (down to HEX_SCALE_MIN) so the text and "Get started" show with them; the texts keep their size
// (never under the accessibility minimum). Below that the screen scrolls (the scroll bar shows).
// A refused or failed claim (Android QA 360 x 640, 2026-12-18: the system gesture bar lay over "Get
// started", the error text touched the hexagon's lower outline): the buttons are the step's bottom
// action area (Layout.js useBottomActions, as StepScreen's pinned actions and DenseScreen's footer:
// filled button, text button row under it, above the inset; the text button counts itself through
// ActionsLinkContext, bottomActions.js) and the content above scrolls. While "Get started" works the
// text button goes but its row stays counted (LinkRoom), so the filled button does not move. The
// hexagon frame grows around the card (hexFrameFor) with room at the bottom for the error text,
// which is the widest line of the card (errorRoom), so the text stays inside the outline.
import React, {useRef, useState} from 'react';
import {ScrollView, StyleSheet, View} from 'react-native';
import Svg, {ClipPath, Defs, G, Path} from 'react-native-svg';
import {Text, useStacked} from '../../components/Text';
import {useSelector} from 'react-redux';
import ValuButton, {TEXT_LINK_HEIGHT, TextLink} from '../../components/ValuButton';
import {ActionsLinkContext, useCountAsActionsLink} from '../../components/bottomActions';
import {ErrorText, FadeView, useBottomActions, useBottomGap, useColumnWidth, useTopBarTop} from '../../components/Layout';
import {GradientOutline, ProfileIcon, ProfilePhoto, useShownProfile} from '../../accounts/AccountUi';
import {setHoldOnboarding} from '../../state/redesignState';
import {useValuIdRecheck} from '../../state/valuIdClaim';
import {useProfileLook} from '../../state/profileLook';
import {HEX_SCALE_MIN, hexScaleFor} from '../../components/shortScreen';
import {HEX_H, HEX_PATH, HEX_W, hexFrameFor, hexPathSized} from '../../components/hexPath';

export {HEX_H, HEX_W};
import {ID_REFUSALS} from '../../credentials/freeValuId';
import {ROUTES} from '../../logic/steps';
import {useOnboarding} from '../OnboardingContext';
import {CenteredTitle, ValuIdLine, useNoWayBack} from '../profileParts';
import {type} from '../../theme/tokens';
import {themedStyles, useColors} from '../../theme/theme';

const AVATAR = 112;
// The photo's ring (Figma V4: 128 with a 4 pt gradient stroke around the 112 photo).
const RING_BOX = 128;

// The icon on its colour in place of the photo (mockup v2: the emoji at 50 in the 120 disc, not
// filling it).
function IconDisc({icon, size}) {
  if (!icon) return null;
  return (
    <View style={{width: size, height: size, borderRadius: size / 2, backgroundColor: icon.color, alignItems: 'center', justifyContent: 'center'}} testID="welcome-done-icon">
      {/* a11y-reason: the icon is a picture in a fixed circle; the profile name carries the information. */}
      <Text style={{fontSize: Math.round(size * 0.42), lineHeight: Math.round(size * 0.56), textAlign: 'center'}} maxFontSizeMultiplier={1} accessible={false}>
        {icon.emoji}
      </Text>
    </View>
  );
}
// Larger text: the hexagon stays at every text size (iOS QA of mockup v2, SE at the largest
// accessibility size: round 6 kept it only up to 150 %, the largest standard size, and QA ran at
// about 310 %). With large text the frame takes the column's width (at most HEX_WIDE_MAX) and grows
// taller around the card (hexPath.js hexFrameFor); the texts keep their size and the screen scrolls.
// Android the same since its QA of mockup v2 (360 x 640 at the largest text: no hexagon).

// The hexagon: the fill, and the stroke drawn 8 wide inside a clip of the shape (4 pt inside).
// frame: the large-text box ({width, height}, hexFrameFor), drawn 1:1 with longer straight sides.
export function Hexagon({color, scale = 1, frame = null}) {
  const colors = useColors();
  const w = frame ? frame.width : HEX_W;
  const h = frame ? frame.height : HEX_H;
  const d = frame ? hexPathSized(w, h) : HEX_PATH;
  return (
    <Svg width={frame ? w : HEX_W * scale} height={frame ? h : HEX_H * scale} viewBox={`0 0 ${w} ${h}`} style={StyleSheet.absoluteFill} accessible={false}>
      <Defs>
        <ClipPath id="hexClip">
          <Path d={d} />
        </ClipPath>
      </Defs>
      <G clipPath="url(#hexClip)">
        <Path d={d} fill={colors.hexagonFill} fillOpacity={colors.hexagonFillOpacity} />
        <Path d={d} fill="none" stroke={color} strokeWidth={8} />
      </G>
    </Svg>
  );
}

// The text button's row, empty, still counted as the text button of the bottom action area.
function LinkRoom() {
  useCountAsActionsLink();
  return <View style={{height: TEXT_LINK_HEIGHT}} testID="welcome-done-link-room" />;
}

export default function WelcomeValuMe({navigation}) {
  const colors = useColors();
  const styles = useStyles();
  const ob = useOnboarding();
  const top = useTopBarTop();
  const bottomGap = useBottomGap();
  const bottomActions = useBottomActions();
  const column = useColumnWidth();
  const stacked = useStacked();
  const {name, icon, photo, valuId} = useShownProfile();
  // The icon once: without a photo the large picture is the icon, so the chip comes only with a photo.
  const chip = !!photo;
  // A claim refused after Customize your profile (it runs in the background): say so here, with
  // the way to another Valu ID (Create your Valu ID in retry mode, then back here).
  const accountHash = useSelector(state => state.authentication.activeAccount?.accountHash ?? null);
  const stored = useProfileLook(accountHash)?.valuId;
  const refused = stored?.status === 'refused';
  // The frame grows taller around the card (hexFrameFor) with large text and in the error state;
  // the scale is then 1.
  const tall = stacked || refused;
  // Large text without an error: the buttons end the scrolling content (see the top of the file).
  // With an error they are the pinned bottom action area.
  const inline = stacked && !refused;
  const [cardHeight, setCardHeight] = useState(0);
  const frame = tall ? hexFrameFor({column, cardHeight, errorRoom: refused}) : null;
  useValuIdRecheck();
  const leaving = useRef(false);
  const [going, setGoing] = useState(false);
  useNoWayBack(navigation, leaving);
  // The hexagon's scale: the scroll area's height and the height of the rest of its content.
  const [scale, setScale] = useState(1);
  const scaleNow = useRef(1);
  scaleNow.current = scale;
  const viewport = useRef(0);
  const columnH = useRef(0);
  const fit = () => {
    if (tall) return;
    const pad = top + 24 + 24;
    const next = hexScaleFor({viewport: viewport.current, rest: columnH.current - HEX_H * scaleNow.current + pad, hexHeight: HEX_H});
    if (Math.abs(next - scaleNow.current) >= 0.01) setScale(next);
  };

  const getStarted = () => {
    if (going) return;
    setGoing(true);
    leaving.current = true;
    ob.reset();
    // The root shows Home for the signed-in profile once onboarding lets go.
    setHoldOnboarding(false);
  };

  // The scale of the pictures and gaps in the card (1 with large text: the frame grows instead).
  const shown = tall ? 1 : scale;
  const card = (
    <View
      style={[styles.card, {gap: 16 * shown, maxWidth: frame ? frame.width - 64 : (HEX_W - 64) * shown, paddingTop: 16 * shown}]}
      onLayout={tall ? e => setCardHeight(Math.ceil(e.nativeEvent.layout.height)) : undefined}>
      <View
        style={[styles.avatar, {width: (photo ? RING_BOX : 120) * shown, height: (photo ? RING_BOX : 120) * shown}]}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants">
        {photo ? (
          <>
            <ProfilePhoto size={Math.round(AVATAR * shown)} uri={photo} />
            <GradientOutline radius={(RING_BOX * shown) / 2} width={4} />
          </>
        ) : (
          <IconDisc icon={icon} size={Math.round(120 * shown)} />
        )}
      </View>
      <View style={styles.texts}>
        {valuId ? (
          // The full ID wraps at its break points and shows every line (large text: the frame grows).
          <ValuIdLine valuId={valuId} textStyle={type.label} lines={null} testID="welcome-done-id" />
        ) : (
          <Text style={[type.label, styles.name]} numberOfLines={2} testID="welcome-done-name">
            {name}
          </Text>
        )}
      </View>
      {refused ? <ErrorText style={styles.center}>{ID_REFUSALS[stored.refusal] ?? ID_REFUSALS.failed}</ErrorText> : null}
      {chip ? <ProfileIcon icon={icon} size={Math.round(48 * shown)} /> : null}
    </View>
  );

  const buttons = (
    <View style={{width: column, gap: 6}}>
      <ValuButton label="Get started" onPress={getStarted} loading={going} testID="welcome-done-start" />
      {!refused ? null : going ? (
        <LinkRoom />
      ) : (
        <TextLink label="Choose another Valu ID" onPress={() => navigation.navigate(ROUTES.valuId, {retry: true})} testID="welcome-done-other-id" />
      )}
    </View>
  );

  return (
    <FadeView style={styles.root}>
      <ScrollView
        contentContainerStyle={[styles.scroll, {paddingTop: top + 24}]}
        showsVerticalScrollIndicator={tall || scale <= HEX_SCALE_MIN}
        onLayout={e => {
          viewport.current = e.nativeEvent.layout.height;
          fit();
        }}>
        <View
          style={[styles.column, {width: column}]}
          onLayout={e => {
            columnH.current = e.nativeEvent.layout.height;
            fit();
          }}>
          <CenteredTitle>Welcome to Valu Wallet</CenteredTitle>
          <View style={[styles.hex, frame ? {width: frame.width, height: frame.height, paddingTop: frame.padTop, paddingBottom: frame.padBottom} : {width: HEX_W * scale, height: HEX_H * scale}]} testID="welcome-done-hexagon">
            <Hexagon color={icon?.color ?? colors.textMuted} scale={scale} frame={frame} />
            {card}
          </View>
          <View style={styles.body}>
            <Text style={[type.body, styles.bodyText]}>Welcome to Valu Wallet, the home of your digital identity and self sovereignty.</Text>
            <Text style={[type.body, styles.bodyText]}>You can add another profile at any time.</Text>
          </View>
          {inline ? (
            <View style={{width: column, paddingBottom: bottomGap}} testID="welcome-done-buttons-inline">
              {buttons}
            </View>
          ) : null}
        </View>
      </ScrollView>
      {/* Large text: the buttons end the scrolling content, so a pinned button never covers the
          hexagon (iOS re-check, SE at the largest text: it covered the bottom point). */}
      {inline ? null : refused ? (
        <View style={[styles.footer, {paddingBottom: bottomActions.pad}]} testID="welcome-done-buttons-pinned">
          <ActionsLinkContext.Provider value={bottomActions.register}>{buttons}</ActionsLinkContext.Provider>
        </View>
      ) : (
        <View style={[styles.footer, {paddingBottom: bottomGap}]} testID="welcome-done-buttons-pinned">
          {buttons}
        </View>
      )}
    </FadeView>
  );
}

const useStyles = themedStyles(colors => ({
  root: {flex: 1},
  scroll: {flexGrow: 1, alignItems: 'center', justifyContent: 'center', paddingBottom: 24},
  column: {alignItems: 'center', gap: 32},
  hex: {width: HEX_W, height: HEX_H, alignItems: 'center', justifyContent: 'center'},
  // Figma: content 269 wide, top padding 16, gap 16; kept inside the flat sides of the hexagon.
  card: {alignItems: 'center', gap: 16, maxWidth: HEX_W - 64, paddingTop: 16},
  avatar: {width: 120, height: 120, alignItems: 'center', justifyContent: 'center'},
  texts: {alignItems: 'center', gap: 4},
  name: {color: colors.text, textAlign: 'center'},
  body: {gap: 18, maxWidth: HEX_W},
  bodyText: {color: colors.text, textAlign: 'center'},
  footer: {alignItems: 'center', paddingTop: 12},
  center: {textAlign: 'center'},
}));
