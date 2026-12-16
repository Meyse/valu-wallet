/*
  Unlock screen (iterated):
  - Aligns CTA styling with the rest of the app by reusing `GradientButton` (matching the prior `Login` screen buttons).
  - Reuses the existing CreateProfile password input styling pattern (custom RN TextInput w/ focus border + soft background).
  - Restyles Switch/Forgot sheets to match `TransferSheet` conventions (header spacing, safe-area padding, card-like list rows).
  - Keeps auto biometrics, default-profile priority, and top-right "Powered by Verus" + "More" affordances.
  - Sets the keyboard action key to "Go" on the password field to better match the unlock intent.
  - Adds immediate unlock feedback: inline loading state + spinner inside the Unlock button.
  - Adds the slow-motion onboarding gradient video as a background (matching `Login.js`) for brand continuity.
  - 2026-01-13: Use correct platform biometry names (Face ID / Touch ID / Fingerprint / Face Unlock) and
    reduce the amount of blue in the biometric affordance (more neutral icon + label styling).
  - 2026-01-13: Fix misleading unlock errors by distinguishing real "incorrect password" failures from
    other initialization/network/storage failures (which previously surfaced as "Incorrect password").
  - 2026-01-13: Suppress the auto-biometric prompt when arriving here from an explicit Settings "Lock profile"
    action, so users can switch profiles first (biometrics remains available via tap).
  - 2026-01-13: Prevent concurrent unlock attempts (manual biometric tap vs auto-effect) which could
    temporarily desync the session keychain credential and produce transient "Unable to decrypt sensitive info"
    errors even though unlock ultimately succeeds.
  - 2026-01-13: Remove the native "Authentication Error" popup for incorrect password on this screen, replacing it
    with inline error messaging + shake/error outline for better UX.
  - 2026-01-13: Update the "Lost access?" sheet to use `SemiModal`'s standardized header (title + X close button).
  - 2026-01-31: Surface biometric storage errors (missing vault, credential issues) with clear inline feedback
    guiding users to re-enable biometrics in Settings instead of silently failing.
  - 2026-12-16: "Lock your wallet" (option B): a phone lock account (record `deviceLock`) opens with the
    system prompt (Face ID or the passcode; Android: BiometricPrompt with "Use PIN"), the same module as the
    redesign unlock. No password field: there is no password to type. A cancel or a timed-out prompt is
    silent and leaves the button for a retry. A secret that is gone shows "This phone can no longer open the
    wallet" and opens the new wallet UI, where "Restore from backup" is. Password accounts are unchanged.
  - 2026-12-16: No prompt starts over an open sheet ("Switch profile", "Lost access?"), after the user left
    for another screen, or for a profile no longer shown; a phone lock arrival check still shows its state.
    No sheet opens, no profile can be chosen and the screen cannot be left while a prompt or an unlock
    runs, or while "Restore in the new wallet UI" writes the default profile. An attempt from a visit
    before (the user left and came back) never prompts, unlocks or opens the new wallet UI. After an explicit lock, a tapped Face ID that is cancelled leaves the password field with no new
    automatic prompt.
*/
import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {
  Animated,
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  TouchableOpacity,
  TouchableWithoutFeedback,
  View,
  TextInput as RNTextInput,
} from 'react-native';
import {ActivityIndicator, Button, List, Portal, Text} from 'react-native-paper';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {useDispatch, useSelector} from 'react-redux';
import {SafeAreaView} from 'react-native';
import VerusLogoWhite from '../../images/customIcons/verus-logo-white.svg';
import FaceRecognitionIcon from '../../images/customIcons/face-recognition.svg';
import Colors from '../../globals/colors';
import SemiModal from '../../components/SemiModal';
import SignedOutDropdown from '../SignedOutDropdown/SignedOutDropdown';
import {useObjectSelector} from '../../hooks/useObjectSelector';
import {getSupportedBiometryType} from '../../utils/keychain/keychain';
import {getBiometricPassword} from '../../utils/keychain/biometrics';
import {initializeAccountData} from '../../actions/actions/account/dispatchers/account';
import GradientButton from '../../components/GradientButton';
import MaterialCommunityIcons from 'react-native-vector-icons/MaterialCommunityIcons';
import {
  saveGeneralSettings,
  setSuppressUnlockAutoBiometrics,
} from '../../actions/actionCreators';
import * as Keychain from 'react-native-keychain';
import {lockStateAtStart, readSecret} from '../../redesign/unlock/deviceLockUnlock';
import {useDeviceLockWords} from '../../redesign/unlock/useDeviceLockWords';
import {deviceLockButton} from '../../redesign/onboarding/deviceLockProbe';
import {setRedesignEnabled} from '../../redesign/state/redesignState';
import {accountPrimarySeedMatches} from '../../utils/asyncStore/authDataStorage';

const BIOMETRIC_PROMPT = 'Authenticate to unlock profile';
// The system prompt title of a phone lock account (as the redesign unlock).
const DEVICE_LOCK_PROMPT = 'Authenticate to unlock Valu Wallet';

// What the screen says when the phone lock cannot open a phone lock account (as the redesign).
export const deviceLockStateText = (state, os = Platform.OS) =>
  ({
    missing:
      'This phone can no longer open the wallet. The phone lock that opened it was removed or changed. Restore the wallet from your backup.',
    'no-lock':
      os === 'ios'
        ? 'This phone has no passcode now, so it cannot open the wallet. Set a passcode and try again. If that does not work, restore the wallet from your backup.'
        : 'This phone has no screen lock now, so it cannot open the wallet. Set a screen lock and try again. If that does not work, restore the wallet from your backup.',
  })[state] ?? null;

function isIncorrectPasswordError(error) {
  const message = String(error?.message ?? error ?? '');

  // `checkPinForUser()` throws "Incorrect password" (and may also produce an Alert).
  if (/incorrect password/i.test(message)) return true;

  // `initializeAccountData()` throws this when validation fails (usually due to bad password/decryption).
  if (/failed to validate and initialize account/i.test(message)) return true;

  return false;
}

