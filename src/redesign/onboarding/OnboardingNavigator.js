// Redesigned onboarding (Paper p-2-0: create 01-08, import 01-04). The shared background is mounted once here, behind the
// stack, so its clock never resets on navigation. Screens have transparent cards.
import React, {useEffect, useMemo, useRef, useState} from 'react';
import {Platform, StatusBar, View} from 'react-native';
import {TextInput} from '../components/Text';
import {createStackNavigator} from '@react-navigation/stack';
import {useSelector, useStore} from 'react-redux';
import {ThemeProvider, useTheme} from '@react-navigation/native';
import {themedStyles, useBarStyle, useScheme} from '../theme/theme';
import OnboardingBackground, {useBackgroundControls} from '../components/OnboardingBackground';
import {SCENES} from '../components/gradientMorph';
import {useGlassStackOptions} from '../components/stackMotion';
import {BackdropSourceContext} from '../components/Sheet';
import {SheetHost} from '../components/systemSheet';
import {ContentFadeContext, SharedBack} from '../components/Layout';
import {ROUTES} from '../logic/steps';
import {addProfileIsTest} from '../accounts/addProfileNetwork';
import {refreshBiometry} from '../logic/biometryCache';
import {OnboardingProvider, useOnboarding} from './OnboardingContext';
import {useDeeplinkForward} from '../state/useDeeplinkForward';
import {useHoldOnboarding} from '../state/redesignState';
import Welcome from './screens/Welcome';
import CreateValuId from './screens/CreateValuId';
import ImportPhrase from './screens/ImportPhrase';
import ImportKey from './screens/ImportKey';
import ImportNfcPassword from './screens/ImportNfcPassword';
import ImportCloud from './screens/ImportCloud';
import ScanQr from './screens/ScanQr';
import CreatePassword from './screens/CreatePassword';
import UseFaceId from './screens/UseFaceId';
import LockWallet from './screens/LockWallet';
import {probeDeviceLock} from './deviceLockProbe';
import Creating from './screens/Creating';
import VerifyIdentity from './screens/VerifyIdentity';
import CustomizeProfile from './screens/CustomizeProfile';
import WelcomeValuMe from './screens/WelcomeValuMe';

const Stack = createStackNavigator();

// The background scene of each screen, from its Paper artboard (see gradientMorph.js).
export const SCENE_FOR = {
  [ROUTES.welcome]: SCENES.start,
  [ROUTES.valuId]: SCENES.dense,
  [ROUTES.importPhrase]: SCENES.dense,
  [ROUTES.importKey]: SCENES.dense,
  [ROUTES.importNfcPassword]: SCENES.dense,
  [ROUTES.importCloud]: SCENES.dense,
  [ROUTES.lock]: SCENES.icon,
  [ROUTES.password]: SCENES.dense,
  [ROUTES.faceId]: SCENES.icon,
  [ROUTES.creating]: SCENES.hero,
  [ROUTES.verifyIdentity]: SCENES.icon,
  [ROUTES.profile]: SCENES.dense,
  [ROUTES.welcomeDone]: SCENES.hero,
};

