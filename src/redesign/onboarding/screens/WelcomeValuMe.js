// Welcome to ValuMe (Figma C 2224:10985 and V4 2185:39957, 2185:40256; Max's review 2026-12-15):
// the end of "I'm new to Valu". The V4 hexagon card (293 x 326, hexagon.svg of the spec): fill black
// at 32 %, a 4 pt stroke inside the edge in the chosen profile colour. In it the photo (or, with no
// photo, the emoji on its colour), the profile name, the Valu ID with "Registering" until the chain
// has it, and the emoji chip. A short text and "Get started", which ends onboarding (Home opens).
// The chain is checked while this screen shows (state/valuIdClaim.js useValuIdRecheck); after the
// user leaves, Home and the Profile tab keep checking. No way back.
// Large system text: the hexagon frame is left out, so the name and the photo are never cut.
// A short phone (QA 2, 360 x 640): the hexagon, the photo, the icon and the gaps are made smaller
// (down to HEX_SCALE_MIN) so the text and "Get started" show with them; the texts keep their size
// (never under the accessibility minimum). Below that the screen scrolls (the scroll bar shows).
import React, {useRef, useState} from 'react';
import {Platform, ScrollView, StyleSheet, View, useWindowDimensions} from 'react-native';
import Svg, {ClipPath, Defs, G, Path} from 'react-native-svg';
import {Text, useStacked} from '../../components/Text';
import {useSelector} from 'react-redux';
import ValuButton, {TextLink} from '../../components/ValuButton';
import {ErrorText, FadeView, useBottomGap, useColumnWidth, useTopBarTop} from '../../components/Layout';
import {ProfileIcon, ProfilePhoto, useShownProfile} from '../../accounts/AccountUi';
import {setHoldOnboarding} from '../../state/redesignState';
import {useValuIdRecheck} from '../../state/valuIdClaim';
import {useProfileLook} from '../../state/profileLook';
import {HEX_SCALE_MIN, hexScaleFor} from '../../components/shortScreen';
import {HEX_H, HEX_PATH, HEX_W} from '../../components/hexPath';

export {HEX_H, HEX_W};
import {ID_REFUSALS} from '../../credentials/freeValuId';
import {ROUTES} from '../../logic/steps';
import {useOnboarding} from '../OnboardingContext';
import {CenteredTitle, ValuIdLine, useNoWayBack} from '../profileParts';
import {colors, type} from '../../theme/tokens';

const AVATAR = 112;
const IS_IOS = Platform.OS === 'ios';
// iOS, larger text (QA, SE at the largest standard size): the hexagon stays, at full size (the texts
// do not shrink, so the card keeps its room and the screen scrolls). From the accessibility sizes on
// the card is wider than any hexagon, so the frame is left out as before.
export const HEX_TEXT_MAX = 1.5;

// The hexagon: the fill, and the stroke drawn 8 wide inside a clip of the shape (4 pt inside).
export function Hexagon({color, scale = 1}) {
  return (
    <Svg width={HEX_W * scale} height={HEX_H * scale} viewBox={`0 0 ${HEX_W} ${HEX_H}`} style={StyleSheet.absoluteFill} accessible={false}>
      <Defs>
        <ClipPath id="hexClip">
          <Path d={HEX_PATH} />
        </ClipPath>
      </Defs>
      <G clipPath="url(#hexClip)">
        <Path d={HEX_PATH} fill="#000000" fillOpacity={0.32} />
        <Path d={HEX_PATH} fill="none" stroke={color} strokeWidth={8} />
      </G>
    </Svg>
  );
}

export default function WelcomeValuMe({navigation}) {
  const ob = useOnboarding();
  const top = useTopBarTop();
  const bottomGap = useBottomGap();
  const column = useColumnWidth();
  const stacked = useStacked();
  const fontScale = useWindowDimensions().fontScale;
  // The frame: always on iOS up to HEX_TEXT_MAX; Android as before (left out with large text).
  const framed = IS_IOS ? fontScale <= HEX_TEXT_MAX : !stacked;
  // The icon once (iOS): the large one is the icon when there is no photo, so the small chip comes only with a photo.
  const chip = IS_IOS ? !!photo && !stacked : true;
  const {name, icon, photo, valuId} = useShownProfile();
  // A claim refused after Customize your profile (it runs in the background): say so here, with
  // the way to another Valu ID (Create your Valu ID in retry mode, then back here).
  const accountHash = useSelector(state => state.authentication.activeAccount?.accountHash ?? null);
  const stored = useProfileLook(accountHash)?.valuId;
  const refused = stored?.status === 'refused';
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
    if (stacked) return;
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

  // The scale of the pictures and gaps in the card (1 with large text: no hexagon then).
  const shown = stacked ? 1 : scale;
  const card = (
    <View style={[styles.card, {gap: 16 * shown, maxWidth: (HEX_W - 64) * shown, paddingTop: 16 * shown}]}>
      <View style={[styles.avatar, {width: 120 * shown, height: 120 * shown}]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        {photo ? <ProfilePhoto size={Math.round(AVATAR * shown)} uri={photo} /> : <ProfileIcon icon={icon} size={Math.round(AVATAR * shown)} />}
      </View>
      <View style={styles.texts}>
        <Text style={[type.label, styles.name]} numberOfLines={2} testID="welcome-done-name">
          {name}
        </Text>
        <ValuIdLine valuId={valuId} testID="welcome-done-id" />
      </View>
      {refused ? <ErrorText style={styles.center}>{ID_REFUSALS[stored.refusal] ?? ID_REFUSALS.failed}</ErrorText> : null}
      {chip ? <ProfileIcon icon={icon} size={Math.round(48 * shown)} /> : null}
    </View>
  );

  return (
    <FadeView style={styles.root}>
      <ScrollView
        contentContainerStyle={[styles.scroll, {paddingTop: top + 24}]}
        showsVerticalScrollIndicator={stacked || scale <= HEX_SCALE_MIN}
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
          <CenteredTitle>Welcome to ValuMe</CenteredTitle>
          {!framed ? (
            card
          ) : (
            <View style={[styles.hex, {width: HEX_W * scale, height: HEX_H * scale}]} testID="welcome-done-hexagon">
              <Hexagon color={icon?.color ?? colors.textMuted} scale={scale} />
              {card}
            </View>
          )}
          <View style={styles.body}>
            <Text style={[type.body, styles.bodyText]}>Welcome to ValuMe, the home of your digital identity and self sovereignty.</Text>
            <Text style={[type.body, styles.bodyText]}>You can add or create a new ID at any time.</Text>
          </View>
        </View>
      </ScrollView>
      <View style={[styles.footer, {paddingBottom: bottomGap}]}>
        <View style={{width: column, gap: 6}}>
          <ValuButton label="Get started" onPress={getStarted} loading={going} testID="welcome-done-start" />
          {refused && !going ? (
            <TextLink label="Choose another Valu ID" onPress={() => navigation.navigate(ROUTES.valuId, {retry: true})} testID="welcome-done-other-id" />
          ) : null}
        </View>
      </View>
    </FadeView>
  );
}

const styles = StyleSheet.create({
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
});