/**
 * Classify biometric errors to distinguish storage/credential issues from user cancellations.
 * Returns an object with `isBiometricStorageError` (true if vault/credential missing/corrupt)
 * and `isUserCancel` (true if user dismissed the biometric prompt).
 */
function classifyBiometricError(error) {
  const message = String(error?.message ?? error ?? '').toLowerCase();

  // Storage/credential errors that indicate biometrics need to be re-enabled
  const storageErrorPatterns = [
    'no biometric credential found',
    'no password found stored for account',
    'no biometric vault found',
    'failed to decrypt biometric vault',
    'critical biometric vault error',
  ];

  const isBiometricStorageError = storageErrorPatterns.some(pattern =>
    message.includes(pattern),
  );

  // User cancellation patterns (varies by platform/library)
  const cancelPatterns = [
    'user cancel',
    'cancelled',
    'canceled',
    'authentication failed',
    'too many attempts',
  ];

  const isUserCancel = cancelPatterns.some(pattern =>
    message.includes(pattern),
  );

  return {isBiometricStorageError, isUserCancel};
}

function sortAccountsAlphabetically(accounts) {
  return [...accounts].sort((a, b) =>
    String(a?.id ?? '').localeCompare(String(b?.id ?? ''), undefined, {
      sensitivity: 'base',
      numeric: true,
    }),
  );
}

function getInitialSelectedAccount({accounts, defaultAccountHash}) {
  if (!accounts || accounts.length === 0) return null;

  const defaultMatch =
    defaultAccountHash != null
      ? accounts.find(a => a?.accountHash === defaultAccountHash)
      : null;

  return defaultMatch ?? accounts[0];
}

