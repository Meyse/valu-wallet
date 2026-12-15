// Welcome to ValuMe (Figma C 2224:10985 and V4 2185:39957, 2185:40256; Max's review 2026-12-15):
// the end of "I'm new to Valu". The V4 hexagon card (293 x 326, hexagon.svg of the spec): fill black
// at 32 %, a 4 pt stroke inside the edge in the chosen profile colour. In it the photo (or, with no
// photo, the emoji on its colour), the profile name, the Valu ID with "Registering" until the chain
// has it, and the emoji chip. A short text and "Get started", which ends onboarding (Home opens).
// The chain is checked while this screen shows (state/valuIdClaim.js useValuIdRecheck); after the
// user leaves, Home and the Profile tab keep checking. No way back.
// Large system text: the hexagon frame is left out, so the name and the photo are never cut.
// A short phone (QA 2, 360 x 640): the hexagon card is made smaller (down to HEX_SCALE_MIN) so the
// text and "Get started" show with it; below that the screen scrolls (the scroll bar shows).
import React, {useRef, useState} from 'react';
import {ScrollView, StyleSheet, View} from 'react-native';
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
import {ID_REFUSALS} from '../../credentials/freeValuId';
import {ROUTES} from '../../logic/steps';
import {useOnboarding} from '../OnboardingContext';
import {CenteredTitle, ValuIdLine, useNoWayBack} from '../profileParts';
import {colors, type} from '../../theme/tokens';

export const HEX_W = 293;
export const HEX_H = 326;
// The Figma "Hex" node (2185:39963), a pointy-top hexagon with rounded corners, in a 293 x 326 box.
const HEX_PATH =
  'M119.011 10.5005C129.025 4.7486 134.033 1.8727 139.356 0.747C144.066 -0.249 148.934 -0.249 153.644 0.747C158.967 1.8727 163.975 4.7486 173.989 10.5005L265.511 63.0672C275.525 68.8191 280.533 71.695 284.174 75.7185C287.396 79.2785 289.83 83.4725 291.318 88.028C293 93.178 293 98.93 293 110.433V215.567C293 227.07 293 232.822 291.318 237.972C289.83 242.527 287.396 246.721 284.174 250.281C280.533 254.305 275.525 257.181 265.511 262.933L173.989 315.5C163.975 321.251 158.967 324.127 153.644 325.253C148.934 326.249 144.066 326.249 139.356 325.253C134.033 324.127 129.025 321.251 119.011 315.5L27.4891 262.933C17.4747 257.181 12.4675 254.305 8.8259 250.281C5.6038 246.721 3.1698 242.527 1.6818 237.972C0 232.822 0 227.07 0 215.567V110.433C0 98.93 0 93.178 1.6818 88.028C3.1698 83.4725 5.6038 79.2785 8.8259 75.7185C12.4675 71.695 17.4747 68.8191 27.4891 63.0672L119.011 10.5005Z';
const AVATAR = 112;

// The hexagon: the fill, and the stroke drawn 8 wide inside a clip of the shape (4 pt inside).
export function Hexagon({color}) {
  return (
    <Svg width={HEX_W} height={HEX_H} viewBox={`0 0 ${HEX_W} ${HEX_H}`} style={StyleSheet.absoluteFill} accessible={false}>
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

  const card = (
    <View style={styles.card}>
      <View style={styles.avatar} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        {photo ? <ProfilePhoto size={AVATAR} uri={photo} /> : <ProfileIcon icon={icon} size={AVATAR} />}
      </View>
      <View style={styles.texts}>
        <Text style={[type.label, styles.name]} numberOfLines={2} testID="welcome-done-name">
          {name}
        </Text>
        <ValuIdLine valuId={valuId} testID="welcome-done-id" />
      </View>
      {refused ? <ErrorText style={styles.center}>{ID_REFUSALS[stored.refusal] ?? ID_REFUSALS.failed}</ErrorText> : null}
      <ProfileIcon icon={icon} size={48} />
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
          {stacked ? (
            card
          ) : (
            <View style={{width: HEX_W * scale, height: HEX_H * scale}} testID="welcome-done-hexagon">
              <View style={[styles.hex, styles.hexScaled, {left: (HEX_W * scale - HEX_W) / 2, top: (HEX_H * scale - HEX_H) / 2, transform: [{scale}]}]}>
                <Hexagon color={icon?.color ?? colors.textMuted} />
                {card}
              </View>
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
  hexScaled: {position: 'absolute'},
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
