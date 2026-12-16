// U1 "Welcome back" (Paper page "Accounts - switcher and Add account", draft 2026-12-08). One password
// and one Face ID entry open all accounts. No account chooser: the app opens the account that was
// open last (defaultAccount, saved on every switch), else the first in the list, and names it when
// the phone holds more than one. A phone updated from the old app can hold accounts with different
// passwords: a typed password that does not open the shown account opens the first other account
// that it opens, which then becomes the default (unlockWithPassword).
// Face ID reads the one entry (a phone from before: the entry of that account, which then becomes
// the one entry). A typed password that opens the account after Face ID gave a wrong one replaces
// the one entry.
import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {
  Alert,
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StatusBar,
  StyleSheet,
  View,
} from 'react-native';
import {FIELD_LABEL, Text, TextInput} from '../components/Text';
import {useDispatch, useSelector} from 'react-redux';
import {useObjectSelector} from '../../hooks/useObjectSelector';
import {setSuppressUnlockAutoBiometrics} from '../../actions/actionCreators';
import {getUnlockBiometricPassword} from '../../utils/keychain/biometrics';
import {isBiometricPasswordNotFoundError} from '../../utils/keychain/keychain';
import {
  accountsWithOwnPassword,
  adoptUnlockPassword,
  clearUnlockNotice,
  isWrongPasswordError,
  peekUnlockNotice,
  removeLockedAccount,
  subscribeUnlockNotice,
  unlockWithPassword,
  walletOpensWith,
} from '../accounts/accountActions';
import {profileDisplayName, unlockPromptText} from '../accounts/accountList';
import {useProfileLook} from '../state/profileLook';
import OnboardingBackground, {useBackgroundControls} from '../components/OnboardingBackground';
import {BackdropSourceContext} from '../components/Sheet';
import {useDarkSystemStyle} from '../components/darkSystemStyle';
import ValuButton, {TextLink} from '../components/ValuButton';
import {ErrorText, useBottomGap, useColumnWidth, useTopBarTop} from '../components/Layout';
import Icon from '../components/Icon';
import {biometryName} from '../logic/biometry';
import {clearKept, refreshBiometry, scheduleKeptRead} from '../logic/biometryCache';
import {setHoldOnboarding, setRedesignEnabled} from '../state/redesignState';
import {lockStateAtStart, readSecret} from './deviceLockUnlock';
import {useDeviceLockWords} from './useDeviceLockWords';
import {deviceLockButton, deviceLockLead} from '../onboarding/deviceLockProbe';
import {useDeeplinkForward} from '../state/useDeeplinkForward';
import {colors, type} from '../theme/tokens';
import {RIPPLE_ICON} from '../components/press';

const PROMPT = 'Authenticate to unlock Valu Wallet';

// Same patterns as the old Unlock screen (classifyBiometricError).
const BIO_STORAGE = [
  'no biometric credential found',
  'no password found stored for account',
  'no biometric vault found',
  'failed to decrypt biometric vault',
  'critical biometric vault error',
];
const isBioStorageError = e => {
  if (isBiometricPasswordNotFoundError(e)) return true;
  const m = String(e?.message ?? e ?? '').toLowerCase();
  return BIO_STORAGE.some(p => m.includes(p));
};

