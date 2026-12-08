// U1 "Welcome back" (Paper page "Accounts - switcher and Add account", draft 2026-12-08). One password
// and one Face ID entry open all accounts. No account chooser: the app opens the account that was
// open last (defaultAccount, saved on every switch), else the first in the list.
// Face ID reads the one entry (a phone from before: the entry of that account, which then becomes
// the one entry). A typed password that opens the account after Face ID gave a wrong one replaces
// the one entry.
import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import {useDispatch, useSelector} from 'react-redux';
import {useObjectSelector} from '../../hooks/useObjectSelector';
import {initializeAccountData} from '../../actions/actions/account/dispatchers/account';
import {saveGeneralSettings, setSuppressUnlockAutoBiometrics} from '../../actions/actionCreators';
import {getSupportedBiometryType} from '../../utils/keychain/keychain';
import {getUnlockBiometricPassword} from '../../utils/keychain/biometrics';
import {isBiometricPasswordNotFoundError} from '../../utils/keychain/keychain';
import {
  accountForUnlock,
  adoptUnlockPassword,
  clearUnlockNotice,
  peekUnlockNotice,
  subscribeUnlockNotice,
} from '../accounts/accountActions';
import OnboardingBackground, {useBackgroundControls} from '../components/OnboardingBackground';
import {BackdropSourceContext} from '../components/Sheet';
import ValuButton, {TextLink} from '../components/ValuButton';
import {ErrorText, useBottomGap, useColumnWidth, useTopBarTop} from '../components/Layout';
import Icon from '../components/Icon';
import {biometryName} from '../logic/biometry';
import {setRedesignEnabled} from '../state/redesignState';
import {useDeeplinkForward} from '../state/useDeeplinkForward';
import {colors, type} from '../theme/tokens';

const PROMPT = 'Authenticate to unlock Valu Wallet';

const isWrongPassword = e => {
  const m = String(e?.message ?? e ?? '');
  return /incorrect password/i.test(m) || /failed to validate and initialize account/i.test(m);
};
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
  const inFlight = useRef(false);
  const bioInFlight = useRef(false);
  // Face ID gave a password that did not open the account: the next typed password replaces it.
  const bioStale = useRef(false);

  useEffect(() => {
    background.fadeTo(1, 900);
    getSupportedBiometryType()
      .then(setBiometry)
      .catch(() => setBiometry({biometry: false}));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Resolves true when the account opened.
  const unlock = useCallback(
    async (key, {fromBiometrics = false} = {}) => {
      if (!account || inFlight.current) return false;
      inFlight.current = true;
      setBusy(true);
      setError(null);
      Keyboard.dismiss();
      try {
        // The stored record of this account, never one from before a password change.
        const record = await accountForUnlock(account.accountHash);
        await initializeAccountData(record, key, false, undefined, {alertOnFail: false});
        dispatch(setSuppressUnlockAutoBiometrics(false));
        clearUnlockNotice();
        // The account that opened is the one the next unlock opens (also the first-row fallback).
        if (account.accountHash !== defaultHash) {
          saveGeneralSettings({defaultAccount: account.accountHash})
            .then(action => dispatch(action))
            .catch(() => {});
        }
        if (!fromBiometrics && bioStale.current && account.biometry) {
          bioStale.current = false;
          adoptUnlockPassword(key).catch(() => {});
        }
        return true;
      } catch (e) {
        if (e?.code === 'ACCOUNTS_NOT_LOADED') {
          setError(e.message);
          return false;
        }
        const wrong = isWrongPassword(e);
        if (wrong && fromBiometrics) bioStale.current = true;
        setError(wrong ? 'Incorrect password. Try again.' : 'Could not unlock. Try again.');
        return false;
      } finally {
        inFlight.current = false;
        setBusy(false);
      }
    },
    [account, dispatch, defaultHash],
  );

  const canBio = !!account?.biometry && !!biometry?.biometry;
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
                    Welcome back
                  </Text>
                  <Text style={[type.bodyLarge, {color: colors.textSecondary}]} testID="unlock-body">
                    {notice ?? 'Enter your password to unlock Valu Wallet.'}
                  </Text>
                </View>
              </View>
              <View style={{gap: 8}}>
                <Text style={[type.bodyStrong, {color: colors.textSecondary}]}>Password</Text>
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
                    hitSlop={12}
                    accessibilityRole="button"
                    accessibilityLabel={visible ? 'Hide password' : 'Show password'}
                    testID="unlock-password-visibility">
                    <Icon name="eye" />
                  </Pressable>
                </View>
                <ErrorText>{error}</ErrorText>
              </View>
            </View>
            <View style={styles.spacer} />
            <View style={{width: column, alignSelf: 'center', gap: 8}}>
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
    paddingVertical: 16,
    paddingLeft: 20,
    paddingRight: 16,
    borderRadius: 30,
    borderWidth: 1,
    backgroundColor: '#0000000F',
  },
  input: {flex: 1, color: colors.text, padding: 0, lineHeight: 18, height: 18},
});
