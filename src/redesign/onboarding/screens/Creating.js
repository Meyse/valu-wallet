// Create 06 Creating wallet. Then the identity check step (VerifyIdentity.js), which ends with
// Create 07 Wallet ready (sheet). Creation reuses createProfileFromSeed
// unchanged: it derives the keys, encrypts the seed with the password, stores the biometric
// password when asked, and signs the account in. On the create path the 24 words are made here, with
// the app's existing generator (getKey(256)), and the user does not see them: the backup comes
// later, inside the wallet (round 5). The wallet is recorded as "not backed up".
// The name (Max, 2026-12-17: onboarding asks none): "Profile 1" or the next free number
// (createWallet.js freeProfileName), picked here; a name that a creation of the same moment took
// first is picked again (at most NAME_TRIES). The user renames the profile on the Profile tab.
// Add profile after a recover way (A5, before 2026-12-17 on the name step): the wallet is first
// looked up among the profiles on the phone; one that holds it opens instead, with its sheet.
import React, {useEffect, useRef, useState} from 'react';
import {View} from 'react-native';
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
import {type} from '../../theme/tokens';
import {themedStyles} from '../../theme/theme';
import {hashAccountId} from '../../../utils/crypto/hash';
import {setHoldOnboarding} from '../../state/redesignState';
import {createWallet, freeProfileName, oneCreationAtATime, restoredShownName} from '../createWallet';
import {readStoredAccounts} from '../../../utils/asyncStore/authDataStorage';
import {publicIdsForSecret} from '../../accounts/walletIdentity';
import {accountHoldingWallet} from '../../accounts/accountList';
import {adoptCloudBackupIds} from '../../state/backupState';
import {useAccounts} from '../../accounts/AccountsContext';
import {ROUTES, nextRoute} from '../../logic/steps';
import {useOnboarding} from '../OnboardingContext';
import {useReduceMotion} from '../../components/stackMotion';
import {afterSecureScreens} from '../../components/useSecureScreen';
import {lockWallet} from '../../accounts/accountActions';
import {startValuIdClaim} from '../../state/valuIdClaim';
import {setValuIdOffer} from '../../state/profileLook';
import {startValuIdSearch} from '../../state/valuIdSearch';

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
    <Animated.View style={style} accessibilityRole="progressbar" accessibilityLabel="Creating your profile">
      <Icon name="spinner" />
    </Animated.View>
  );
}

const NAME_TRIES = 3;

// A5: the profile on the phone that holds the wallet of this secret, or null (also when the
// lookup failed: the creation then goes on, and storeUser still refuses a second copy by name).
async function profileHolding(secret) {
  try {
    const [ids, stored] = await Promise.all([publicIdsForSecret(secret), readStoredAccounts()]);
    return accountHoldingWallet(stored, ids);
  } catch (e) {
    return null;
  }
}

