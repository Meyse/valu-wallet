// Change password (Security; not drawn). One password for all accounts: the change re-encrypts the
// open account and every account with the same password in one journal, or none
// (changePasswordForAll). The new password follows the rule of Create password (logic/password.js).
import React, {useEffect, useRef, useState} from 'react';
import {StyleSheet, View} from 'react-native';
import ValuButton from '../components/ValuButton';
import {DenseScreen, ErrorText, Heading, TopBar, useFocusOnArrival} from '../components/Layout';
import {METER_ROOM, Meter, PasswordField} from '../components/PasswordFields';
import StepIcon from '../components/StepIcons';
import Sheet from '../components/Sheet';
import Icon from '../components/Icon';
import {getPasswordGate, warmPasswordScorer} from '../logic/password';
import {changePasswordForAll} from './accountActions';

export default function ChangePassword({navigation}) {
  const [current, setCurrent] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [done, setDone] = useState(null);
  const first = useRef(null);
  const second = useRef(null);
  const third = useRef(null);
  const gate = getPasswordGate(password, confirm);
  const canSubmit = current.length > 0 && gate.canContinue && !busy;

  useFocusOnArrival(() => first.current?.focus());
  useEffect(() => {
    const t = setTimeout(warmPasswordScorer, 0);
    return () => clearTimeout(t);
  }, []);

  const submit = async () => {
    if (!canSubmit) return;
    setBusy(true);
    setError(null);
    try {
      const result = await changePasswordForAll(current, password);
      setCurrent('');
      setPassword('');
      setConfirm('');
      setDone(result);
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

  const close = () => {
    setDone(null);
    navigation.goBack();
  };

  return (
    <>
      <DenseScreen
        topBar={<TopBar onBack={() => navigation.goBack()} />}
        footer={<ValuButton label="Change password" onPress={submit} disabled={!canSubmit} loading={busy} testID="change-password-submit" />}>
        <View style={styles.content}>
          <Heading icon={<StepIcon name="password" />} title="Change password" body="The new password opens all accounts on this phone." />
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
                onSubmit={() => second.current?.focus()}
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
                onSubmit={() => third.current?.focus()}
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
              <ErrorText>{gate.error === 'mismatch' ? 'Passwords do not match.' : null}</ErrorText>
            </View>
          </View>
        </View>
      </DenseScreen>
      <Sheet
        visible={done != null}
        onClose={close}
        icon={<Icon name="shieldCheck" />}
        title="Password changed"
        body={
          done?.faceId === 'off'
            ? 'The new password opens all accounts on this phone. Face ID is off now. You can turn it on in Security.'
            : 'The new password opens all accounts on this phone.'
        }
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
