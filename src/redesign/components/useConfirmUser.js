// The confirmation of logic/confirmUser.js with its password sheet, for a screen.
//   const {confirm, element, gone} = useConfirmUser();
//   const {status} = await confirm({reason: 'Confirm the change'});   // 'confirmed' | 'cancelled' | 'failed'
// Put `element` in the screen. The sheet shows only when the profile has no usable Face ID or
// fingerprint. gone(): resolves once the sheet has left the screen; open the next sheet only then
// (iOS drops a sheet that opens while another one leaves).
// asking: the password sheet is open. A caller that is a small sheet itself hides for that time (one sheet at a time),
// and passes holdsAction, as its own sheet has it (components/Sheet.js).
// The typed password stays in this sheet: it goes to the check only, and is cleared when it closes.
import React, {useCallback, useEffect, useRef, useState} from 'react';
import {Platform, StyleSheet, View} from 'react-native';
import {DISMISS_FALLBACK_MS} from '../accounts/modalHandover';
import {CONFIRM, confirmUser} from '../logic/confirmUser';
import Icon from './Icon';
import {ErrorText} from './Layout';
import PasswordPill from './PasswordPill';
import Sheet from './Sheet';

const IS_IOS = Platform.OS === 'ios';

export function useConfirmUser({title = 'Enter your password', body = 'Enter your Valu password to continue.', action = 'Confirm', holdsAction = false} = {}) {
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState('');
  const [error, setError] = useState(null);
  const [checking, setChecking] = useState(false);
  // The open question: {check, resolve}, or null.
  const question = useRef(null);
  const leaving = useRef(false);
  const waiters = useRef([]);
  const fallback = useRef(null);

  const dismissed = useCallback(() => {
    clearTimeout(fallback.current);
    leaving.current = false;
    waiters.current.splice(0).forEach(fn => fn());
  }, []);
  const gone = useCallback(() => (leaving.current ? new Promise(fn => waiters.current.push(fn)) : Promise.resolve()), []);

  const settle = useCallback(
    answer => {
      const asked = question.current;
      if (!asked) return;
      question.current = null;
      setOpen(false);
      setPassword('');
      setError(null);
      setChecking(false);
      // A dismiss that never reports: move on (accounts/modalHandover.js).
      if (IS_IOS) fallback.current = setTimeout(dismissed, DISMISS_FALLBACK_MS);
      else dismissed();
      asked.resolve(answer);
    },
    [dismissed],
  );

  // The screen goes away with an open question: no confirmation.
  useEffect(
    () => () => {
      clearTimeout(fallback.current);
      const asked = question.current;
      question.current = null;
      asked?.resolve(CONFIRM.CANCELLED);
      waiters.current.splice(0).forEach(fn => fn());
    },
    [],
  );

  const askPassword = useCallback(
    ({check}) =>
      new Promise(resolve => {
        question.current = {check, resolve};
        leaving.current = true;
        setOpen(true);
      }),
    [],
  );
  const confirm = useCallback(({reason}) => confirmUser({reason, askPassword}), [askPassword]);

  const submit = async () => {
    const asked = question.current;
    if (!asked || checking || password.length === 0) return;
    setChecking(true);
    setError(null);
    let right = null;
    try {
      right = await asked.check(password);
    } catch (e) {
      // The session ended, or the phone did not give the stored password.
    }
    // Closed while the check ran: that answer stands.
    if (question.current !== asked) return;
    if (right) {
      settle(CONFIRM.CONFIRMED);
      return;
    }
    setChecking(false);
    setError(right === false ? 'This password is not right. Try again.' : 'Could not check the password. Try again.');
  };
  const cancel = () => settle(CONFIRM.CANCELLED);

  const element = (
    <Sheet
      visible={open}
      onClose={cancel}
      onDismiss={dismissed}
      holdsAction={holdsAction}
      icon={<Icon name="shieldAlert" />}
      title={title}
      body={body}
      testID="confirm-user-sheet"
      buttons={[
        {label: action, variant: 'accent', onPress: submit, loading: checking, disabled: password.length === 0, testID: 'confirm-user-submit'},
        {label: 'Cancel', onPress: cancel, testID: 'confirm-user-cancel'},
      ]}>
      <View style={styles.field}>
        <PasswordPill
          value={password}
          onChangeText={text => {
            setPassword(text);
            setError(null);
          }}
          label="Password"
          error={!!error}
          editable={!checking}
          onSubmitEditing={submit}
          testID="confirm-user-input"
        />
        <ErrorText>{error}</ErrorText>
      </View>
    </Sheet>
  );

  return {confirm, element, gone, asking: open};
}

const styles = StyleSheet.create({field: {gap: 8}});
