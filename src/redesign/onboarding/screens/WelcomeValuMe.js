// Welcome to ValuMe (Figma ap-23; Max 2026-12-15): the end of "I'm new to Valu". The photo, the name
// and the icon in a hexagon drawn in the icon's color, a short text and "Get started", which ends
// onboarding (Home opens). No Valu@ address line: this build has no VerusID step. No way back.
// Large system text: the hexagon frame is left out, so the name and the photo are never cut.
import React, {useRef, useState} from 'react';
import {ScrollView, StyleSheet, View} from 'react-native';
import Svg, {Polygon} from 'react-native-svg';
import {Text, useStacked} from '../../components/Text';
import ValuButton from '../../components/ValuButton';
import {FadeView, useBottomGap, useColumnWidth, useTopBarTop} from '../../components/Layout';
import {ProfileIcon, useShownProfile} from '../../accounts/AccountUi';
import {setHoldOnboarding} from '../../state/redesignState';
import {useOnboarding} from '../OnboardingContext';
import {CenteredTitle, ProfileAvatar, useNoWayBack} from '../profileParts';
import {colors, type} from '../../theme/tokens';

const HEX_W = 290;
const HEX_H = 324;
// A hexagon with flat sides left and right and a point at the top and the bottom.
const hexPoints = (w, h, inset) => {
  const x0 = inset;
  const x1 = w - inset;
  const cx = w / 2;
  const y0 = inset;
  const y1 = h - inset;
  const q = (h - 2 * inset) / 4;
  return `${cx},${y0} ${x1},${y0 + q} ${x1},${y1 - q} ${cx},${y1} ${x0},${y1 - q} ${x0},${y0 + q}`;
};

export default function WelcomeValuMe({navigation}) {
  const ob = useOnboarding();
  const top = useTopBarTop();
  const bottomGap = useBottomGap();
  const column = useColumnWidth();
  const stacked = useStacked();
  const {name, icon, photo} = useShownProfile();
  const leaving = useRef(false);
  const [going, setGoing] = useState(false);
  useNoWayBack(navigation, leaving);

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
      <ProfileAvatar photo={photo} size={112} />
      <Text style={[type.label, styles.name]} numberOfLines={2} testID="welcome-done-name">
        {name}
      </Text>
      <ProfileIcon icon={icon} size={48} />
    </View>
  );

  return (
    <FadeView style={styles.root}>
      <ScrollView
        contentContainerStyle={[styles.scroll, {paddingTop: top + 24}]}
        showsVerticalScrollIndicator={false}>
        <View style={[styles.column, {width: column}]}>
          <CenteredTitle>Welcome to ValuMe</CenteredTitle>
          {stacked ? (
            card
          ) : (
            <View style={styles.hex}>
              <Svg width={HEX_W} height={HEX_H} style={StyleSheet.absoluteFill} accessible={false}>
                <Polygon points={hexPoints(HEX_W, HEX_H, 3)} fill={colors.surfaceCard} stroke={icon?.color ?? colors.border} strokeWidth={4} strokeLinejoin="round" />
              </Svg>
              {card}
            </View>
          )}
          <View style={styles.texts}>
            <Text style={[type.bodyLarge, styles.body]}>ValuMe is the home of your digital identity. You control it.</Text>
            <Text style={[type.bodyLarge, styles.body]}>You can add another profile at any time.</Text>
          </View>
        </View>
      </ScrollView>
      <View style={[styles.footer, {paddingBottom: bottomGap}]}>
        <View style={{width: column}}>
          <ValuButton label="Get started" onPress={getStarted} loading={going} testID="welcome-done-start" />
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
  card: {alignItems: 'center', gap: 12, maxWidth: HEX_W - 56},
  name: {color: colors.text, textAlign: 'center'},
  texts: {gap: 16},
  body: {color: colors.textSecondary, textAlign: 'center'},
  footer: {alignItems: 'center', paddingTop: 12},
});