function BiometryProbe() {
  const ob = useOnboarding();
  useEffect(() => {
    let alive = true;
    // Also fills the biometry cache (logic/biometryCache.js) for the Account tab and Security.
    refreshBiometry()
      .catch(() => ({biometry: false}))
      .then(r => {
        if (!alive) return null;
        ob.setBiometry(r);
        // "Lock your wallet" (option B): can this phone do it? Not in Add profile (it has no lock
        // step: the new account uses the session's lock).
        if (ob.mode === 'add') return null;
        return probeDeviceLock({biometry: r}).then(
          lock => alive && ob.setDeviceLock(lock),
        );
      })
      .catch(() => alive && ob.setDeviceLock({supported: false, reason: 'unavailable', biometric: false}));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return null;
}

// The first text field of the app costs the UI thread about 140 ms to create (measured on the iOS
// simulator, Release). Without this, that cost lands in the first frames of the move to Create
// password. One hidden, inert secure field on the start screen pays it before the user taps.
function TextFieldWarmup() {
  const styles = useStyles();
  if (Platform.OS !== 'ios') return null;
  return (
    <View style={styles.warmup} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <TextInput accessible={false} editable={false} secureTextEntry textContentType="oneTimeCode" style={styles.warmup} />
    </View>
  );
}

// Steps without the back button: the shared glass circle hides there. The identity check step and
// the profile steps after it come after the wallet is made: no way back.
const NO_BACK = [ROUTES.welcome, ROUTES.creating, ROUTES.verifyIdentity, ROUTES.profile, ROUTES.welcomeDone];

function Screens({background, onRoute, add, path}) {
  const stackOptions = useGlassStackOptions();
  // The glow starts with the card. "focus" comes before the card starts to move (the new screen
  // mounts first), so it only names the scene; "transitionStart" applies it. Screens that open
  // without a transition (the first screen, the end of a swipe back) apply it from the fallback.
  const pending = useRef(null);
  const fallback = useRef(null);
  const applyScene = () => {
    clearTimeout(fallback.current);
    const name = pending.current;
    if (!name) return;
    pending.current = null;
    // No glow on the camera screen (DESIGN.md): it fades where it is.
    if (name === ROUTES.scanQr) background.setScene({strength: 0});
    // Add profile shows no logo on Welcome (only its sheet): no light behind an icon.
    else background.setScene(add && name === ROUTES.welcome ? SCENES.hero : SCENE_FOR[name] ?? SCENES.hero);
  };
  useEffect(() => () => clearTimeout(fallback.current), []);
  const onFocus = name => {
    onRoute(name);
    pending.current = name;
    clearTimeout(fallback.current);
    fallback.current = setTimeout(applyScene, 150);
    if (name !== ROUTES.welcome) background.fadeTo(1, 600);
  };
  return (
    <Stack.Navigator
      initialRouteName={ROUTES.welcome}
      screenOptions={stackOptions}
      screenListeners={({route}) => ({
        focus: () => onFocus(route.name),
        transitionStart: applyScene,
      })}>
      <Stack.Screen name={ROUTES.welcome} component={Welcome} initialParams={add ? {path} : undefined} />
      {add ? null : <Stack.Screen name={ROUTES.valuId} component={CreateValuId} />}
      <Stack.Screen name={ROUTES.importPhrase} component={ImportPhrase} />
      <Stack.Screen name={ROUTES.importKey} component={ImportKey} />
      <Stack.Screen name={ROUTES.importNfcPassword} component={ImportNfcPassword} />
      <Stack.Screen name={ROUTES.importCloud} component={ImportCloud} />
      <Stack.Screen name={ROUTES.scanQr} component={ScanQr} />
      {add ? null : <Stack.Screen name={ROUTES.lock} component={LockWallet} />}
      {add ? null : <Stack.Screen name={ROUTES.password} component={CreatePassword} />}
      {add ? null : <Stack.Screen name={ROUTES.faceId} component={UseFaceId} />}
      <Stack.Screen name={ROUTES.creating} component={Creating} options={{gestureEnabled: false}} />
      {add ? null : <Stack.Screen name={ROUTES.verifyIdentity} component={VerifyIdentity} options={{gestureEnabled: false}} />}
      {add ? null : <Stack.Screen name={ROUTES.profile} component={CustomizeProfile} options={{gestureEnabled: false}} />}
      {add ? null : <Stack.Screen name={ROUTES.welcomeDone} component={WelcomeValuMe} options={{gestureEnabled: false}} />}
    </Stack.Navigator>
  );
}

// mode 'add': Add account inside the app (HomeShell route RedesignAddAccount, params {path}). The
// same screens without Create password and Face ID; deep links stay with the Home shell.
export default function OnboardingNavigator({navigation, route: shellRoute, mode = 'onboarding'}) {
  const styles = useStyles();
  const add = mode === 'add';
  const addPath = shellRoute?.params?.path === 'import' ? 'import' : 'create';
  const openIsTest = useSelector(
    state => Object.keys(state.authentication.activeAccount?.testnetOverrides ?? {}).length > 0,
  );
  const root = useRef(null);
  const theme = useTheme();
  const dark = useScheme() === 'dark';
  const barStyle = useBarStyle();
  // The stack paints the theme background (light grey in this app); it must not cover the gradient.
  const clearTheme = useMemo(
    () => ({...theme, dark, colors: {...theme.colors, background: 'transparent'}}),
    [theme, dark],
  );
  const background = useBackgroundControls(add ? SCENES.hero : SCENES.start);
  const [route, setRoute] = useState(ROUTES.welcome);
  // "Restore from backup" on the unlock screen (option B): the onboarding opens while wallets are
  // on this phone. Read once, when the onboarding opens.
  const store = useStore();
  const [restoring] = useState(() => !add && (store.getState().authentication.accounts ?? []).length > 0);
  // While "Wallet ready" holds onboarding open, the account is signed in but the root stack has no
  // signed-in route yet: a deep link would not get back. It stays in the store, and Home opens it.
  const hold = useHoldOnboarding();
  // A request with a new sheet waits during the whole setup; Home opens it.
  useDeeplinkForward(hold || add ? null : navigation, {waiting: true});

  return (
    <BackdropSourceContext.Provider value={root}>
      <OnboardingProvider
        background={background}
        mode={mode}
        restoring={restoring}
        getAccounts={() => store.getState().authentication.accounts}
        initialPath={add ? addPath : 'create'}
        initialTestProfile={add && addProfileIsTest(shellRoute?.params?.testProfile, openIsTest)}>
        <BiometryProbe />
        <TextFieldWarmup />
        <StatusBar barStyle={barStyle} />
        <SheetHost>
        <View ref={root} collapsable={false} style={styles.root}>
          <OnboardingBackground scene={background.scene} opacity={background.opacity} iconY={background.iconY} />
          <ThemeProvider value={clearTheme}>
            <ContentFadeContext.Provider value={true}>
              <SharedBack visible={!NO_BACK.includes(route) || ((add || restoring) && route === ROUTES.welcome)}>
                <Screens background={background} onRoute={setRoute} add={add} path={addPath} />
              </SharedBack>
            </ContentFadeContext.Provider>
          </ThemeProvider>
        </View>
        </SheetHost>
      </OnboardingProvider>
    </BackdropSourceContext.Provider>
  );
}

const useStyles = themedStyles(colors => ({
  root: {flex: 1, backgroundColor: colors.surface},
  warmup: {position: 'absolute', width: 1, height: 1, opacity: 0, left: -10, top: -10},
}));
