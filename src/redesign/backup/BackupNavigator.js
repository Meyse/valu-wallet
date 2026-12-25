// Backup inside the wallet (Paper p-5-0, Backup 04-08). A stack over the same shared gradient as
// onboarding, with the same screen motion. Opened from Home ("Back up now"), the Account tab
// (Recovery) and the debug row; it closes back to where it came from.
// With cloud, "Choose a way" is only a sheet over the tab under this transparent card (Paper Backup
// 04): the surface and the glow (the cover) show only on a screen of a lane, and on the screen
// without cloud. The sheets blur the root of the Home shell (AccountsContext), which holds the tab
// and this card, so the backdrop is what is on screen.
import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {StatusBar, StyleSheet, View} from 'react-native';
import Animated, {useAnimatedStyle, useSharedValue, withTiming} from 'react-native-reanimated';
import {createStackNavigator} from '@react-navigation/stack';
import {ThemeProvider, useTheme} from '@react-navigation/native';
import {useSelector} from 'react-redux';
import {themedStyles, useBarStyle, useScheme} from '../theme/theme';
import OnboardingBackground, {useBackgroundControls} from '../components/OnboardingBackground';
import {SCENES} from '../components/gradientMorph';
import {useGlassStackOptions} from '../components/stackMotion';
import {ContentFadeContext, SharedBack} from '../components/Layout';
import {BACKUP_ROUTES, BackupProvider} from './BackupContext';
import ChooseWay from './screens/ChooseWay';
import WritePhrase from './screens/WritePhrase';
import VerifyPhrase from './screens/VerifyPhrase';
import ShowSecret from './screens/ShowSecret';
import ChipPassword from './screens/ChipPassword';
import CloudPassword from './screens/CloudPassword';
import CloudSaving from './screens/CloudSaving';
import {cloudCopy, useCloudStore} from '../cloud/useCloudStore';
import {useCardEntered} from './useCardEntered';

const Stack = createStackNavigator();

// If the cloud store is not known after this time, the cover shows (the plain page of before), so
// the clear card never looks like a frozen tab.
const SLOW_STORE_MS = 1500;
const COVER_MS = 250;
// Back to the sheet: the cover stays until the lane card has closed (transitionEnd), or this long.
const LANE_CLOSE_MS = 800;

// Paper: 04 uses the hero glow; the words and chip screens the dense header.
const SCENE_FOR = {
  [BACKUP_ROUTES.choose]: SCENES.hero,
  [BACKUP_ROUTES.words]: SCENES.dense,
  [BACKUP_ROUTES.verify]: SCENES.dense,
  [BACKUP_ROUTES.secret]: SCENES.dense,
  [BACKUP_ROUTES.chip]: SCENES.dense,
  [BACKUP_ROUTES.cloudPassword]: SCENES.dense,
  [BACKUP_ROUTES.cloudSaving]: SCENES.hero,
};