const Unlock = props => {
  const insets = useSafeAreaInsets();
  const dispatch = useDispatch();
  const unlockInFlightRef = useRef(false);
  const manualBiometricInFlightRef = useRef(false);
  const shakeAnim = useRef(new Animated.Value(0)).current;

  const defaultAccountHash = useSelector(
    state => state.settings.generalWalletSettings.defaultAccount,
  );

  const suppressUnlockAutoBiometrics = useSelector(
    state => state.authentication.suppressUnlockAutoBiometrics,
  );

  const accounts = useObjectSelector(state => state.authentication.accounts);
  const hasAccount = accounts != null && accounts.length > 0;

  const [selectedAccount, setSelectedAccount] = useState(null);
  const [password, setPassword] = useState('');
  const [passwordVisible, setPasswordVisible] = useState(false);
  const [passwordFocused, setPasswordFocused] = useState(false);
  const [loading, setLoading] = useState(false);
  const [errorText, setErrorText] = useState(null);
  const [supportedBiometryType, setSupportedBiometryType] = useState(null);

  const [switchSheetVisible, setSwitchSheetVisible] = useState(false);
  const [forgotSheetVisible, setForgotSheetVisible] = useState(false);
  const [enableBiometricsInfoVisible, setEnableBiometricsInfoVisible] =
    useState(false);

  // "Lock your wallet" (option B): the system prompt opens this account; it has no password to type.
  const deviceLocked = selectedAccount?.deviceLock === true;
  // null | 'missing' (the secret is gone: restore from the backup) | 'no-lock' (no passcode or screen
  // lock now).
  const [lockState, setLockState] = useState(null);
  // A system prompt (phone lock or Face ID) is open, or its unlock runs: one at a time, and the
  // profile cannot change under it.
  const [promptPending, setPromptPending] = useState(false);
  const promptInFlightRef = useRef(false);
  // The arrival check of the phone lock: a tap (or a newer arrival) makes a pending one stale, so
  // its late answer never starts a second prompt.
  const arrivalRef = useRef(0);
  // The profile shown now: a prompt result for another profile is dropped.
  const selectedHashRef = useRef(null);
  selectedHashRef.current = selectedAccount?.accountHash ?? null;
  const suppressRef = useRef(suppressUnlockAutoBiometrics);
  suppressRef.current = suppressUnlockAutoBiometrics;
  // A prompt or an unlock runs now (refs: current even before the next render). The profile
  // cannot change under it, or the unlock would open the profile before.
  // The restore path writes the default profile before it opens the new wallet UI: busy too.
  const restoreInFlightRef = useRef(false);
  const unlockBusy = () =>
    unlockInFlightRef.current || promptInFlightRef.current || restoreInFlightRef.current;
  // A sheet is open (set at the press too, before its render): the phone lock arrival check shows
  // its state but does not prompt over it.
  const sheetOpenRef = useRef(false);
  sheetOpenRef.current = switchSheetVisible || forgotSheetVisible || enableBiometricsInfoVisible;
  const openSheet = setVisible => {
    // Not while a prompt or an unlock runs: the sheet would open over it.
    if (unlockBusy()) return;
    sheetOpenRef.current = true;
    setVisible(true);
  };
  // The unlock screen is shown (false once the user leaves it for another screen).
  const focusedRef = useRef(true);
  // The visit of this screen: leaving (or unmount) starts a new one, so an attempt of a visit before
  // never prompts or unlocks after the user comes back.
  const visitRef = useRef(0);
  // An attempt (of this visit, for this profile) may still go on: the screen is shown, it is the same
  // visit, and the profile is the one shown.
  const attemptValid = useCallback(
    (forHash, visit) =>
      focusedRef.current && visitRef.current === visit && selectedHashRef.current === forHash,
    [],
  );
  // A prompt may start now: the attempt is valid and no sheet is over the screen.
  const canPrompt = useCallback(
    (forHash, visit) => attemptValid(forHash, visit) && !sheetOpenRef.current,
    [attemptValid],
  );
  // A profile is picked in "Switch profile". Another profile makes a pending arrival check stale at
  // once (not at the next effect), so it starts no prompt for the profile before.
  const pickProfile = acct => {
    if (unlockBusy()) return false;
    if (acct?.accountHash !== selectedHashRef.current) arrivalRef.current += 1;
    return true;
  };

  const sortedAccounts = useMemo(
    () => sortAccountsAlphabetically(accounts ?? []),
    [accounts],
  );

  const biometricUI = useMemo(() => {
    const type = supportedBiometryType?.type;
    const displayName = supportedBiometryType?.display_name;
    const supported = supportedBiometryType?.biometry === true;

    if (!supported || !displayName || displayName === 'None') {
      return {visible: false, isFace: false, label: ''};
    }

    const isFace =
      type === Keychain.BIOMETRY_TYPE.FACE_ID ||
      type === Keychain.BIOMETRY_TYPE.FACE ||
      /face/i.test(displayName);

    let label = `Unlock with ${displayName}`;

    if (Platform.OS === 'ios') {
      if (type === Keychain.BIOMETRY_TYPE.FACE_ID) label = 'Unlock with Face ID';
      if (type === Keychain.BIOMETRY_TYPE.TOUCH_ID) label = 'Unlock with Touch ID';
    } else {
      // Android branding is generic; "Face Unlock" is the most common user-facing term.
      if (type === Keychain.BIOMETRY_TYPE.FACE) label = 'Unlock with Face Unlock';
      if (type === Keychain.BIOMETRY_TYPE.FINGERPRINT) label = 'Unlock with Fingerprint';
    }

    return {visible: true, isFace, label};
  }, [supportedBiometryType]);

  const defaultAccount = useMemo(() => {
    if (!sortedAccounts.length || defaultAccountHash == null) return null;
    return sortedAccounts.find(a => a?.accountHash === defaultAccountHash) ?? null;
  }, [sortedAccounts, defaultAccountHash]);

  // Initialize selection (default first, otherwise first alphabetically)
  useEffect(() => {
    if (!hasAccount) return;

    setSelectedAccount(prev => {
      if (prev != null) return prev;
      return getInitialSelectedAccount({
        accounts: sortedAccounts,
        defaultAccountHash,
      });
    });
  }, [hasAccount, sortedAccounts, defaultAccountHash]);

  const clearErrors = useCallback(() => setErrorText(null), []);

  const triggerPasswordErrorShake = useCallback(() => {
    shakeAnim.setValue(0);
    Animated.sequence([
      Animated.timing(shakeAnim, {toValue: 1, duration: 50, useNativeDriver: true}),
      Animated.timing(shakeAnim, {toValue: -1, duration: 50, useNativeDriver: true}),
      Animated.timing(shakeAnim, {toValue: 1, duration: 50, useNativeDriver: true}),
      Animated.timing(shakeAnim, {toValue: 0, duration: 50, useNativeDriver: true}),
    ]).start();
  }, [shakeAnim]);

  // The user leaves for another screen (this one stays in the stack): a pending arrival check starts
  // no prompt, and a prompt result is not used.
  const leaveScreen = useCallback(() => {
    focusedRef.current = false;
    visitRef.current += 1;
    arrivalRef.current += 1;
  }, []);

  useEffect(
    () => () => {
      visitRef.current += 1;
    },
    [],
  );

  useEffect(() => {
    const nav = props.navigation;
    if (typeof nav?.addListener !== 'function') return undefined;
    const offBlur = nav.addListener('blur', leaveScreen);
    const offFocus = nav.addListener('focus', () => {
      focusedRef.current = true;
    });
    return () => {
      if (typeof offBlur === 'function') offBlur();
      if (typeof offFocus === 'function') offFocus();
    };
  }, [props.navigation, leaveScreen]);

  // Not while a prompt or an unlock runs: it cannot be stopped, and would open the wallet left behind.
  const handleRecoverSeed = useCallback(() => {
    if (unlockBusy()) return;
    leaveScreen();
    props.navigation.navigate('RecoverSeeds');
  }, [props.navigation, leaveScreen]);

  const handleRevokeRecover = useCallback(() => {
    if (unlockBusy()) return;
    leaveScreen();
    props.navigation.navigate('RevokeRecover');
  }, [props.navigation, leaveScreen]);

  const handleCreateProfile = useCallback(() => {
    if (unlockBusy()) return;
    leaveScreen();
    setForgotSheetVisible(false);
    setSwitchSheetVisible(false);
    props.navigation.navigate('CreateProfile');
  }, [props.navigation, leaveScreen]);

  const tryUnlockAccount = useCallback(
    async (key, {deviceLock = false} = {}) => {
      if (!selectedAccount) return;
      if (unlockInFlightRef.current) return;
      unlockInFlightRef.current = true;
      setLoading(true);
      clearErrors();
      Keyboard.dismiss();

      try {
        // We do not change default here; selection follows the persisted default account.
        await initializeAccountData(selectedAccount, key, false, undefined, {
          alertOnFail: false,
        });
        setErrorText(null);
        // Clear one-shot suppression after a successful unlock (password or biometric).
        dispatch(setSuppressUnlockAutoBiometrics(false));
      } catch (e) {
        if (deviceLock && isIncorrectPasswordError(e)) {
          // The stored secret does not open the account: no password can, only the backup. Only
          // when it does not open the wallet itself; any other failure is a retry.
          let opens = null;
          try {
            opens = await accountPrimarySeedMatches(selectedAccount.accountHash, key);
          } catch (checkError) {}
          if (opens === false) setLockState('missing');
          else setErrorText('Couldn’t unlock right now. Please try again.');
        } else if (isIncorrectPasswordError(e)) {
          setErrorText('Incorrect password. Try again.');
          triggerPasswordErrorShake();
        } else {
          // This can happen due to initialization issues (storage/migrations/network/etc).
          // Avoid misleading the user into thinking their password is wrong.
          if (__DEV__) console.warn('Unlock failed (non-auth error):', e);
          setErrorText('Couldn’t unlock right now. Please try again.');
        }
      } finally {
        setLoading(false);
        unlockInFlightRef.current = false;
      }
    },
    [selectedAccount, clearErrors, dispatch, triggerPasswordErrorShake],
  );

  const tryAutoBiometricUnlock = useCallback(async () => {
    if (!selectedAccount?.biometry || selectedAccount?.deviceLock === true) return;
    if (unlockInFlightRef.current || promptInFlightRef.current) return;
    const forHash = selectedAccount.accountHash;
    const visit = visitRef.current;
    promptInFlightRef.current = true;
    setPromptPending(true);

    try {
      const supported = await getSupportedBiometryType();
      if (!supported?.biometry) return;
      // A sheet opened, the user left or chose another profile meanwhile: no prompt.
      if (!canPrompt(forHash, visit)) return;

      const key = await getBiometricPassword(
        selectedAccount.accountHash,
        BIOMETRIC_PROMPT,
      );

      // Another profile was chosen, or the user left, meanwhile: this answer is not for it.
      if (!attemptValid(forHash, visit)) return;
      if (key != null) {
        setPassword(key);
        await tryUnlockAccount(key);
      }
    } catch (e) {
      const {isBiometricStorageError, isUserCancel} = classifyBiometricError(e);

      if (isBiometricStorageError) {
        // Surface a clear error message guiding user to re-enable biometrics
        console.warn('Biometric storage error:', e?.message ?? e);
        setErrorText(
          'Biometric unlock unavailable. Please re-enable in Settings after logging in.',
        );
      } else if (isUserCancel) {
        // User cancelled; stay silent and let them use password
      } else {
        // Unknown error; log for diagnostics but don't alarm user
        if (__DEV__) console.warn('Biometric unlock failed (unknown):', e);
      }
    } finally {
      promptInFlightRef.current = false;
      setPromptPending(false);
    }
  }, [selectedAccount, tryUnlockAccount, canPrompt, attemptValid]);

  // Option B: one system prompt. A cancel or a timed-out prompt is silent and leaves the button.
  // tapped: a press of the button (never the prompt on arrival).
  const tryDeviceLockUnlock = useCallback(
    async ({tapped = false} = {}) => {
      if (!deviceLocked || unlockInFlightRef.current || promptInFlightRef.current) return;
      const forHash = selectedAccount.accountHash;
      const visit = visitRef.current;
      // Not over a sheet, after the user left, or for a profile no longer shown.
      if (!canPrompt(forHash, visit)) return;
      if (tapped) arrivalRef.current += 1;
      promptInFlightRef.current = true;
      setPromptPending(true);
      clearErrors();
      try {
        const read = await readSecret(DEVICE_LOCK_PROMPT);
        if (!attemptValid(forHash, visit)) return;
        if (read.secret != null) {
          setLockState(null);
          await tryUnlockAccount(read.secret, {deviceLock: true});
        } else if (read.state === 'missing' || read.state === 'no-lock') {
          setLockState(read.state);
        } else if (read.state === 'failed') {
          setErrorText('The phone lock did not open the wallet. Try again.');
        } else if (read.busy && tapped) {
          setErrorText('The phone lock is busy. Wait a moment and try again.');
        }
      } finally {
        promptInFlightRef.current = false;
        setPromptPending(false);
        if (tapped && suppressRef.current) dispatch(setSuppressUnlockAutoBiometrics(false));
      }
    },
    [deviceLocked, selectedAccount, clearErrors, tryUnlockAccount, dispatch, canPrompt, attemptValid],
  );

  // Option B on arrival or a profile change: a secret that is gone shows the restore path at once
  // (never a prompt that cannot work). Else the prompt, as auto biometrics (not after an explicit
  // lock).
  useEffect(() => {
    if (!deviceLocked) {
      setLockState(null);
      return undefined;
    }
    const arrival = ++arrivalRef.current;
    const forHash = selectedAccount?.accountHash;
    setLockState(null);
    lockStateAtStart()
      .then(state => {
        if (arrival !== arrivalRef.current || selectedHashRef.current !== forHash) return;
        setLockState(state);
        // tryDeviceLockUnlock starts no prompt over a sheet or after the user left (canPrompt).
        if (state == null && !suppressRef.current) tryDeviceLockUnlock();
      })
      .catch(() => {});
    return () => {
      arrivalRef.current += 1;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedAccount?.accountHash, deviceLocked]);

  // The words of the button ("Unlock with Face ID", "Unlock with screen lock").
  const lockWords = useDeviceLockWords(deviceLocked, supportedBiometryType);

  // The restore path is in the new wallet UI: it opens on this profile.
  // No other profile can be chosen while the default is written (busy), and the new UI does not open
  // if the user left meanwhile.
  const openNewUiToRestore = useCallback(async () => {
    if (unlockInFlightRef.current || promptInFlightRef.current || restoreInFlightRef.current) return;
    const accountHash = selectedAccount?.accountHash;
    const visit = visitRef.current;
    restoreInFlightRef.current = true;
    try {
      if (accountHash != null && accountHash !== defaultAccountHash) {
        try {
          dispatch(await saveGeneralSettings({defaultAccount: accountHash}));
        } catch (e) {
          // The new UI would open another profile: stay here.
          setErrorText('Couldn’t open the new wallet UI. Try again.');
          return;
        }
      }
      if (!attemptValid(accountHash, visit)) return;
      setRedesignEnabled(true);
    } finally {
      restoreInFlightRef.current = false;
    }
  }, [selectedAccount, defaultAccountHash, dispatch, attemptValid]);

  // Load supported biometry type once (used for icon decisions).
  useEffect(() => {
    let mounted = true;

    (async () => {
      try {
        const supported = await getSupportedBiometryType();
        if (mounted) setSupportedBiometryType(supported);
      } catch (e) {}
    })();

    return () => {
      mounted = false;
    };
  }, []);


  const handlePressBiometrics = useCallback(async () => {
    if (!selectedAccount) return;

    if (selectedAccount.biometry) {
      // Guard against concurrent biometric triggers (manual tap vs auto-effect).
      if (manualBiometricInFlightRef.current) return;
      manualBiometricInFlightRef.current = true;

      try {
        await tryAutoBiometricUnlock();
      } finally {
        // If we arrived here from an explicit lock action, require a user tap before prompting biometrics.
        // Only clear suppression AFTER the manual attempt is initiated, to prevent the auto-effect from
        // racing in parallel and causing transient session credential decrypt errors.
        if (suppressUnlockAutoBiometrics) {
          dispatch(setSuppressUnlockAutoBiometrics(false));
        }
        manualBiometricInFlightRef.current = false;
      }
      return;
    }

    setEnableBiometricsInfoVisible(true);
  }, [selectedAccount, tryAutoBiometricUnlock, suppressUnlockAutoBiometrics, dispatch]);

  const setDefaultProfile = useCallback(
    async accountHash => {
      if (!accountHash) return;
      try {
        dispatch(await saveGeneralSettings({defaultAccount: accountHash}));
      } catch (e) {
        // Non-fatal; default will remain unchanged
      }
    },
    [dispatch],
  );

  // Auto biometric prompt when the selected account changes (default priority).
  useEffect(() => {
    if (!selectedAccount) return;
    if (selectedAccount.deviceLock === true) return;
    // Read through the ref: clearing it after a tap (Face ID, then a cancel) must not prompt again.
    if (suppressRef.current) return;
    if (unlockInFlightRef.current) return;
    if (manualBiometricInFlightRef.current) return;
    if (switchSheetVisible || forgotSheetVisible || enableBiometricsInfoVisible)
      return;
    tryAutoBiometricUnlock();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    selectedAccount?.accountHash,
    switchSheetVisible,
    forgotSheetVisible,
    enableBiometricsInfoVisible,
  ]);

  // Safety: never let a one-shot suppression flag leak beyond this screen.
  useEffect(() => {
    return () => {
      dispatch(setSuppressUnlockAutoBiometrics(false));
    };
  }, [dispatch]);

  if (!hasAccount) {
    // This screen should only be reachable when `hasAccount` is true (RootStack routing).
    return (
      <View style={[styles.container, styles.centered]}>
        <Text>No profiles found.</Text>
        <Button onPress={handleCreateProfile}>Create new profile</Button>
      </View>
    );
  }

  return (
    <SafeAreaView style={styles.container}>
      <View style={[styles.topPills, {top: Math.max(insets.top, 16) + 8}]}>
        <View style={styles.poweredPill}>
          <Text style={styles.poweredText}>Powered by</Text>
          <VerusLogoWhite width={68} height={16} />
        </View>
        <SignedOutDropdown
          hasAccount={hasAccount}
          handleRecoverSeed={handleRecoverSeed}
          handleRevokeRecover={handleRevokeRecover}
        />
      </View>

      <KeyboardAvoidingView
        style={{flex: 1}}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        keyboardVerticalOffset={Math.max(insets.top, 0)}
      >
        <TouchableWithoutFeedback onPress={() => Keyboard.dismiss()}>
          <ScrollView
            style={styles.scroll}
            contentContainerStyle={[
              styles.scrollContent,
              // Leave space for bottom card
              {paddingBottom: Math.max(insets.bottom, 16) + 100},
            ]}
            keyboardShouldPersistTaps="handled"
          >
            <View style={styles.unlockPanel}>
              {/* Profile section */}
              <View style={styles.panelSection}>
                <TouchableOpacity
                  onPress={() => {
                    // Not while a prompt or an unlock runs: it would finish for the profile before.
                    if (loading || promptPending || unlockBusy()) return;
                    // A phone lock arrival check still pending must not prompt over the picker.
                    openSheet(setSwitchSheetVisible);
                  }}
                  testID="unlock-profile-picker"
                  activeOpacity={0.75}
                  style={styles.profileSelector}
                >
                   <Text style={styles.welcomeText}>{'Unlock profile'}</Text>
                   <View style={styles.profileNameRow}>
                      <Text style={styles.profileName} numberOfLines={1}>
                        {selectedAccount?.id ?? ''}
                      </Text>
                      <MaterialCommunityIcons
                        name="chevron-down"
                        size={24}
                        color={Colors.primaryColor}
                        style={{marginLeft: 4}}
                      />
                   </View>
                </TouchableOpacity>
              </View>

              {/* Phone lock account (option B): the system prompt, no password field. */}
              {deviceLocked ? (
                <View style={styles.passwordSection} testID="unlock-device-lock">
                  {lockState != null ? (
                    <Text style={styles.deviceLockText} testID="unlock-device-lock-state">
                      {deviceLockStateText(lockState)}
                    </Text>
                  ) : null}
                  {!!errorText && <Text style={styles.errorText}>{errorText}</Text>}
                  {lockState !== 'missing' ? (
                    <GradientButton
                      onPress={() => tryDeviceLockUnlock({tapped: true})}
                      disabled={loading || promptPending || !selectedAccount}
                      style={styles.unlockButton}
                    >
                      {loading || promptPending ? (
                        <View style={styles.unlockLoadingRow}>
                          <ActivityIndicator color={Colors.secondaryColor} size={16} />
                          <Text style={styles.unlockLoadingText}>{'Unlocking…'}</Text>
                        </View>
                      ) : (
                        deviceLockButton(lockWords)
                      )}
                    </GradientButton>
                  ) : null}
                  {lockState != null ? (
                    <GradientButton
                      onPress={openNewUiToRestore}
                      disabled={loading || promptPending}
                      style={styles.unlockButton}
                    >
                      {'Restore in the new wallet UI'}
                    </GradientButton>
                  ) : null}
                  {lockState === 'missing' ? (
                    <TouchableOpacity
                      onPress={() => tryDeviceLockUnlock({tapped: true})}
                      disabled={loading || promptPending}
                      style={styles.forgotButton}
                      accessibilityRole="button"
                      testID="unlock-device-lock-retry"
                    >
                      <Text style={styles.linkTextNeutral}>Try again</Text>
                    </TouchableOpacity>
                  ) : null}
                  <TouchableOpacity
                    onPress={() => openSheet(setForgotSheetVisible)}
                    style={styles.forgotButton}
                  >
                    <Text style={styles.linkTextNeutral}>
                      Lost access?
                    </Text>
                  </TouchableOpacity>
                </View>
              ) : null}

              {/* Biometrics Big Button (if enabled) */}
              {!deviceLocked && selectedAccount?.biometry && biometricUI.visible && (
                <View style={styles.biometricSection}>
                  <TouchableOpacity
                    onPress={handlePressBiometrics}
                    style={styles.biometricBigButton}
                    activeOpacity={0.8}
                  >
                     {biometricUI.isFace ? (
                      <FaceRecognitionIcon
                        width={48}
                        height={48}
                        fill={Colors.quaternaryColor}
                      />
                    ) : (
                      <MaterialCommunityIcons
                        name="fingerprint"
                        size={56}
                        color={Colors.quaternaryColor}
                      />
                    )}
                  </TouchableOpacity>
                  <Text style={styles.biometricLabel}>
                    {biometricUI.label}
                  </Text>
                  <View style={styles.divider}>
                    <View style={styles.dividerLine} />
                    <Text style={styles.dividerText}>OR</Text>
                    <View style={styles.dividerLine} />
                  </View>
                </View>
              )}

              {/* Password section */}
              {deviceLocked ? null : (
              <View style={styles.passwordSection}>
                <Animated.View
                  style={[
                    styles.passwordInputContainer,
                    passwordFocused && styles.passwordInputFocused,
                    !!errorText && styles.passwordInputError,
                    {
                      transform: [
                        {
                          translateX: shakeAnim.interpolate({
                            inputRange: [-1, 1],
                            outputRange: [-8, 8],
                          }),
                        },
                      ],
                    },
                  ]}
                >
                  <RNTextInput
                    value={password}
                    onChangeText={text => {
                      setPassword(text);
                      if (errorText) clearErrors();
                    }}
                    onFocus={() => setPasswordFocused(true)}
                    onBlur={() => setPasswordFocused(false)}
                    placeholder={'Enter password'}
                    placeholderTextColor={'#999'}
                    returnKeyType={'go'}
                    autoCapitalize={'none'}
                    autoCorrect={false}
                    spellCheck={false}
                    secureTextEntry={!passwordVisible}
                    onSubmitEditing={() => tryUnlockAccount(password)}
                    style={styles.passwordInput}
                  />
                  <TouchableOpacity
                    onPress={() => setPasswordVisible(v => !v)}
                    style={styles.passwordEye}
                  >
                    <MaterialCommunityIcons
                      name={passwordVisible ? 'eye-off' : 'eye'}
                      size={20}
                      color={'#999'}
                    />
                  </TouchableOpacity>
                </Animated.View>

                {!!errorText && <Text style={styles.errorText}>{errorText}</Text>}

                <GradientButton
                  onPress={() => tryUnlockAccount(password)}
                  disabled={loading || password.length === 0 || !selectedAccount}
                  style={styles.unlockButton}
                >
                  {loading ? (
                    <View style={styles.unlockLoadingRow}>
                      <ActivityIndicator color={Colors.secondaryColor} size={16} />
                      <Text style={styles.unlockLoadingText}>{'Unlocking…'}</Text>
                    </View>
                  ) : (
                    'Unlock'
                  )}
                </GradientButton>

                <TouchableOpacity
                  onPress={() => openSheet(setForgotSheetVisible)}
                  style={styles.forgotButton}
                >
                  <Text style={styles.linkTextNeutral}>
                    Lost access?
                  </Text>
                </TouchableOpacity>
              </View>
              )}
            </View>
          </ScrollView>
        </TouchableWithoutFeedback>

      {/* Bottom Button (Create Profile) */}
      <View
        pointerEvents="box-none"
        style={[
          styles.bottomLinks,
          {bottom: Math.max(insets.bottom, 16) + 10},
        ]}
      >
        <Button
          mode="contained"
          onPress={handleCreateProfile}
          style={styles.createProfileButton}
          contentStyle={{ height: 44 }}
          uppercase={false}
          labelStyle={styles.createProfileLabel}
          buttonColor="#EBF6FF"
          textColor={Colors.primaryColor}
        >
          Create new profile
        </Button>
      </View>

      {/* Switch profile sheet */}
      <Portal>
        <SemiModal
          animationType="slide"
          transparent={true}
          visible={switchSheetVisible}
          onRequestClose={() => setSwitchSheetVisible(false)}
          flexHeight={0.01}
          contentContainerStyle={{
            borderTopLeftRadius: 16,
            borderTopRightRadius: 16,
            flex: 0,
            width: '100%',
            alignSelf: 'flex-end',
            paddingBottom: 12 + insets.bottom,
          }}
        >
          <View>
            <View style={styles.sheetHeader}>
              <Button
                onPress={() => setSwitchSheetVisible(false)}
                textColor={Colors.primaryColor}
              >
                Close
              </Button>
              <Text style={styles.sheetTitle}>Switch profile</Text>
              <View style={styles.sheetHeaderSpacer} />
            </View>

            {!!defaultAccount && (
              <>
                <Text style={styles.sheetSectionLabel}>Default</Text>
                <View style={styles.sheetListContainer}>
                  {(() => {
                    const acct = defaultAccount;
                    const isSelected =
                      acct.accountHash === selectedAccount?.accountHash;
                    const isDefault = acct.accountHash === defaultAccountHash;

                    return (
                      <View
                        style={[
                          styles.optionCard,
                          isSelected && styles.optionCardSelected,
                          isDefault && styles.optionCardBest,
                        ]}
                      >
                        <TouchableOpacity
                          style={styles.optionMain}
                          activeOpacity={0.75}
                          onPress={() => {
                            if (!pickProfile(acct)) return;
                            setSelectedAccount(acct);
                            setPassword('');
                            clearErrors();
                            setSwitchSheetVisible(false);
                          }}
                        >
                          <View style={styles.optionInfo}>
                            <View style={styles.nameRow}>
                              <Text style={styles.optionName}>{acct.id}</Text>
                              {isDefault && (
                                <View style={styles.bestBadge}>
                                  <Text style={styles.bestBadgeText}>DEFAULT</Text>
                                </View>
                              )}
                            </View>
                          </View>
                        </TouchableOpacity>

                        <View style={styles.optionRight}>
                          <TouchableOpacity
                            onPress={() => {
                              if (!pickProfile(acct)) return;
                              setDefaultProfile(acct.accountHash);
                              setSelectedAccount(acct);
                              setPassword('');
                              clearErrors();
                            }}
                            activeOpacity={0.75}
                            accessibilityRole="button"
                            accessibilityLabel="Set as default"
                            hitSlop={{top: 10, bottom: 10, left: 10, right: 10}}
                          >
                            <MaterialCommunityIcons
                              name={isDefault ? 'star' : 'star-outline'}
                              size={22}
                              color={
                                isDefault ? Colors.infoButtonColor : '#B0B0B0'
                              }
                            />
                          </TouchableOpacity>
                          {isSelected ? (
                            <MaterialCommunityIcons
                              name="check-circle"
                              size={22}
                              color={Colors.verusGreenColor}
                              style={{marginLeft: 10}}
                            />
                          ) : (
                            <MaterialCommunityIcons
                              name="chevron-right"
                              size={20}
                              color="#CCC"
                              style={{marginLeft: 10}}
                            />
                          )}
                        </View>
                      </View>
                    );
                  })()}
                </View>
              </>
            )}

            <Text style={[styles.sheetSectionLabel, {marginTop: 12}]}>
              All profiles
            </Text>
            <ScrollView style={{maxHeight: 420}}>
              <View style={styles.sheetListContainer}>
                {sortedAccounts.map(acct => {
                  const isSelected =
                    acct.accountHash === selectedAccount?.accountHash;
                  const isDefault = acct.accountHash === defaultAccountHash;

                  return (
                    <View
                      key={acct.accountHash}
                      style={[
                        styles.optionCard,
                        isSelected && styles.optionCardSelected,
                        isDefault && styles.optionCardBest,
                      ]}
                    >
                      <TouchableOpacity
                        style={styles.optionMain}
                        activeOpacity={0.75}
                        onPress={() => {
                          if (!pickProfile(acct)) return;
                          setSelectedAccount(acct);
                          setPassword('');
                          clearErrors();
                          setSwitchSheetVisible(false);
                        }}
                      >
                        <View style={styles.optionInfo}>
                          <View style={styles.nameRow}>
                            <Text style={styles.optionName}>{acct.id}</Text>
                            {isDefault && (
                              <View style={styles.bestBadge}>
                                <Text style={styles.bestBadgeText}>DEFAULT</Text>
                              </View>
                            )}
                          </View>
                        </View>
                      </TouchableOpacity>

                      <View style={styles.optionRight}>
                        <TouchableOpacity
                          onPress={() => {
                            if (!pickProfile(acct)) return;
                            setDefaultProfile(acct.accountHash);
                            setSelectedAccount(acct);
                            setPassword('');
                            clearErrors();
                          }}
                          activeOpacity={0.75}
                          accessibilityRole="button"
                          accessibilityLabel="Set as default"
                          hitSlop={{top: 10, bottom: 10, left: 10, right: 10}}
                        >
                          <MaterialCommunityIcons
                            name={isDefault ? 'star' : 'star-outline'}
                            size={22}
                            color={isDefault ? Colors.infoButtonColor : '#B0B0B0'}
                          />
                        </TouchableOpacity>
                        {isSelected ? (
                          <MaterialCommunityIcons
                            name="check-circle"
                            size={22}
                            color={Colors.verusGreenColor}
                            style={{marginLeft: 10}}
                          />
                        ) : (
                          <MaterialCommunityIcons
                            name="chevron-right"
                            size={20}
                            color="#CCC"
                            style={{marginLeft: 10}}
                          />
                        )}
                      </View>
                    </View>
                  );
                })}
              </View>
            </ScrollView>
          </View>
        </SemiModal>
      </Portal>

      {/* Forgot password sheet */}
      <Portal>
        <SemiModal
          animationType="slide"
          transparent={true}
          visible={forgotSheetVisible}
          onRequestClose={() => setForgotSheetVisible(false)}
          title="Lost access?"
          flexHeight={0.01}
          contentContainerStyle={{
            borderTopLeftRadius: 16,
            borderTopRightRadius: 16,
            flex: 0,
            width: '100%',
            alignSelf: 'flex-end',
            paddingBottom: 12 + insets.bottom,
          }}
        >
          <View style={styles.sheetBody}>
            <Text style={styles.sheetParagraph}>
              Passwords can’t be reset.
            </Text>
            <Text style={styles.sheetParagraph}>
              To regain access, create a new profile and import your seed in the
              profile setup flow.
            </Text>
            <GradientButton onPress={handleCreateProfile} style={{marginTop: 10}}>
              {'Create new profile'}
            </GradientButton>
          </View>
        </SemiModal>
      </Portal>

      {/* Enable biometrics info sheet (informational only) */}
      <Portal>
        <SemiModal
          animationType="slide"
          transparent={true}
          visible={enableBiometricsInfoVisible}
          onRequestClose={() => setEnableBiometricsInfoVisible(false)}
          flexHeight={0.01}
          contentContainerStyle={{
            borderTopLeftRadius: 16,
            borderTopRightRadius: 16,
            flex: 0,
            width: '100%',
            alignSelf: 'flex-end',
            paddingBottom: 12 + insets.bottom,
          }}
        >
          <View>
            <View style={styles.sheetHeader}>
              <Button
                onPress={() => setEnableBiometricsInfoVisible(false)}
                textColor={Colors.primaryColor}
              >
                Close
              </Button>
              <Text style={styles.sheetTitle}>Enable biometrics</Text>
              <View style={styles.sheetHeaderSpacer} />
            </View>

            <View style={styles.sheetBody}>
              <Text style={styles.sheetParagraph}>
                Biometric unlock isn’t enabled for this profile.
              </Text>
              <Text style={styles.sheetParagraph}>
                After unlocking, enable it in Settings → Profile Settings → Setup
                Biometric Authentication.
              </Text>
            </View>
          </View>
        </SemiModal>
      </Portal>
    </KeyboardAvoidingView>
    </SafeAreaView>
  );
};

export default Unlock;

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.secondaryColor,
  },
  centered: {
    justifyContent: 'center',
    alignItems: 'center',
  },
  topPills: {
    position: 'absolute',
    right: 24,
    flexDirection: 'row',
    alignItems: 'center',
    zIndex: 2,
  },
  poweredPill: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 999,
    backgroundColor: 'rgba(49, 101, 212, 0.95)',
    marginRight: 8,
  },
  poweredText: {
    color: Colors.secondaryColor,
    fontSize: 11.5,
    fontWeight: '600',
    marginRight: 8,
    letterSpacing: -0.2,
  },
  scroll: {
    flex: 1,
  },
  scrollContent: {
    flexGrow: 1,
    paddingTop: 80,
    paddingHorizontal: 24,
    justifyContent: 'center',
  },
  unlockPanel: {
    // Transparent container now
    marginBottom: 40,
  },
  panelSection: {
    alignItems: 'center',
    marginBottom: 24,
  },
  profileSelector: {
    alignItems: 'center',
    paddingVertical: 10,
    paddingHorizontal: 20,
  },
  welcomeText: {
    fontSize: 13,
    color: '#999',
    marginBottom: 4,
    fontWeight: '600',
    letterSpacing: 0.5,
    textTransform: 'uppercase',
  },
  profileNameRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  profileName: {
    fontSize: 24,
    fontWeight: '700',
    color: Colors.quinaryColor,
    letterSpacing: -0.5,
  },
  biometricSection: {
    alignItems: 'center',
    marginBottom: 24,
  },
  biometricBigButton: {
    width: 80,
    height: 80,
    borderRadius: 40,
    backgroundColor: 'transparent',
    borderWidth: 2,
    borderColor: '#E6E6E6',
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 8,
  },
  biometricLabel: {
    fontSize: 13,
    color: Colors.quaternaryColor,
    fontWeight: '600',
  },
  divider: {
    flexDirection: 'row',
    alignItems: 'center',
    width: '100%',
    paddingHorizontal: 40,
    marginTop: 16,
  },
  dividerLine: {
    flex: 1,
    height: 1,
    backgroundColor: '#EEE',
  },
  dividerText: {
    marginHorizontal: 12,
    color: '#BBB',
    fontSize: 12,
    fontWeight: '600',
  },
  passwordSection: {
    width: '100%',
  },
  passwordInputContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F7F7F7',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: 'transparent',
    marginBottom: 16,
    height: 52,
  },
  passwordInputFocused: {
    backgroundColor: '#FFF',
    borderColor: Colors.primaryColor,
    shadowColor: Colors.primaryColor,
    shadowOpacity: 0.1,
    shadowRadius: 4,
    shadowOffset: {width: 0, height: 2},
  },
  passwordInputError: {
    backgroundColor: '#FFF',
    borderColor: Colors.warningButtonColor,
    shadowColor: Colors.warningButtonColor,
    shadowOpacity: 0.12,
    shadowRadius: 4,
    shadowOffset: {width: 0, height: 2},
  },
  passwordInput: {
    flex: 1,
    height: 52,
    paddingHorizontal: 16,
    fontSize: 16,
    color: '#000',
  },
  passwordEye: {
    paddingHorizontal: 16,
    height: '100%',
    justifyContent: 'center',
  },
  deviceLockText: {
    marginBottom: 16,
    color: Colors.quaternaryColor,
    fontSize: 15,
    lineHeight: 21,
    textAlign: 'center',
  },
  errorText: {
    marginBottom: 16,
    color: Colors.warningButtonColor,
    fontSize: 13,
    textAlign: 'center',
  },
  unlockButton: {
    marginBottom: 16,
  },
  unlockLoadingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  unlockLoadingText: {
    color: Colors.secondaryColor,
    fontWeight: '700',
    fontSize: 16,
  },
  forgotButton: {
    alignSelf: 'center',
    padding: 8,
  },
  linkTextNeutral: {
    color: '#888',
    fontSize: 14,
    fontWeight: '500',
  },
  bottomLinks: {
    position: 'absolute',
    left: 0,
    right: 0,
    alignItems: 'center',
  },
  createProfileButton: {
    borderRadius: 22,
    borderWidth: 0,
    backgroundColor: '#EBF6FF',
    width: 180,
    elevation: 0,
    shadowColor: 'transparent',
    shadowOpacity: 0,
    shadowRadius: 0,
    shadowOffset: { width: 0, height: 0 },
  },
  createProfileLabel: {
    color: Colors.primaryColor,
    fontWeight: '700',
    fontSize: 16,
    textTransform: 'none',
    letterSpacing: -0.2,
  },
  // Sheets styles (kept largely the same)
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingBottom: 12,
  },
  sheetHeaderSpacer: {
    width: 64,
  },
  sheetTitle: {
    fontSize: 16,
    fontWeight: '600',
    color: Colors.quinaryColor,
  },
  sheetSectionLabel: {
    paddingHorizontal: 16,
    paddingTop: 4,
    paddingBottom: 6,
    fontSize: 12,
    fontWeight: '700',
    color: '#666666',
    textTransform: 'uppercase',
    letterSpacing: 0.6,
  },
  sheetBody: {
    paddingHorizontal: 16,
    paddingBottom: 32,
    paddingTop: 8,
  },
  sheetParagraph: {
    fontSize: 14,
    color: '#444444',
    lineHeight: 20,
    marginBottom: 12,
  },
  sheetListContainer: {
    paddingHorizontal: 16,
    paddingBottom: 8,
  },
  optionCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#F8F8F8',
    borderRadius: 12,
    paddingVertical: 14,
    paddingHorizontal: 14,
    marginBottom: 10,
    borderWidth: 2,
    borderColor: 'transparent',
  },
  optionCardSelected: {
    backgroundColor: '#E8F5E8',
    borderColor: Colors.verusGreenColor,
  },
  optionCardBest: {
    backgroundColor: '#F0FFF0',
  },
  optionMain: {
    flex: 1,
    paddingRight: 10,
  },
  optionInfo: {
    flex: 1,
  },
  nameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
  },
  optionName: {
    fontSize: 16,
    fontWeight: '600',
    color: '#1A1A1A',
  },
  optionRight: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  bestBadge: {
    marginLeft: 8,
    paddingHorizontal: 6,
    paddingVertical: 2,
    backgroundColor: '#D4EDDA',
    borderRadius: 4,
  },
  bestBadgeText: {
    fontSize: 10,
    fontWeight: '700',
    color: Colors.verusGreenColor,
    letterSpacing: 0.5,
  },
});

