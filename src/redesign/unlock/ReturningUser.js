// The lock screen, design A (Max, 2026-12-16; report https://claude.ai/artifact/Fk9vfPYZcRkt8Lo7ag3gF9):
// the start screen, locked: logo tile, "Valu Wallet is locked", one Unlock button. The system prompt
// (Face ID or the passcode; Android BiometricPrompt) does the rest. An account that kept a password
// types it in a sheet ("Use password"). One password and one Face ID entry open all accounts, so the
// screen names no profile. No account chooser: the app opens the account that was open last
// (defaultAccount, saved on every switch), else the first in the list. A phone updated from the old app can hold accounts with different
// passwords: a typed password that does not open the shown account opens the first other account
// that it opens, which then becomes the default (unlockWithPassword).
// Face ID reads the one entry (a phone from before: the entry of that account, which then becomes
// the one entry). A typed password that opens the account after Face ID gave a wrong one replaces
// the one entry.
import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {Alert, Keyboard, Platform, ScrollView, StatusBar, View} from 'react-native';
import {Text, useStacked} from '../components/Text';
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
import {profileDisplayName} from '../accounts/accountList';
import {useProfileLook} from '../state/profileLook';
import OnboardingBackground, {useBackgroundControls} from '../components/OnboardingBackground';
import {SCENES} from '../components/gradientMorph';
import useIconAnchor from '../components/useIconAnchor';
import Sheet, {BackdropSourceContext} from '../components/Sheet';
import PasswordPill from '../components/PasswordPill';
import ValuButton, {TextLink} from '../components/ValuButton';
import {ErrorText, LogoTile, useBottomGap, useColumnWidth, useTopBarTop} from '../components/Layout';
import Icon from '../components/Icon';
import {biometryName} from '../logic/biometry';
import {clearKept, refreshBiometry, scheduleKeptRead} from '../logic/biometryCache';
import {setHoldOnboarding} from '../state/redesignState';
import {lockStateAtStart, readSecret} from './deviceLockUnlock';
import {useDeviceLockWords} from './useDeviceLockWords';
import {deviceLockButton} from '../onboarding/deviceLockProbe';
import {useDeeplinkForward} from '../state/useDeeplinkForward';
import {type} from '../theme/tokens';
import {themedStyles, useBarStyle, useColors} from '../theme/theme';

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
  const colors = useColors();
  const styles = useStyles();
  const barStyle = useBarStyle();
  const dispatch = useDispatch();
  const root = useRef(null);
  const background = useBackgroundControls(SCENES.start);
  const icon = useIconAnchor(background);
  const top = useTopBarTop();
  const column = useColumnWidth();
  const bottomGap = useBottomGap();
  const stacked = useStacked();
  // A request with a new sheet waits here; Home opens it after the unlock.
  const requestWaits = useDeeplinkForward(navigation, {waiting: true});

  const accounts = useObjectSelector(state => state.authentication.accounts);
  const defaultHash = useSelector(state => state.settings.generalWalletSettings.defaultAccount);
  const suppressAuto = useSelector(state => state.authentication.suppressUnlockAutoBiometrics);

  // The stored list order (Manage accounts); the account open last first.
  const account = useMemo(
    () => (accounts ?? []).find(a => a.accountHash === defaultHash) ?? (accounts ?? [])[0],
    [accounts, defaultHash],
  );

  // The Remove sheet names the account by the name the user chose (Customize your profile), never
  // the stored key name ("My profile"). The lock screen itself names no profile.
  const look = useProfileLook(account?.accountHash);
  const named = useMemo(() => (account ? {...account, id: profileDisplayName(account, look)} : account), [account, look]);

  const [password, setPassword] = useState('');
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
      {cancelable: true},
    );
  };
  const lockBody = {
    missing: 'This phone can no longer open the wallet. The phone lock that opened it was removed or changed. Restore the wallet from your backup.',
    'no-lock':
      Platform.OS === 'ios'
        ? 'This phone has no passcode now, so it cannot open the wallet. Set a passcode and try again. If that does not work, restore the wallet from your backup.'
        : 'This phone has no screen lock now, so it cannot open the wallet. Set a screen lock and try again. If that does not work, restore the wallet from your backup.',
  }[lockState];

  // A password account (kept from before option B): the password is typed in a sheet ("Use
  // password"); the screen itself has no field (lock screen A, Max 2026-12-16).
  const [sheetOpen, setSheetOpen] = useState(false);
  const openSheet = () => {
    if (busy || bioPending) return;
    setError(null);
    setSheetOpen(true);
  };
  const closeSheet = () => {
    if (inFlight.current) return;
    setSheetOpen(false);
    setPassword('');
    setError(null);
  };
  const submitPassword = async () => {
    if (password.length === 0) return;
    if (await unlock(password)) setSheetOpen(false);
  };

  // Lock screen A: the start screen, locked. The logo tile and one line; the line under it only
  // when there is something to say (a notice, a lock state, an error). It names the wallet, never a
  // profile: one Face ID or password opens all profiles.
  const restoring = lockState === 'missing';
  const body = lockBody ?? notice ?? (requestWaits ? 'Unlock to open the request.' : null);
  const faceIcon = name => (name === 'Face ID' ? <Icon name="faceIdSmall" color={colors.textOnPrimary} /> : null);
  const group = (
    <View style={[styles.group, {width: column}]} onLayout={icon.onLayout}>
      <View ref={icon.ref} onLayout={icon.onLayout} collapsable={false}>
        <LogoTile />
      </View>
      <View style={styles.copy}>
        <Text style={[type.title, styles.center]} accessibilityRole="header">
          {restoring ? 'Restore your wallet' : 'Valu Wallet is locked'}
        </Text>
        {body ? (
          <Text style={[type.bodyLarge, styles.center, {color: colors.textSecondary}]} testID="unlock-body">
            {body}
          </Text>
        ) : null}
        <ErrorText style={styles.center}>{sheetOpen ? null : error}</ErrorText>
      </View>
    </View>
  );

  let actions;
  if (deviceLocked && restoring) {
    actions = (
      <>
        <ValuButton label="Restore from backup" onPress={restore} disabled={removing} testID="unlock-restore" />
        <TextLink label="Try again" onPress={() => unlockWithDeviceLock({tapped: true})} testID="unlock-device-retry" />
        <TextLink label="Remove from this phone" onPress={askRemove} testID="unlock-device-remove" />
      </>
    );
  } else if (deviceLocked) {
    actions = (
      <>
        <ValuButton
          label="Unlock"
          accessibilityLabel={deviceLockButton(lockWords)}
          icon={faceIcon(lockWords.biometric)}
          onPress={() => unlockWithDeviceLock({tapped: true})}
          loading={busy || bioPending}
          testID="unlock-device"
        />
        {lockState === 'no-lock' ? <TextLink label="Restore from backup" onPress={restore} testID="unlock-restore" /> : null}
      </>
    );
  } else {
    actions = canBio ? (
      <>
        <ValuButton
          label="Unlock"
          accessibilityLabel={`Unlock with ${bioName}`}
          icon={faceIcon(bioName)}
          onPress={unlockWithBiometrics}
          loading={bioPending || (busy && !sheetOpen)}
          testID="unlock-biometric"
        />
        <TextLink label="Use password" onPress={openSheet} testID="unlock-use-password" />
      </>
    ) : (
      <ValuButton label="Unlock" onPress={openSheet} loading={busy && !sheetOpen} testID="unlock-open-password" />
    );
  }

  return (
    <BackdropSourceContext.Provider value={root}>
      <StatusBar barStyle={barStyle} />
      <View ref={root} collapsable={false} style={styles.root}>
        <OnboardingBackground scene={background.scene} opacity={background.opacity} iconY={background.iconY} />
        {stacked ? (
          // Large system text: the group and the buttons in one scrolling column (accessibility rule 6).
          <ScrollView contentContainerStyle={[styles.flow, {paddingTop: top + 16, paddingBottom: bottomGap}]}>
            <View style={styles.centerFlow}>{group}</View>
            <View style={[styles.buttons, {width: column}]}>{actions}</View>
          </ScrollView>
        ) : (
          <>
            <View style={styles.centerFill}>{group}</View>
            <View style={[styles.actions, {paddingBottom: bottomGap}]}>
              <View style={[styles.buttons, {width: column}]}>{actions}</View>
            </View>
          </>
        )}
      </View>
      {deviceLocked ? null : (
        <Sheet
          visible={sheetOpen}
          onClose={closeSheet}
          title="Enter your password"
          swipe={!busy}
          testID="unlock-password-sheet"
          buttons={[
            {label: 'Unlock', variant: 'accent', onPress: submitPassword, loading: busy, disabled: password.length === 0, testID: 'unlock-submit'},
          ]}>
          <View style={styles.field}>
            <PasswordPill
              value={password}
              onChangeText={t => {
                setPassword(t);
                setError(null);
              }}
              label="Password"
              error={sheetOpen && error != null}
              editable={!busy}
              onSubmitEditing={submitPassword}
              returnKeyType="go"
              testID="unlock-password"
            />
            <ErrorText>{sheetOpen ? error : null}</ErrorText>
          </View>
        </Sheet>
      )}
    </BackdropSourceContext.Provider>
  );
}

const useStyles = themedStyles(colors => ({
  root: {flex: 1, backgroundColor: colors.surface},
  // The group as on the start screen (Welcome): centred on the screen, the logo 83 above the centre.
  centerFill: {position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center'},
  group: {alignItems: 'center', gap: 40, paddingBottom: 54},
  copy: {alignItems: 'center', gap: 16},
  center: {color: colors.text, textAlign: 'center'},
  actions: {position: 'absolute', left: 0, right: 0, bottom: 0, alignItems: 'center'},
  buttons: {gap: 8, alignSelf: 'center'},
  flow: {flexGrow: 1},
  centerFlow: {flexGrow: 1, alignItems: 'center', justifyContent: 'center', paddingBottom: 24},
  field: {gap: 8},
}));