export default function ReturningUser({navigation}) {
  const dispatch = useDispatch();
  const root = useRef(null);
  const input = useRef(null);
  const scroll = useRef(null);

  // The form is at the bottom: when the keyboard opens, show the field and the Unlock button.
  useEffect(() => {
    const sub = Keyboard.addListener('keyboardDidShow', () => scroll.current?.scrollToEnd({animated: true}));
    return () => sub.remove();
  }, []);
  const background = useBackgroundControls();
  const top = useTopBarTop();
  const column = useColumnWidth();
  const bottomGap = useBottomGap();
  useDeeplinkForward(navigation);

  const accounts = useObjectSelector(state => state.authentication.accounts);
  const defaultHash = useSelector(state => state.settings.generalWalletSettings.defaultAccount);
  const suppressAuto = useSelector(state => state.authentication.suppressUnlockAutoBiometrics);

  // The stored list order (Manage accounts); the account open last first.
  const account = useMemo(
    () => (accounts ?? []).find(a => a.accountHash === defaultHash) ?? (accounts ?? [])[0],
    [accounts, defaultHash],
  );

  // The prompt names the account by the name the user chose (Customize your profile), never the
  // stored key name ("My profile").
  const look = useProfileLook(account?.accountHash);
  const named = useMemo(() => (account ? {...account, id: profileDisplayName(account, look)} : account), [account, look]);

  const [password, setPassword] = useState('');
  const [visible, setVisible] = useState(false);
  const [focused, setFocused] = useState(false);
  const [error, setError] = useState(null);
  // A password change set the new password and locked the wallet: say so until the next unlock.
  const [notice, setNotice] = useState(peekUnlockNotice);
  useEffect(() => subscribeUnlockNotice(setNotice), []);
  const [busy, setBusy] = useState(false);
  // True while Face ID or Touch ID runs: the profile must not change under a pending unlock.
  const [bioPending, setBioPending] = useState(false);
  const [biometry, setBiometry] = useState(null);
  // Option B: null | 'missing' (the secret is gone: restore from the backup) | 'no-lock' (no passcode
  // or screen lock now).
  const [lockState, setLockState] = useState(null);
  const inFlight = useRef(false);
  const bioInFlight = useRef(false);
  // Face ID gave a password that did not open the account: the next typed password replaces it.
  const bioStale = useRef(false);

  useEffect(() => {
    background.fadeTo(1, 900);
    // Also fills the biometry cache (logic/biometryCache.js) for the Account tab and Security.
    refreshBiometry()
      .then(setBiometry)
      .catch(() => setBiometry({biometry: false}));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Resolves true when the account opened.
  const unlock = useCallback(
    async (key, {fromBiometrics = false, deviceLock = false} = {}) => {
      if (!account || inFlight.current) return false;
      inFlight.current = true;
      setBusy(true);
      setError(null);
      Keyboard.dismiss();
      try {
        // A typed password that does not open this account may open another one (the record that
        // opened). It becomes the default account; Face ID opens only this account.
        const opened = await unlockWithPassword(account.accountHash, key, {typed: !fromBiometrics});
        dispatch(setSuppressUnlockAutoBiometrics(false));
        clearUnlockNotice();
        // Fills the cache of "which accounts keep their own password" for the Security screen. Only
        // scheduled (after Home's first frames), never awaited: the read is slow.
        clearKept();
        scheduleKeptRead((accounts ?? []).map(a => a.accountHash).join(','), accountsWithOwnPassword);
        // The same rule for the account that opened: a typed password that opened an account with
        // Face ID on, after Face ID gave a wrong password, becomes the one entry.
        if (!fromBiometrics && bioStale.current && opened.biometry) {
          bioStale.current = false;
          adoptUnlockPassword(key).catch(() => {});
        }
        return true;
      } catch (e) {
        if (e?.code === 'ACCOUNTS_NOT_LOADED') {
          setError(e.message);
          return false;
        }
        const wrong = isWrongPasswordError(e);
        // A phone lock account: the stored secret does not open it. No password can: the backup.
        // Only when the secret does not open the wallet itself: a damaged other record (personal,
        // service) is a retry, never the restore and remove path.
        if (wrong && deviceLock) {
          if ((await walletOpensWith(account.accountHash, key)) === false) setLockState('missing');
          else setError('Could not unlock. Try again.');
          return false;
        }
        if (wrong && fromBiometrics) bioStale.current = true;
        setError(wrong ? 'Incorrect password. Try again.' : 'Could not unlock. Try again.');
        return false;
      } finally {
        inFlight.current = false;
        setBusy(false);
      }
    },
    [account, accounts, dispatch],
  );

  // "Lock your wallet" (option B): the system prompt opens it; there is no password to type.
  const deviceLocked = account?.deviceLock === true;
  const canBio = !deviceLocked && !!account?.biometry && !!biometry?.biometry;
  const bioName = biometryName(biometry);

  const unlockWithBiometrics = useCallback(async () => {
    if (!canBio || inFlight.current || bioInFlight.current) return;
    bioInFlight.current = true;
    setBioPending(true);
    try {
      const {password: key, shared} = await getUnlockBiometricPassword(account.accountHash, PROMPT);
      if (key != null) {
        const opened = await unlock(key, {fromBiometrics: true});
        // A phone from before: the entry of this account becomes the one entry.
        if (opened && !shared) adoptUnlockPassword(key).catch(() => {});
      }
    } catch (e) {
      // A cancel stays silent. A missing or broken biometric store needs the password; the password
      // typed next becomes the one Face ID entry again.
      if (isBioStorageError(e)) {
        bioStale.current = true;
        setError(`${bioName} is not available. Use your password.`);
      }
    } finally {
      bioInFlight.current = false;
      setBioPending(false);
      if (suppressAuto) dispatch(setSuppressUnlockAutoBiometrics(false));
    }
  }, [account, canBio, bioName, unlock, suppressAuto, dispatch]);

  // Ask for Face ID on open, as the old Unlock screen does (not after an explicit lock).
  useEffect(() => {
    if (canBio && !suppressAuto) unlockWithBiometrics();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [account?.accountHash, canBio]);

  // Option B: one system prompt; a cancel leaves the button for a retry.
  // tapped: a press of the button (never the prompt on arrival).
  const unlockWithDeviceLock = useCallback(async ({tapped = false} = {}) => {
    if (!deviceLocked || inFlight.current || bioInFlight.current) return;
    bioInFlight.current = true;
    setBioPending(true);
    setError(null);
    try {
      const read = await readSecret(PROMPT);
      if (read.secret != null) {
        setLockState(null);
        await unlock(read.secret, {fromBiometrics: true, deviceLock: true});
      } else if (read.state === 'missing' || read.state === 'no-lock') {
        setLockState(read.state);
      } else if (read.state === 'failed') {
        setError('Could not unlock. Try again.');
      } else if (read.busy && tapped) {
        // The phone has not closed an earlier prompt yet.
        setError('The phone lock is busy. Wait a moment and try again.');
      }
    } finally {
      bioInFlight.current = false;
      setBioPending(false);
      if (suppressAuto) dispatch(setSuppressUnlockAutoBiometrics(false));
    }
  }, [deviceLocked, unlock, suppressAuto, dispatch]);

  // Option B on open: a secret that is gone shows the restore path at once (never a prompt that
  // cannot work, never a password field). Else the prompt, as Face ID (not after an explicit lock).
  useEffect(() => {
    if (!deviceLocked) {
      setLockState(null);
      return undefined;
    }
    let alive = true;
    lockStateAtStart().then(state => {
      if (!alive) return;
      setLockState(state);
      if (state == null && !suppressAuto) unlockWithDeviceLock();
    });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [account?.accountHash, deviceLocked]);

  // "Restore from backup": the onboarding opens over this screen (Wallet recovery); the wallets on
  // this phone stay. Its Back comes back here.
  const restore = () => setHoldOnboarding(true);
  // The words of the Lock step's own check (Android: a strong fingerprint the legacy check can miss).
  const lockWords = useDeviceLockWords(deviceLocked, biometry);
  const prompt = deviceLocked ? {lead: deviceLockLead(lockWords)} : {};

  // "Remove from this phone" (restore screen): removes only the shown phone lock account and its
  // own records, after a native confirm with the words of the Remove profile sheet. Other profiles:
  // the next one shows here; none left: Welcome.
  const [removing, setRemoving] = useState(false);
  const removeDead = useCallback(async accountHash => {
    if (inFlight.current || bioInFlight.current) return;
    inFlight.current = true;
    setRemoving(true);
    setError(null);
    try {
      await removeLockedAccount({accountHash});
    } catch (e) {
      // Nothing was removed (one journaled write), or the wallet opened meanwhile.
      setError('Profile not removed. Try again.');
    } finally {
      inFlight.current = false;
      setRemoving(false);
    }
  }, []);
  const askRemove = () => {
    if (!account || removing || inFlight.current || bioInFlight.current) return;
    const accountHash = account.accountHash;
    const name = named?.id ? named.id : 'profile';
    Alert.alert(
      `Remove ${name}?`,
      'This removes the profile and its wallet from this phone. You need the recovery phrase to get the wallet back.',
      [
        {text: 'Keep profile', style: 'cancel'},
        {text: 'Remove profile', style: 'destructive', onPress: () => removeDead(accountHash)},
      ],
      {cancelable: true, userInterfaceStyle: 'dark'},
    );
  };
  const lockBody = {
    missing: 'This phone can no longer open the wallet. The phone lock that opened it was removed or changed. Restore the wallet from your backup.',
    'no-lock':
      Platform.OS === 'ios'
        ? 'This phone has no passcode now, so it cannot open the wallet. Set a passcode and try again. If that does not work, restore the wallet from your backup.'
        : 'This phone has no screen lock now, so it cannot open the wallet. Set a screen lock and try again. If that does not work, restore the wallet from your backup.',
  }[lockState];

  // iOS: the dark system style (dark keyboard and system parts on this dark screen).
  useDarkSystemStyle();

  return (
    <BackdropSourceContext.Provider value={root}>
      <StatusBar barStyle="light-content" />
      <View ref={root} collapsable={false} style={styles.root}>
        <OnboardingBackground scene={background.scene} opacity={background.opacity} />
        <KeyboardAvoidingView style={styles.flex} behavior="padding">
          <ScrollView
            ref={scroll}
            contentContainerStyle={[styles.scroll, {paddingTop: top + 57, paddingBottom: bottomGap}]}
            keyboardShouldPersistTaps="handled">
            <View style={{width: column, alignSelf: 'center', gap: 32}}>
              <View style={{gap: 16}}>
                <Icon name="lock48" />
                <View style={{gap: 8}}>
                  <Text style={[type.title, {color: colors.text}]} accessibilityRole="header">
                    {lockState === 'missing' ? 'Restore your wallet' : 'Welcome back'}
                  </Text>
                  <Text
                    style={[type.bodyLarge, {color: colors.textSecondary}]}
                    accessibilityLabel={lockBody ?? notice ?? unlockPromptText(accounts, named, {...prompt, full: true})}
                    testID="unlock-body">
                    {lockBody ?? notice ?? unlockPromptText(accounts, named, prompt)}
                  </Text>
                </View>
              </View>
              {deviceLocked ? (
                <ErrorText>{error}</ErrorText>
              ) : (
              <View style={{gap: 8}}>
                <Text {...FIELD_LABEL} style={[type.bodyStrong, {color: colors.textSecondary}]}>Password</Text>
                <View style={[styles.field, {borderColor: error ? colors.error : focused ? colors.accent : colors.text}]}>
                  <TextInput
                    ref={input}
                    value={password}
                    onChangeText={t => {
                      setPassword(t);
                      setError(null);
                    }}
                    secureTextEntry={!visible}
                    onFocus={() => setFocused(true)}
                    onBlur={() => setFocused(false)}
                    onSubmitEditing={() => password && unlock(password)}
                    returnKeyType="go"
                    autoCapitalize="none"
                    autoCorrect={false}
                    selectionColor={colors.accent}
                    cursorColor={colors.accent}
                    accessibilityLabel="Password"
                    style={[type.bodyLarge, styles.input]}
                    testID="unlock-password"
                    {...Platform.select({ios: {textContentType: 'password'}, default: {autoComplete: 'off'}})}
                  />
                  <Pressable
                    onPress={() => setVisible(v => !v)}
                    hitSlop={14}
                    android_ripple={RIPPLE_ICON}
                    accessibilityRole="button"
                    accessibilityLabel={visible ? 'Hide password' : 'Show password'}
                    testID="unlock-password-visibility">
                    <Icon name="eye" />
                  </Pressable>
                </View>
                <ErrorText>{error}</ErrorText>
              </View>
              )}
            </View>
            <View style={styles.spacer} />
            <View style={{width: column, alignSelf: 'center', gap: 8}}>
              {deviceLocked ? (
                lockState === 'missing' ? (
                  <>
                    <ValuButton label="Restore from backup" onPress={restore} disabled={removing} testID="unlock-restore" />
                    <TextLink label="Try again" onPress={() => unlockWithDeviceLock({tapped: true})} testID="unlock-device-retry" />
                    <TextLink label="Remove from this phone" onPress={askRemove} testID="unlock-device-remove" />
                  </>
                ) : (
                  <>
                    <ValuButton
                      label={deviceLockButton(lockWords)}
                      onPress={() => unlockWithDeviceLock({tapped: true})}
                      loading={busy || bioPending}
                      testID="unlock-device"
                    />
                    {lockState === 'no-lock' ? (
                      <TextLink label="Restore from backup" onPress={restore} testID="unlock-restore" />
                    ) : null}
                  </>
                )
              ) : (
                <>
              {canBio ? (
                <ValuButton
                  label={`Unlock with ${bioName}`}
                  variant="subtle"
                  icon={<Icon name="faceIdSmall" />}
                  onPress={unlockWithBiometrics}
                  disabled={busy || bioPending}
                  testID="unlock-biometric"
                />
              ) : null}
              <ValuButton
                label="Unlock"
                onPress={() => unlock(password)}
                disabled={password.length === 0}
                loading={busy}
                testID="unlock-submit"
              />
              <TextLink label="Open the old wallet UI" onPress={() => setRedesignEnabled(false)} testID="unlock-old-ui" />
              </>
              )}
            </View>
          </ScrollView>
        </KeyboardAvoidingView>
      </View>
    </BackdropSourceContext.Provider>
  );
}

const styles = StyleSheet.create({
  root: {flex: 1, backgroundColor: colors.surface},
  flex: {flex: 1},
  scroll: {flexGrow: 1},
  spacer: {flex: 1, minHeight: 32},
  field: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 52,
    paddingLeft: 20,
    paddingRight: 16,
    borderRadius: 30,
    borderWidth: 1,
    backgroundColor: '#0000000F',
  },
  // The input fills the field (52 high, grows with the system text size), so a tap anywhere on the
  // pill focuses it and large text is not cut (accessibility rules 4 and 6).
  input: {flex: 1, alignSelf: 'stretch', minHeight: 50, color: colors.text, padding: 0, lineHeight: 18},
});
