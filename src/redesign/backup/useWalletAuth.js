// The check the app makes today before it shows the recovery phrase (Profile settings, "Recover
// seed": PasswordCheck): Face ID or Touch ID when the wallet uses it, else the wallet password.
// A "Lock your wallet" account (option B): the system prompt only (unlock/deviceLockUnlock.js).
// Both end in checkPinForUser, which decrypts the stored seeds with the password. The seeds and the
// password are returned to the caller only; nothing is logged or stored.
// gone(): resolves once the password sheet is gone (iOS: its onDismiss; Android, or no sheet: at
// once). The caller opens its next sheet only then: iOS drops a Modal presented while this one is
// still leaving. The caller keeps no seed while it waits.
import React, {useEffect, useRef, useState} from 'react';
import {Platform, StyleSheet, View} from 'react-native';
import {useSelector} from 'react-redux';
import Sheet from '../components/Sheet';
import Icon from '../components/Icon';
import PasswordPill from '../components/PasswordPill';
import {ErrorText} from '../components/Layout';
import {checkPinForUser} from '../../utils/asyncStore/authDataStorage';
import {getUnlockBiometricPassword} from '../../utils/keychain/biometrics';
import {getSupportedBiometryType} from '../../utils/keychain/keychain';
import {DISMISS_FALLBACK_MS} from '../accounts/modalHandover';
import {checkWithDeviceLock, selectOpenDeviceLock} from '../unlock/deviceLockUnlock';

const IS_IOS = Platform.OS === 'ios';

const PROMPT = 'Show your recovery phrase';

export function useWalletAuth({title = 'Enter your password', body, prompt = PROMPT} = {}) {
  const account = useSelector(state => state.authentication.activeAccount);
  const deviceLock = useSelector(selectOpenDeviceLock);
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState('');
  const [error, setError] = useState(false);
  const [checking, setChecking] = useState(false);
  const pending = useRef(null);
  const lastLockState = useRef(null);
  // The password sheet is on screen or still leaving; who waits for it to be gone.
  const leaving = useRef(false);
  const waiters = useRef([]);
  const fallback = useRef(null);
  useEffect(() => () => clearTimeout(fallback.current), []);

  const dismissed = () => {
    clearTimeout(fallback.current);
    leaving.current = false;
    const queue = waiters.current;
    waiters.current = [];
    queue.forEach(fn => fn());
  };
  const gone = () => (leaving.current ? new Promise(fn => waiters.current.push(fn)) : Promise.resolve());

  const settle = result => {
    const resolve = pending.current;
    pending.current = null;
    setOpen(false);
    setPassword('');
    setError(false);
    // A dismiss that never reports: move on, as modalHandover.
    if (IS_IOS) fallback.current = setTimeout(dismissed, DISMISS_FALLBACK_MS);
    else dismissed();
    resolve?.(result);
  };

  const check = async pw => {
    const seeds = await checkPinForUser(pw, account.id, false);
    return {seeds, password: pw};
  };

  // Resolves {seeds, password}, or null when the user cancels.
  // A "Lock your wallet" account (option B): only the system prompt (Face ID or the passcode); it has
  // no password to type, so no password sheet. A cancel or a secret that is gone resolves null
  // (lockState() says which).
  const ask = async () => {
    if (!account) return null;
    if (deviceLock) {
      const result = await checkWithDeviceLock(prompt, check);
      lastLockState.current = result?.state ?? null;
      return result?.state ? null : result;
    }
    if (account.biometry) {
      try {
        const supported = await getSupportedBiometryType();
        if (supported?.biometry) {
          // The one Face ID entry of all accounts first (account switcher).
          const {password: pw} = await getUnlockBiometricPassword(account.accountHash, prompt);
          if (pw != null) return await check(pw);
        }
      } catch (e) {
        // A cancel or a missing biometric store: ask for the password.
      }
    }
    return new Promise(resolve => {
      pending.current = resolve;
      leaving.current = true;
      setOpen(true);
    });
  };

  const submit = async () => {
    if (checking || password.length === 0) return;
    setChecking(true);
    try {
      settle(await check(password));
    } catch (e) {
      setError(true);
    } finally {
      setChecking(false);
    }
  };

  const element = (
    <Sheet
      visible={open}
      onClose={() => settle(null)}
      onDismiss={dismissed}
      icon={<Icon name="shieldAlert" />}
      title={title}
      body={body ?? 'Enter the password of this profile to continue.'}
      testID="wallet-auth-sheet"
      buttons={[
        {label: 'Continue', variant: 'accent', onPress: submit, loading: checking, disabled: password.length === 0, testID: 'wallet-auth-continue'},
        {label: 'Cancel', onPress: () => settle(null), testID: 'wallet-auth-cancel'},
      ]}>
      <View style={styles.field}>
        <PasswordPill
          value={password}
          onChangeText={t => {
            setPassword(t);
            setError(false);
          }}
          label="Password"
          error={error}
          editable={!checking}
          onSubmitEditing={submit}
          testID="wallet-auth-input"
        />
        <ErrorText>{error ? 'This password is not right. Try again.' : null}</ErrorText>
      </View>
    </Sheet>
  );

  // Option B: why the last ask resolved null ('cancelled', 'missing', 'no-lock', 'failed'), or null.
  const lockState = () => (deviceLock ? lastLockState.current : null);

  return {ask, gone, element, lockState, deviceLock};
}

const styles = StyleSheet.create({field: {gap: 8}});