export default function Creating({navigation}) {
  const styles = useStyles();
  const ob = useOnboarding();
  const dispatch = useDispatch();
  const store = useStore();
  const column = useColumnWidth();
  const bottomGap = useBottomGap();
  // 'creating' | 'error' (no wallet saved) | 'saved' (wallet saved, but it did not open)
  const [phase, setPhase] = useState('creating');
  const leaving = useRef(false);
  // Add account (A3): the account opens at once and Home shows it (A4); no identity check step and
  // no "ready" sheet (the Home card asks for the check).
  const add = ob.mode === 'add';
  const accountsUi = useAccounts();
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
    // A5 (Add profile, recover): a profile on this phone holds this wallet already.
    if (add && ob.path === 'import') {
      const holder = await profileHolding(ob.secret);
      if (holder) {
        // A cloud restore of this wallet: the profile keeps the ids of the opened file, so its next
        // save does not make a second row in the restore list. A failed write only loses that.
        if (ob.cloudBackupId) {
          await adoptCloudBackupIds(holder.accountHash, {
            cloudBackupId: ob.cloudBackupId,
            cloudWalletId: ob.cloudWalletId,
          }).catch(() => {});
        }
        // The phrase or key is not needed: drop it, leave Add profile, open that profile.
        leaving.current = true;
        ob.reset();
        navigation.getParent()?.goBack();
        accountsUi?.showAlreadyHave(holder);
        return;
      }
    }
    // Keep the onboarding on screen while the new account signs in behind it.
    if (!add) setHoldOnboarding(true);
    // The name of the new profile: its records and its backup file use it (picked below).
    let profileName = null;
    // "I'm new to Valu": the Valu ID chosen on Choose your Valu ID, or none (Skip).
    const newUser = !add && ob.path === 'create';
    const choice = newUser ? ob.valuIdChoice : null;
    try {
      // One creation at a time (createWallet.js): no other creation can take the picked name, or
      // save under it, before this one has saved.
      await oneCreationAtATime(async () => {
        for (let tries = 1; ; tries += 1) {
          profileName = await freeProfileName();
          // A cloud restore shows the backup's name (made unique); null: the auto name.
          const shownName = ob.path === 'import' && ob.cloudName ? await restoredShownName(ob.cloudName) : null;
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
                // Android: the vault prompt of the Use Face ID step; the write asks again only without it.
                biometricHandle: ob.biometricHandle?.current ?? null,
                // "Lock your wallet" (option B): ob.password holds the phone lock secret.
                deviceLock: !add && ob.lockChoice === 'device',
                cloudBackupId: ob.cloudBackupId,
                cloudWalletId: ob.cloudWalletId,
                cloudBackupAt: ob.cloudBackupAt,
                shownName,
              },
              {getState: store.getState, dispatch},
            );
            break;
          } catch (e) {
            // Another creation took this name first. Nothing was written (createWallet checks the
            // name before its first write): pick the next free name.
            if (e?.code === 'DUPLICATE_ACCOUNT' && tries < NAME_TRIES) continue;
            throw e;
          }
        }
      });
      // An imported wallet already has a backup (the words, key, QR code, chip or cloud file): no
      // reminder. Its record was written or deleted above, before the wallet was made.
      // The phrase and the password are encrypted and stored now: drop the plain copies.
      dropSecrets();
      // The Valu ID chosen on Choose your Valu ID: the keys exist now, so the claim starts, in the
      // background (state/valuIdClaim.js; Welcome to Valu Wallet and Home show a refusal).
      if (choice?.label) startValuIdClaim(choice.label, {getState: store.getState});
      // Skip: Home offers "Create your Valu ID".
      else if (newUser) setValuIdOffer(hashAccountId(profileName));
      // A restored or recovered profile (cloud, phrase, key, QR, chip): its Valu ID is looked for on
      // the chain now, in the background, while the identity check step shows
      // (state/valuIdSearch.js). Only for this profile: the search drops its answer if another opens.
      if (ob.path === 'import' && store.getState().authentication.activeAccount?.accountHash === hashAccountId(profileName)) {
        startValuIdSearch({getState: store.getState});
      }
      if (add) {
        leaving.current = true;
        leaveAdd();
        return;
      }
      // The wallet is saved and signed in (createProfileFromSeed awaits initializeAccountData, which
      // puts the new account with its keys and session in the store): the identity check can use it.
      // The onboarding hold stays on until the check step ends. After an import, the phrase or key
      // screen is removed by dropSecrets: go on after it.
      // Skip of "Choose your Valu ID": no Valu ID, so no identity check step (Rule 1 of
      // state/oneIdPerApp.js, Max 2026-12-19): on to Customize your profile.
      const next = nextRoute(ob.path, ROUTES.creating);
      const after = next === ROUTES.verifyIdentity && newUser && !choice?.label ? nextRoute(ob.path, ROUTES.verifyIdentity) : next;
      afterSecureScreens(() => {
        leaving.current = true;
        navigation.replace(after);
      });
    } catch (e) {
      ob.creationStarted.current = false;
      const made =
        profileName != null &&
        store.getState().authentication.accounts.some(a => a.accountHash === hashAccountId(profileName));
      // The wallet is saved (keys and encrypted seed are stored), but a later step failed: the
      // starting coins or the sign-in. Making it again would be a duplicate. Drop the plain phrase
      // and password at once: the user opens the wallet on the unlock screen, with a fresh unlock.
      if (made) dropSecrets();
      // Skip, and the wallet is saved: Home still offers "Create your Valu ID" after the unlock.
      if (made && newUser && !choice?.label) setValuIdOffer(hashAccountId(profileName));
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
                  Creating your profile
                </Text>
                <Text style={[type.bodyLarge, styles.text]}>This takes a few seconds.</Text>
              </View>
              <Spinner />
            </>
          ) : null}
          {phase === 'error' ? (
            <View style={styles.copy}>
              <Text style={[type.title, styles.text]} accessibilityRole="header">
                Profile not created
              </Text>
              <Text style={[type.bodyLarge, styles.text]}>Something went wrong. Try again.</Text>
            </View>
          ) : null}
          {phase === 'saved' ? (
            <View style={styles.copy}>
              <Text style={[type.title, styles.text]} accessibilityRole="header">
                Profile saved
              </Text>
              <Text style={[type.bodyLarge, styles.text]}>
                Your profile is saved on this phone, but it did not open. Unlock Valu Wallet to continue.
              </Text>
            </View>
          ) : null}
        </View>
      </View>
      {phase === 'saved' ? (
        <View style={[styles.actions, {paddingBottom: bottomGap}]}>
          <View style={{width: column, gap: 6}}>
            <ValuButton label="Unlock Valu Wallet" onPress={toUnlock} testID="creating-unlock" />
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

const useStyles = themedStyles(colors => ({
  root: {flex: 1},
  center: {position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center'},
  group: {alignItems: 'center', gap: 40},
  copy: {alignItems: 'center', gap: 16},
  text: {color: colors.text, textAlign: 'center'},
  actions: {position: 'absolute', left: 0, right: 0, bottom: 0, alignItems: 'center'},
}));
