// Change password (Security; not drawn). One password for all accounts: the change re-encrypts the
// open account and every account with the same password in one journal, or none
// (changePasswordForAll). The new password follows the rule of Create password (logic/password.js).
// "Add a password" (option B, a "Lock your wallet" account): there is no current password; the
// system prompt (Face ID or the passcode) gives the phone lock secret, and the wallet is
// re-encrypted with the new password as in a change. The account then works as a password account
// with Face ID on.
import React, {useEffect, useRef, useState} from 'react';
import {StyleSheet, View} from 'react-native';
import {useSelector, useStore} from 'react-redux';
import ValuButton from '../components/ValuButton';
import {DenseScreen, ErrorText, Heading, TopBar, useFocusOnArrival} from '../components/Layout';
import {METER_ROOM, Meter, PasswordField} from '../components/PasswordFields';
import StepIcon from '../components/StepIcons';
import Sheet from '../components/Sheet';
import Icon from '../components/Icon';
import {getPasswordGate, warmPasswordScorer} from '../logic/password';
import {getSupportedBiometryType} from '../../utils/keychain/keychain';
import {biometryName} from '../logic/biometry';
import {accountsWithOwnPassword, changePasswordForAll} from './accountActions';
import {addPasswordKeptNote, changePasswordCopy} from './changePasswordCopy';
import {useModalHandover} from './modalHandover';
import {readSecret, selectOpenDeviceLock} from '../unlock/deviceLockUnlock';

const ADD_PROMPT = 'Add a password to Valu Wallet';

export default function ChangePassword({navigation}) {
  const [current, setCurrent] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [done, setDone] = useState(null);
  const store = useStore();
  // Names of the accounts that keep their own password (null: not known yet).
  const [kept, setKept] = useState(null);
  const [biometry, setBiometry] = useState(null);
  const first = useRef(null);
  const second = useRef(null);
  const third = useRef(null);
  // The next key moves focus after the keyboard has handled the key (Android: a focus move inside the
  // key handler let the keyboard close; QA round 2, point 2a).
  const focusNext = ref => () => requestAnimationFrame(() => ref.current?.focus());
  const gate = getPasswordGate(password, confirm);
  // Read once: after "Add a password" the record changes, and the done sheet keeps its copy.
  const deviceLockNow = useSelector(selectOpenDeviceLock);
  const [adding] = useState(deviceLockNow);
  const canSubmit = (adding || current.length > 0) && gate.canContinue && !busy;

  useFocusOnArrival(() => (adding ? second : first).current?.focus());
  useEffect(() => {
    const t = setTimeout(warmPasswordScorer, 0);
    return () => clearTimeout(t);
  }, []);
  useEffect(() => {
    getSupportedBiometryType()
      .then(setBiometry)
      .catch(() => setBiometry({biometry: false}));
  }, []);
  useEffect(() => {
    let live = true;
    accountsWithOwnPassword()
      .then(names => live && setKept(names))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, []);

  const submit = async () => {
    if (!canSubmit) return;
    setBusy(true);
    setError(null);
    // Face ID before the change (QA D7): the done sheet says "Face ID is off now" only when it was on.
    const auth = store.getState().authentication;
    const openRecord = (auth.accounts ?? []).find(a => a.accountHash === auth.activeAccount?.accountHash);
    const faceIdBefore = openRecord?.biometry === true || (openRecord?.deviceLock === true && biometry?.biometry === true);
    let old = current;
    if (adding) {
      const read = await readSecret(ADD_PROMPT);
      if (read.secret == null) {
        setBusy(false);
        if (read.state !== 'cancelled') setError('The phone lock did not open Valu Wallet. Try again.');
        return;
      }
      old = read.secret;
    }
    try {
      const result = await changePasswordForAll(old, password);
      old = null;
      setCurrent('');
      setPassword('');
      setConfirm('');
      setDone({...result, faceIdBefore});
    } catch (e) {
      setError(
        e?.code === 'INCORRECT_PASSWORD'
          ? 'Incorrect password. Try again.'
          : e?.code === 'REOPEN_FAILED'
            ? 'The password changed. Unlock with the new password.'
            : 'The password was not changed. Try again.',
      );
    } finally {
      setBusy(false);
    }
  };

  // Back to Security once the sheet is gone (QA D2: no navigation under a leaving Modal).
  const doneSheet = useModalHandover(done != null ? 'done' : null);
  const leaving = useRef(false);
  const close = () => {
    if (leaving.current) return;
    leaving.current = true;
    setDone(null);
    doneSheet.afterIdle(() => navigation.goBack());
  };

  return (
    <>
      <DenseScreen
        topBar={<TopBar onBack={() => navigation.goBack()} />}
        footer={<ValuButton label={adding ? 'Add password' : 'Change password'} onPress={submit} disabled={!canSubmit} loading={busy} testID="change-password-submit" />}>
        <View style={styles.content}>
          <Heading
            icon={<StepIcon name="password" />}
            title={adding ? 'Add a password' : 'Change password'}
            body={adding ? addBody(biometry?.biometry ? biometryName(biometry) : null, kept) : changePasswordCopy({kept}).before}
          />
          <View style={styles.fields}>
            {adding ? (
              <ErrorText>{error}</ErrorText>
            ) : (
            <View>
              <PasswordField
                label="Current password"
                value={current}
                onChangeText={t => {
                  setCurrent(t);
                  setError(null);
                }}
                inputRef={first}
                returnKeyType="next"
                onSubmit={focusNext(second)}
                error={error != null}
                testID="change-password-current"
              />
              <ErrorText>{error}</ErrorText>
            </View>
            )}
            <View>
              <PasswordField
                label="New password"
                value={password}
                onChangeText={setPassword}
                inputRef={second}
                returnKeyType="next"
                onSubmit={focusNext(third)}
                revealExtra={METER_ROOM}
                testID="change-password-new"
              />
              <Meter strength={gate.strength} />
              <ErrorText>{gate.error === 'weak' ? 'Make it longer. Try 3 or 4 unrelated words.' : null}</ErrorText>
            </View>
            <View>
              <PasswordField
                label="Confirm password"
                value={confirm}
                onChangeText={setConfirm}
                inputRef={third}
                placeholder="Repeat password"
                returnKeyType="done"
                onSubmit={submit}
                error={gate.error === 'mismatch'}
                testID="change-password-confirm"
              />
              <ErrorText reveal>{gate.error === 'mismatch' ? 'Passwords do not match. Enter the same password in both fields.' : null}</ErrorText>
            </View>
          </View>
        </View>
      </DenseScreen>
      <Sheet
        visible={doneSheet.visible('done')}
        onDismiss={() => doneSheet.onDismiss('done')}
        onClose={close}
        icon={<Icon name="shieldCheck" />}
        title={adding ? 'Password added' : 'Password changed'}
        body={done ? changePasswordCopy({kept: done.kept, opened: done.opened, faceId: done.faceId, faceIdBefore: done.faceIdBefore, biometryName: biometryName(biometry)}).done : ''}
        grabber
        testID="change-password-done-sheet"
        buttons={[{label: 'Close', onPress: close, testID: 'change-password-done-close'}]}
      />
    </>
  );
}

// Option B: what the password does once added (STE).
const addBody = (name, kept) =>
  `Your profiles are then encrypted with this password.${addPasswordKeptNote(kept)} You unlock Valu Wallet with the password${name ? ` or with ${name}` : ''}.`;

const styles = StyleSheet.create({
  content: {gap: 24},
  fields: {gap: 16},
});
