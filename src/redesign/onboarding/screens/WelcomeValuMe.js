// Welcome to ValuMe (Figma ap-23; Max 2026-12-15): the end of "I'm new to Valu". The photo, the name,
// the free ValuID claimed on Customize your profile (with "Registering" until the chain has it,
// read every 20 s while this screen shows) and the icon, in a hexagon drawn in the icon's color, a
// short text and "Get started", which ends onboarding (Home opens). No ID line after Skip. No way
// back.
// Large system text: the hexagon frame is left out, so the name and the photo are never cut.
// A short screen (a 360 x 640 dp phone, Android QA 2026-12-15): a smaller hexagon, photo and icon,
// smaller gaps and body text, so the last line shows above "Get started" without scrolling. The
// content still scrolls (with its indicator) when it does not fit.
import React, {useEffect, useRef, useState} from 'react';
import {ScrollView, StyleSheet, View, useWindowDimensions} from 'react-native';
import Svg, {Polygon} from 'react-native-svg';
import {Text, useStacked} from '../../components/Text';
import ValuButton from '../../components/ValuButton';
import {FadeView, useBottomGap, useColumnWidth, useTopBarTop} from '../../components/Layout';
import {ProfileIcon, useShownProfile} from '../../accounts/AccountUi';
import {setHoldOnboarding} from '../../state/redesignState';
import {markValuIdRegistered} from '../../state/profileLook';
import {isIdRegistered} from '../../credentials/freeValuId';
import {useSelector} from 'react-redux';
import {useOnboarding} from '../OnboardingContext';
import {CenteredTitle, ProfileAvatar, useNoWayBack} from '../profileParts';
import {colors, type} from '../../theme/tokens';

// How often the screen asks the chain whether the ID is registered.
const ID_READ_MS = 20000;
const HEX_W = 290;
const HEX_H = 324;
// Below this window height the compact layout is used.
const COMPACT_HEIGHT = 720;
const COMPACT_SCALE = 0.72;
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
  const {height} = useWindowDimensions();
  const compact = height < COMPACT_HEIGHT;
  const hexW = Math.round(HEX_W * (compact ? COMPACT_SCALE : 1));
  const hexH = Math.round(HEX_H * (compact ? COMPACT_SCALE : 1));
  const bodyType = compact ? type.body : type.bodyLarge;
  const {name, icon, photo, valuId} = useShownProfile();
  const accountHash = useSelector(state => state.authentication.activeAccount?.accountHash);
  const ownerAddress = useSelector(state => {
    const account = state.authentication.activeAccount;
    return account?.keys?.[valuId?.network]?.vrpc?.addresses?.[0] ?? null;
  });
  const registering = valuId?.status === 'registering';
  useEffect(() => {
    if (!registering || !accountHash || !ownerAddress) return undefined;
    let alive = true;
    let timer = null;
    const read = async () => {
      const done = await isIdRegistered(valuId, ownerAddress);
      if (!alive) return;
      if (done) markValuIdRegistered(accountHash, valuId.identityAddress);
      else timer = setTimeout(read, ID_READ_MS);
    };
    timer = setTimeout(read, ID_READ_MS);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
    // valuId: a new object on each read of the look; its fields are the deps.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [registering, accountHash, ownerAddress, valuId?.identityAddress, valuId?.network, valuId?.label]);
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
    <View style={[styles.card, {maxWidth: hexW - 56}, compact && styles.cardCompact]}>
      <ProfileAvatar photo={photo} size={compact ? 64 : 112} />
      <Text style={[type.label, styles.name]} numberOfLines={2} testID="welcome-done-name">
        {name}
      </Text>
      {valuId ? (
        <View style={styles.id} accessible accessibilityLabel={`Your ID ${valuId.fqn}, ${registering ? 'registering' : 'registered'}`} testID="welcome-done-id">
          <Text style={[type.body, styles.idText]} numberOfLines={2}>
            {valuId.fqn}
          </Text>
          <Text style={[type.bodySmall, registering ? styles.idPending : styles.idDone]} accessibilityLiveRegion="polite">
            {registering ? 'Registering' : 'Registered'}
          </Text>
        </View>
      ) : null}
      <ProfileIcon icon={icon} size={compact ? 32 : 48} />
    </View>
  );

  return (
    <FadeView style={styles.root}>
      <ScrollView
        contentContainerStyle={[styles.scroll, {paddingTop: top + (compact ? 8 : 24)}]}
        showsVerticalScrollIndicator={compact || stacked}>
        <View style={[styles.column, {width: column}, compact && styles.columnCompact]}>
          <CenteredTitle>Welcome to ValuMe</CenteredTitle>
          {stacked ? (
            card
          ) : (
            <View style={[styles.hex, {width: hexW, height: hexH}]}>
              <Svg width={hexW} height={hexH} style={StyleSheet.absoluteFill} accessible={false}>
                <Polygon points={hexPoints(hexW, hexH, 3)} fill={colors.surfaceCard} stroke={icon?.color ?? colors.border} strokeWidth={4} strokeLinejoin="round" />
              </Svg>
              {card}
            </View>
          )}
          <View style={[styles.texts, compact && styles.textsCompact]}>
            <Text style={[bodyType, styles.body]}>ValuMe is the home of your digital identity. You control it.</Text>
            {registering ? (
              <Text style={[bodyType, styles.body]}>We are registering your ID. This takes about 5 minutes. You can use your wallet now.</Text>
            ) : null}
            <Text style={[bodyType, styles.body]} testID="welcome-done-more">
              You can add another profile at any time.
            </Text>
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
  columnCompact: {gap: 16},
  hex: {alignItems: 'center', justifyContent: 'center'},
  card: {alignItems: 'center', gap: 12},
  cardCompact: {gap: 6},
  name: {color: colors.text, textAlign: 'center'},
  id: {alignItems: 'center', gap: 2},
  idText: {color: colors.text, textAlign: 'center'},
  idPending: {color: colors.highlight, textAlign: 'center'},
  idDone: {color: colors.successSoft, textAlign: 'center'},
  texts: {gap: 16},
  textsCompact: {gap: 8},
  body: {color: colors.textSecondary, textAlign: 'center'},
  footer: {alignItems: 'center', paddingTop: 12},
});
