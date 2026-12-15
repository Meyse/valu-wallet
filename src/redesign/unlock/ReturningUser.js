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
  subscribeUnlockNotice,
  unlockWithPassword,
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
import {setRedesignEnabled} from '../state/redesignState';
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
    async (key, {fromBiometrics = false} = {}) => {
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
                    Welcome back
                  </Text>
                  <Text
                    style={[type.bodyLarge, {color: colors.textSecondary}]}
                    accessibilityLabel={notice ?? unlockPromptText(accounts, named, {full: true})}
                    testID="unlock-body">
                    {notice ?? unlockPromptText(accounts, named)}
                  </Text>
                </View>
              </View>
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
