// Create 06 Creating wallet and Create 07 Wallet ready (sheet). Creation reuses createProfileFromSeed
// unchanged: it derives the keys, encrypts the seed with the password, stores the biometric
// password when asked, and signs the account in. On the create path the 24 words are made here, with
// the app's existing generator (getKey(256)), and the user does not see them: the backup comes
// later, inside the wallet (round 5). The wallet is recorded as "not backed up".
import React, {useEffect, useRef, useState} from 'react';
import {StyleSheet, Text, View, useWindowDimensions} from 'react-native';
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
import Sheet from '../../components/Sheet';
import Icon from '../../components/Icon';
import ValuButton, {TextLink} from '../../components/ValuButton';
import {colors, type} from '../../theme/tokens';
import {hashAccountId} from '../../../utils/crypto/hash';
import {setHoldOnboarding} from '../../state/redesignState';
import {createWallet} from '../createWallet';
import {ROUTES} from '../../logic/steps';
import {useOnboarding} from '../OnboardingContext';
import {afterSecureScreens} from '../../components/useSecureScreen';
import {lockWallet} from '../../accounts/accountActions';
import {restoreMoreWallets, restoreSummary} from '../cloudRestore';
import {cloudCopy} from '../../cloud/useCloudStore';

function Spinner() {
  const r = useSharedValue(0);
  useEffect(() => {
    r.value = withRepeat(withTiming(360, {duration: 900, easing: Easing.linear}), -1);
    return () => cancelAnimation(r);
  }, [r]);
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
  const {height} = useWindowDimensions();
  // 'creating' | 'ready' | 'error' (no wallet saved) | 'saved' (wallet saved, but it did not open)
  const [phase, setPhase] = useState('creating');
  // Cloud restore of more than one wallet: what came back ({kind, restored, failed, onPhone}), or
  // null (one wallet: the sheet and the flow as before).
  const [summary, setSummary] = useState(null);
  // "Wallet saved" after a cloud restore: the other wallets that were not added ({kind, count,
  // unread}), or null. They stay in the cloud.
  const [leftInCloud, setLeftInCloud] = useState(null);
  const leaving = useRef(false);
  // Add account (A3): the account opens at once and Home shows it (A4); no "ready" sheet.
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
    const profileName = ob.profileName;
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
        },
        {getState: store.getState, dispatch},
      );
      // Cloud restore: the other wallets that the backup password opened, as further accounts that
      // do not open. Each seed leaves the list when its account is stored. Never throws.
      const more = ob.moreWallets?.current ?? null;
      let restored = null;
      if (more != null) {
        restored = await restoreMoreWallets(
          {
            mode: ob.mode,
            password: ob.password,
            mainName: profileName,
            testProfile: ob.testProfile,
            wallets: more.wallets,
          },
          {getState: store.getState, dispatch},
        );
      }
      const result = restoreSummary(more, restored);
      // An imported wallet already has a backup (the words, key, QR code, chip or cloud file): no
      // reminder. Its record was written or deleted above, before the wallet was made.
      // The phrase and the password are encrypted and stored now: drop the plain copies.
      dropSecrets();
      setSummary(result);
      if (add && result == null) {
        leaving.current = true;
        leaveAdd();
        return;
      }
      // After an import, the phrase or key screen is removed by dropSecrets: open the sheet after it.
      // Add account shows it only to say how many wallets came back from the cloud.
      afterSecureScreens(() => setPhase('ready'));
    } catch (e) {
      ob.creationStarted.current = false;
      // A profile on the phone has this name (the store can miss it after a failed startup). No
      // record was changed: back to the name step, which shows "An account with this name already
      // exists." The phrase or key and the password stay for the next try.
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
      // The other wallets of a cloud restore are not added (their seeds are dropped with the rest):
      // the screen says how many stay in the cloud.
      const more = made ? ob.moreWallets?.current ?? null : null;
      const count = more?.wallets?.filter(w => typeof w?.seed === 'string').length ?? 0;
      setLeftInCloud(count > 0 || more?.unread > 0 ? {kind: more.kind, count, unread: more.unread ?? 0} : null);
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

  const goToWallet = () => {
    leaving.current = true;
    ob.reset();
    if (add) {
      leaveAdd();
      return;
    }
    setHoldOnboarding(false);
  };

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
      <View style={[styles.center, phase === 'ready' && {justifyContent: 'flex-start', paddingTop: Math.round(height * (200 / 874))}]}>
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
              {leftInCloud ? (
                <Text style={[type.bodyLarge, styles.text]} testID="creating-saved-more">
                  {[
                    cloudCopy(leftInCloud.kind).savedMoreLine(leftInCloud.count),
                    cloudCopy(leftInCloud.kind).unreadLine(leftInCloud.unread),
                  ]
                    .filter(Boolean)
                    .join(' ')}
                </Text>
              ) : null}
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
      <Sheet
        visible={phase === 'ready'}
        onClose={goToWallet}
        icon={<Icon name="key" />}
        title={summary ? cloudCopy(summary.kind).restoredTitle(summary) : 'Your wallet is ready'}
        body={summary ? cloudCopy(summary.kind).restoredBody(summary) : 'You can now receive and send funds.'}
        testID="ready-sheet"
        buttons={[{label: 'Go to wallet', variant: 'accent', onPress: goToWallet, testID: 'ready-go'}]}
      />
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
