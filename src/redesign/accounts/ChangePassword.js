// Change password (Security; not drawn). One password for all accounts: the change re-encrypts the
// open account and every account with the same password in one journal, or none
// (changePasswordForAll). The new password follows the rule of Create password (logic/password.js).
import React, {useEffect, useRef, useState} from 'react';
import {StyleSheet, View} from 'react-native';
import {useStore} from 'react-redux';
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
import {changePasswordCopy} from './changePasswordCopy';
import {useModalHandover} from './modalHandover';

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
  const canSubmit = current.length > 0 && gate.canContinue && !busy;

  useFocusOnArrival(() => first.current?.focus());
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
    const faceIdBefore =
      (auth.accounts ?? []).find(a => a.accountHash === auth.activeAccount?.accountHash)?.biometry === true;
    try {
      const result = await changePasswordForAll(current, password);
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
        footer={<ValuButton label="Change password" onPress={submit} disabled={!canSubmit} loading={busy} testID="change-password-submit" />}>
        <View style={styles.content}>
          <Heading icon={<StepIcon name="password" />} title="Change password" body={changePasswordCopy({kept}).before} />
          <View style={styles.fields}>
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
              <ErrorText>{gate.error === 'mismatch' ? 'Passwords do not match. Enter the same password in both fields.' : null}</ErrorText>
            </View>
          </View>
        </View>
      </DenseScreen>
      <Sheet
        visible={doneSheet.visible('done')}
        onDismiss={() => doneSheet.onDismiss('done')}
        onClose={close}
        icon={<Icon name="shieldCheck" />}
        title="Password changed"
        body={done ? changePasswordCopy({kept: done.kept, opened: done.opened, faceId: done.faceId, faceIdBefore: done.faceIdBefore, biometryName: biometryName(biometry)}).done : ''}
        grabber
        testID="change-password-done-sheet"
        buttons={[{label: 'Close', onPress: close, testID: 'change-password-done-close'}]}
      />
    </>
  );
}

const styles = StyleSheet.create({
  content: {gap: 24},
  fields: {gap: 16},
});
