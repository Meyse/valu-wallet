// Create 06 Creating wallet. Then the identity check step (VerifyIdentity.js), which ends with
// Create 07 Wallet ready (sheet). Creation reuses createProfileFromSeed
// unchanged: it derives the keys, encrypts the seed with the password, stores the biometric
// password when asked, and signs the account in. On the create path the 24 words are made here, with
// the app's existing generator (getKey(256)), and the user does not see them: the backup comes
// later, inside the wallet (round 5). The wallet is recorded as "not backed up".
import React, {useEffect, useRef, useState} from 'react';
import {StyleSheet, View} from 'react-native';
import {Text} from '../../components/Text';
import {useDispatch, useStore} from 'react-redux';
import {CommonActions} from '@react-navigation/native';
import Animated, {
  Easing,
  cancelAnimation,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';
import {FadeView, LogoTile, useBottomGap, useColumnWidth} from '../../components/Layout';
import Icon from '../../components/Icon';
import ValuButton, {TextLink} from '../../components/ValuButton';
import {colors, type} from '../../theme/tokens';
import {hashAccountId} from '../../../utils/crypto/hash';
import {setHoldOnboarding} from '../../state/redesignState';
import {createWallet} from '../createWallet';
import {ROUTES, nextRoute} from '../../logic/steps';
import {useOnboarding} from '../OnboardingContext';
import {useReduceMotion} from '../../components/stackMotion';
import {afterSecureScreens} from '../../components/useSecureScreen';
import {lockWallet} from '../../accounts/accountActions';
import {defaultProfileName, readableIdName} from '../../logic/profileName';
import {startValuIdClaim} from '../../state/valuIdClaim';

// "I'm new to Valu": how many default names Creating tries when the phone already holds one that
// the store did not list.
const NAME_TRIES = 20;

export function Spinner() {
  const r = useSharedValue(0);
  // Reduce Motion / Remove animations (accessibility rule 11): a still indicator. The text above says the
  // wallet is being created. Follows the setting while the screen is open.
  const reduceMotion = useReduceMotion();
  useEffect(() => {
    if (reduceMotion) {
      cancelAnimation(r);
      r.value = 0;
      return undefined;
    }
    r.value = withRepeat(withTiming(360, {duration: 900, easing: Easing.linear}), -1);
    return () => cancelAnimation(r);
  }, [r, reduceMotion]);
  const style = useAnimatedStyle(() => ({transform: [{rotate: `${r.value}deg`}]}));
  return (
    <Animated.View style={style} accessibilityRole="progressbar" accessibilityLabel="Creating your wallet">
      <Icon name="spinner" />
    </Animated.View>
  );
}

export default function Creating({navigation}) {
  const ob = useOnboarding();
  const dispatch = useDispatch();
  const store = useStore();
  const column = useColumnWidth();
  const bottomGap = useBottomGap();
  // 'creating' | 'error' (no wallet saved) | 'saved' (wallet saved, but it did not open)
  const [phase, setPhase] = useState('creating');
  const leaving = useRef(false);
  // "I'm new to Valu": default names that a stored profile holds (refused as a duplicate).
  const takenNames = useRef([]);
  // Add account (A3): the account opens at once and Home shows it (A4); no identity check step and
  // no "ready" sheet (the Home card asks for the check).
  const add = ob.mode === 'add';
  const leaveAdd = () => navigation.getParent()?.popTo('RedesignTabs', {screen: 'Home'});

  // No way back while the wallet is being made.
  useEffect(
    () =>
      navigation.addListener('beforeRemove', e => {
        if (!leaving.current) e.preventDefault();
      }),
    [navigation],
  );

  // The earlier steps hold their own copies of the phrase, the key and the password in their
  // component state. Once the wallet is saved, remove those routes and keep this one (same key,
  // so it stays mounted and the creation does not start again).
  const dropSecrets = () => {
    ob.reset();
    navigation.dispatch(state => {
      const here = state.routes[state.index];
      return CommonActions.reset({...state, routes: [here], index: 0});
    });
  };

  const create = async () => {
    if (ob.creationStarted.current) return;
    ob.creationStarted.current = true;
    setPhase('creating');
    // Keep the onboarding on screen while the new account signs in behind it.
    if (!add) setHoldOnboarding(true);
    // The name from V11 (already cut). The profile, its records and its backup file use it.
    // "I'm new to Valu" has no name step: the name of the Valu ID in readable form (or "My profile"
    // with no ID), which the user can change on Customize your profile (the shown name; the stored
    // one stays).
    const generated = !add && ob.path === 'create' && !ob.profileName;
    const choice = generated ? ob.valuIdChoice : null;
    const profileName = generated
      ? defaultProfileName(store.getState().authentication.accounts, takenNames.current, readableIdName(choice?.name))
      : ob.profileName;
    try {
      await createWallet(
        {
          mode: ob.mode,
          path: ob.path,
          profileName,
          secret: ob.secret,
          password: ob.password,
          seedHasZ: ob.seedHasZ,
          testProfile: ob.testProfile,
          useBiometrics: ob.useBiometrics,
          cloudBackupId: ob.cloudBackupId,
          cloudWalletId: ob.cloudWalletId,
        },
        {getState: store.getState, dispatch},
      );
      // An imported wallet already has a backup (the words, key, QR code, chip or cloud file): no
      // reminder. Its record was written or deleted above, before the wallet was made.
      // The phrase and the password are encrypted and stored now: drop the plain copies.
      dropSecrets();
      // The Valu ID chosen on Create your Valu ID: the keys exist now, so the claim starts, in the
      // background (state/valuIdClaim.js; Customize your profile shows a refusal).
      if (choice?.label) startValuIdClaim(choice.label, {getState: store.getState});
      if (add) {
        leaving.current = true;
        leaveAdd();
        return;
      }
      // The wallet is saved and signed in (createProfileFromSeed awaits initializeAccountData, which
      // puts the new account with its keys and session in the store): the identity check can use it.
      // The onboarding hold stays on until the check step ends. After an import, the phrase or key
      // screen is removed by dropSecrets: go on after it.
      afterSecureScreens(() => {
        leaving.current = true;
        navigation.replace(nextRoute(ob.path, ROUTES.creating));
      });
    } catch (e) {
      ob.creationStarted.current = false;
      // A profile on the phone has this name (the store can miss it after a failed startup). No
      // record was changed: back to the name step, which shows "An account with this name already
      // exists." The phrase or key and the password stay for the next try.
      // A default name: try the next one (nothing was written for the refused name).
      if (e?.code === 'DUPLICATE_ACCOUNT' && generated) {
        takenNames.current.push(profileName);
        if (takenNames.current.length < NAME_TRIES) {
          create();
          return;
        }
        setPhase('error');
        return;
      }
      if (e?.code === 'DUPLICATE_ACCOUNT') {
        leaving.current = true;
        if (!add) setHoldOnboarding(false);
        navigation.popTo(ROUTES.name, {taken: profileName, at: Date.now()});
        return;
      }
      const made = store
        .getState()
        .authentication.accounts.some(a => a.accountHash === hashAccountId(profileName));
      // The wallet is saved (keys and encrypted seed are stored), but a later step failed: the
      // starting coins or the sign-in. Making it again would be a duplicate. Drop the plain phrase
      // and password at once: the user opens the wallet on the unlock screen, with a fresh unlock.
      if (made) dropSecrets();
      setPhase(made ? 'saved' : 'error');
    }
  };

  // The returning-user screen opens the saved wallet.
  const toUnlock = () => {
    leaving.current = true;
    ob.reset();
    if (add) lockWallet();
    else setHoldOnboarding(false);
  };

  useEffect(() => {
    create();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const backToStart = () => {
    leaving.current = true;
    // The wallet was not made: drop the phrase or key and the password of this attempt.
    ob.reset();
    ob.sheetReturn.current = null;
    if (add) {
      navigation.getParent()?.goBack();
      return;
    }
    setHoldOnboarding(false);
    navigation.popToTop();
  };

  return (
    <FadeView style={styles.root}>
      <View style={styles.center}>
        <View style={[styles.group, {width: Math.min(298, column)}]}>
          <LogoTile />
          {phase === 'creating' ? (
            <>
              <View style={styles.copy}>
                <Text style={[type.title, styles.text]} accessibilityRole="header">
                  Creating your wallet
                </Text>
                <Text style={[type.bodyLarge, styles.text]}>This takes a few seconds.</Text>
              </View>
              <Spinner />
            </>
          ) : null}
          {phase === 'error' ? (
            <View style={styles.copy}>
              <Text style={[type.title, styles.text]} accessibilityRole="header">
                Wallet not created
              </Text>
              <Text style={[type.bodyLarge, styles.text]}>Something went wrong. Try again.</Text>
            </View>
          ) : null}
          {phase === 'saved' ? (
            <View style={styles.copy}>
              <Text style={[type.title, styles.text]} accessibilityRole="header">
                Wallet saved
              </Text>
              <Text style={[type.bodyLarge, styles.text]}>
                Your wallet is saved on this phone, but it did not open. Unlock it to continue.
              </Text>
            </View>
          ) : null}
        </View>
      </View>
      {phase === 'saved' ? (
        <View style={[styles.actions, {paddingBottom: bottomGap}]}>
          <View style={{width: column, gap: 6}}>
            <ValuButton label="Unlock wallet" onPress={toUnlock} testID="creating-unlock" />
          </View>
        </View>
      ) : null}
      {phase === 'error' ? (
        <View style={[styles.actions, {paddingBottom: bottomGap}]}>
          <View style={{width: column, gap: 6}}>
            <ValuButton label="Try again" onPress={create} testID="creating-retry" />
            <TextLink label="Start again" onPress={backToStart} testID="creating-restart" />
          </View>
        </View>
      ) : null}
    </FadeView>
  );
}

const styles = StyleSheet.create({
  root: {flex: 1},
  center: {position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center'},
  group: {alignItems: 'center', gap: 40},
  copy: {alignItems: 'center', gap: 16},
  text: {color: colors.text, textAlign: 'center'},
  actions: {position: 'absolute', left: 0, right: 0, bottom: 0, alignItems: 'center'},
});
