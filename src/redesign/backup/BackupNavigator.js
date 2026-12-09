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
import {colors} from '../theme/tokens';
import OnboardingBackground, {useBackgroundControls} from '../components/OnboardingBackground';
import {SCENES} from '../components/gradientMorph';
import {glassStackOptions} from '../components/stackMotion';
import {ContentFadeContext, SharedBackGlass, SharedBackGlassContext} from '../components/Layout';
import {BACKUP_ROUTES, BackupProvider} from './BackupContext';
import ChooseWay from './screens/ChooseWay';
import WritePhrase from './screens/WritePhrase';
import VerifyPhrase from './screens/VerifyPhrase';
import ChipPassword from './screens/ChipPassword';
import CloudPassword from './screens/CloudPassword';
import CloudSaving from './screens/CloudSaving';
import {cloudCopy, useCloudStore} from '../cloud/useCloudStore';

const Stack = createStackNavigator();

// If the cloud store is not known after this time, the cover shows (the dark screen of before), so
// the clear card never looks like a frozen tab.
const SLOW_STORE_MS = 1500;
const COVER_MS = 250;

// Paper: 04 uses the hero glow; the words and chip screens the dense header.
const SCENE_FOR = {
  [BACKUP_ROUTES.choose]: SCENES.hero,
  [BACKUP_ROUTES.words]: SCENES.dense,
  [BACKUP_ROUTES.verify]: SCENES.dense,
  [BACKUP_ROUTES.chip]: SCENES.dense,
  [BACKUP_ROUTES.cloudPassword]: SCENES.dense,
  [BACKUP_ROUTES.cloudSaving]: SCENES.hero,
};

export default function BackupNavigator({navigation}) {
  const theme = useTheme();
  const clearTheme = useMemo(
    () => ({...theme, dark: true, colors: {...theme.colors, background: 'transparent'}}),
    [theme],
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
  const sheetOnly = route === BACKUP_ROUTES.choose && (cloud.mode == null ? !slow : cloud.mode !== 'none');
  const cover = useSharedValue(0);
  const coverStyle = useAnimatedStyle(() => ({opacity: cover.value}));
  // The card of this flow has ended its transition in (HomeShell stack). Only then may a sheet open:
  // the sheet takes a picture of the Home shell root (Sheet.js), and a picture while the card still
  // moves can make UIKit fail (UIViewControllerHierarchyInconsistency). The stack emits
  // transitionStart in the same commit as this mount when the card moves; when it does not (no
  // animation), the sheet may open on the next frame.
  const [entered, setEntered] = useState(false);
  useEffect(() => {
    let moving = false;
    const offStart = navigation.addListener('transitionStart', e => {
      if (!e.data?.closing) moving = true;
    });
    const offEnd = navigation.addListener('transitionEnd', e => {
      if (!e.data?.closing) setEntered(true);
    });
    const frame = requestAnimationFrame(() => {
      if (!moving) setEntered(true);
    });
    return () => {
      cancelAnimationFrame(frame);
      offStart();
      offEnd();
    };
  }, [navigation]);

  useEffect(() => {
    background.fadeTo(1, 600);
    const timer = setTimeout(() => setSlow(true), SLOW_STORE_MS);
    return () => {
      clearTimeout(fallback.current);
      clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // A lane fades the cover in and Back fades it out again. The screen without cloud gets it at once:
  // it comes in with the card, as before.
  const onChoose = route === BACKUP_ROUTES.choose;
  useEffect(() => {
    if (!sheetOnly && onChoose) cover.value = 1;
    else cover.value = withTiming(sheetOnly ? 0 : 1, {duration: COVER_MS});
  }, [sheetOnly, onChoose, cover]);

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
    pending.current = name;
    clearTimeout(fallback.current);
    fallback.current = setTimeout(applyScene, 150);
  };

  const finish = useCallback(() => navigation.goBack(), [navigation]);

  return (
    <BackupProvider accountHash={accountHash} finish={finish} cloud={cloud} entered={entered}>
      <StatusBar barStyle="light-content" />
      {/* The root takes the touches also while it is clear: the tab under it does not react
          before the sheet is up (not flattened away: collapsable). */}
      <View collapsable={false} style={styles.root}>
        <Animated.View pointerEvents="none" style={[styles.cover, coverStyle]}>
          <OnboardingBackground scene={background.scene} opacity={background.opacity} />
        </Animated.View>
        <ThemeProvider value={clearTheme}>
          <SharedBackGlass visible={showBack} />
          <ContentFadeContext.Provider value={true}>
            <SharedBackGlassContext.Provider value={true}>
              <Stack.Navigator
                initialRouteName={BACKUP_ROUTES.choose}
                screenOptions={glassStackOptions}
                screenListeners={({route}) => ({
                  focus: () => onFocus(route.name),
                  transitionStart: applyScene,
                })}>
                <Stack.Screen name={BACKUP_ROUTES.choose} component={ChooseWay} />
                <Stack.Screen name={BACKUP_ROUTES.words} component={WritePhrase} />
                <Stack.Screen name={BACKUP_ROUTES.verify} component={VerifyPhrase} />
                <Stack.Screen name={BACKUP_ROUTES.chip} component={ChipPassword} />
                <Stack.Screen name={BACKUP_ROUTES.cloudPassword} component={CloudPassword} />
                <Stack.Screen
                  name={BACKUP_ROUTES.cloudSaving}
                  component={CloudSaving}
                  options={{gestureEnabled: false}}
                />
              </Stack.Navigator>
            </SharedBackGlassContext.Provider>
          </ContentFadeContext.Provider>
        </ThemeProvider>
      </View>
    </BackupProvider>
  );
}

const styles = StyleSheet.create({
  root: {flex: 1},
  cover: {...StyleSheet.absoluteFillObject, backgroundColor: colors.surface},
});