export default function BackupNavigator({navigation}) {
  const styles = useStyles();
  const stackOptions = useGlassStackOptions();
  const theme = useTheme();
  const dark = useScheme() === 'dark';
  const barStyle = useBarStyle();
  const clearTheme = useMemo(
    () => ({...theme, dark, colors: {...theme.colors, background: 'transparent'}}),
    [theme, dark],
  );
  const accountHash = useSelector(state => state.authentication.activeAccount?.accountHash);
  const background = useBackgroundControls();
  const pending = useRef(null);
  const fallback = useRef(null);
  const [route, setRoute] = useState(BACKUP_ROUTES.choose);
  const store = useCloudStore();
  const cloud = useMemo(() => ({...store, copy: cloudCopy(store.store?.kind)}), [store]);
  // With cloud, "Choose a way" is a sheet (Paper Backup 04): no back button behind it. Saving has
  // no way back.
  const showBack =
    !(route === BACKUP_ROUTES.choose && cloud.mode !== 'none') && route !== BACKUP_ROUTES.cloudSaving;
  const [slow, setSlow] = useState(false);
  // A lane card is on screen, also while it closes after Back.
  const [lane, setLane] = useState(false);
  const laneTimer = useRef(null);
  const atChoose = useRef(true);
  const sheetOnly =
    !lane && route === BACKUP_ROUTES.choose && (cloud.mode == null ? !slow : cloud.mode !== 'none');
  const cover = useSharedValue(0);
  const coverStyle = useAnimatedStyle(() => ({opacity: cover.value}));
  // The card of this flow has ended its transition in (HomeShell stack): only then may a sheet open
  // (useCardEntered).
  const entered = useCardEntered(navigation);

  useEffect(() => {
    background.fadeTo(1, 600);
    const timer = setTimeout(() => setSlow(true), SLOW_STORE_MS);
    return () => {
      clearTimeout(fallback.current);
      clearTimeout(laneTimer.current);
      clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // A lane, and the screen without cloud, get the cover at once: the tab never shows through the
  // text of a screen that comes in. Back to the sheet fades it out once the lane card has closed, so
  // the tab never shows through the text of a screen that goes.
  useEffect(() => {
    cover.value = sheetOnly ? withTiming(0, {duration: COVER_MS}) : 1;
  }, [sheetOnly, cover]);

  // As onboarding: the glow starts with the card (transitionStart); the fallback covers a screen
  // that opens without a transition.
  const applyScene = () => {
    clearTimeout(fallback.current);
    const name = pending.current;
    if (!name) return;
    pending.current = null;
    background.setScene(SCENE_FOR[name] ?? SCENES.dense);
  };
  const onFocus = name => {
    setRoute(name);
    clearTimeout(laneTimer.current);
    atChoose.current = name === BACKUP_ROUTES.choose;
    if (!atChoose.current) setLane(true);
    else laneTimer.current = setTimeout(() => setLane(false), LANE_CLOSE_MS);
    pending.current = name;
    clearTimeout(fallback.current);
    fallback.current = setTimeout(applyScene, 150);
  };

  const finish = useCallback(() => navigation.goBack(), [navigation]);

  return (
    <BackupProvider accountHash={accountHash} finish={finish} cloud={cloud} entered={entered}>
      <StatusBar barStyle={barStyle} />
      {/* The root takes the touches also while it is clear: the tab under it does not react
          before the sheet is up (not flattened away: collapsable). */}
      <View collapsable={false} style={styles.root}>
        <Animated.View pointerEvents="none" style={[styles.cover, coverStyle]}>
          <OnboardingBackground scene={background.scene} opacity={background.opacity} />
        </Animated.View>
        <ThemeProvider value={clearTheme}>
          <ContentFadeContext.Provider value={true}>
            <SharedBack visible={showBack}>
              <Stack.Navigator
                initialRouteName={BACKUP_ROUTES.choose}
                screenOptions={stackOptions}
                screenListeners={({route}) => ({
                  focus: () => onFocus(route.name),
                  transitionStart: applyScene,
                  transitionEnd: e => {
                    // Only the close of the last lane card (back on "Choose a way").
                    if (e?.data?.closing && atChoose.current) setLane(false);
                  },
                })}>
                <Stack.Screen name={BACKUP_ROUTES.choose} component={ChooseWay} />
                <Stack.Screen name={BACKUP_ROUTES.words} component={WritePhrase} />
                <Stack.Screen name={BACKUP_ROUTES.verify} component={VerifyPhrase} />
                <Stack.Screen name={BACKUP_ROUTES.secret} component={ShowSecret} />
                <Stack.Screen name={BACKUP_ROUTES.chip} component={ChipPassword} />
                <Stack.Screen name={BACKUP_ROUTES.cloudPassword} component={CloudPassword} />
                <Stack.Screen
                  name={BACKUP_ROUTES.cloudSaving}
                  component={CloudSaving}
                  options={{gestureEnabled: false}}
                />
              </Stack.Navigator>
            </SharedBack>
          </ContentFadeContext.Provider>
        </ThemeProvider>
      </View>
    </BackupProvider>
  );
}

const useStyles = themedStyles(colors => ({
  root: {flex: 1},
  // absoluteFill, not absoluteFillObject: React Native 0.88 has no absoluteFillObject, and its spread
  // gave the cover no size, so the tab showed through every lane (QA 2026-12-09).
  cover: {...StyleSheet.absoluteFill, backgroundColor: colors.surface},
}));
