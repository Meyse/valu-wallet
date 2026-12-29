// The small sheets of the card backup request, over its page: the password that locks the backup, "Hold
// the card" (Android; iOS has a system sheet), and the check of the written card. One sheet at a time.
// The password lives in this component only while its sheet is open, and goes to the caller once.
import React, {forwardRef, useEffect, useImperativeHandle, useRef, useState} from 'react';
import {Platform, StyleSheet, View} from 'react-native';
import {useSelector} from 'react-redux';
import Icon from '../components/Icon';
import {ErrorText} from '../components/Layout';
import PasswordPill from '../components/PasswordPill';
import Sheet from '../components/Sheet';
import {TextLink} from '../components/ValuButton';
import {useAfterDismiss} from '../components/useAfterDismiss';
import {cancelChipWrite} from '../backup/chipBackup';
import {useWalletAuth} from '../backup/useWalletAuth';
import {getPasswordGate, warmPasswordScorer} from '../logic/password';
import {selectOpenDeviceLock} from '../unlock/deviceLockUnlock';
import {checkPinForUser} from '../../utils/asyncStore/authDataStorage';

const IS_ANDROID = Platform.OS === 'android';
const ERRORS = {
  wrong: 'This password is not right. Try again.',
  weak: 'Make it longer. Try 3 or 4 unrelated words.',
  mismatch: 'The passwords do not match. Enter the same password in both fields.',
  lock: 'The phone lock did not open Valu Wallet. Try again.',
};

// ref:
//   unlock() -> {seeds, password} or null (stopped). The same choice as the backup screen (ChipPassword):
//     the wallet password locks the backup and opens the phrase; or a password of its own for the card,
//     and then the wallet check opens the phrase. A "Lock your wallet" profile has no password to type:
//     always a password of its own.
//   stage('hold' | 'writing' | 'reading' | null): Android shows what to do with the card.
//   isStopped(): the user tapped Cancel in this attempt, or the page is gone.
//   askCheck(error) -> true (check the card now) or false (done without the check).
export default forwardRef(function CardBackupSheets(props, ref) {
  const account = useSelector(s => s.authentication.activeAccount);
  const deviceLock = useSelector(selectOpenDeviceLock);
  const auth = useWalletAuth({body: 'Enter the password of this profile to write its recovery phrase to the card.', prompt: 'Write your backup to a card'});
  // {kind: 'password' | 'check', error}; stage: the card sheet.
  const [ask, setAsk] = useState(null);
  const [stage, setStage] = useState(null);
  const [ownChoice, setOwn] = useState(false);
  const own = ownChoice || deviceLock;
  const [password, setPassword] = useState('');
  const [repeat, setRepeat] = useState('');
  const [failed, setFailed] = useState(null);
  const [checking, setChecking] = useState(false);
  const second = useRef(null);
  const pending = useRef(null);
  const closing = useRef(false);
  // Ends the wallet check that is open when the page goes away. One per check, dropped after it: a promise
  // that lives longer would keep the result (seeds, password) of each check.
  const endCheck = useRef(null);
  const cardBusy = useRef(false);
  // Cancel on the card sheet. Kept: it can come before there is an NFC call to stop.
  const cardStopped = useRef(false);
  const gone = useRef(false);
  const stopCard = () => {
    cardStopped.current = true;
    cancelChipWrite();
  };
  const next = useAfterDismiss();

  const clear = () => {
    setPassword('');
    setRepeat('');
    setFailed(null);
  };
  // Closes the open question. The caller goes on once it is gone (iOS drops a sheet that comes earlier).
  const settle = value => {
    const resolve = pending.current;
    if (!resolve || closing.current) return;
    // `pending` stays until the sheet is gone: a page that goes away meanwhile still ends the question.
    closing.current = true;
    setAsk(null);
    clear();
    next.after('ask', () => {
      pending.current = null;
      resolve(value);
    });
  };
  const open = question => {
    // A new attempt: a Cancel of the last one is over.
    cardStopped.current = false;
    if (gone.current) return Promise.resolve(null);
    return new Promise(resolve => {
      pending.current = resolve;
      closing.current = false;
      setAsk(question);
    });
  };

  // The page goes away: no question stays open, and no card is written after it.
  useEffect(() => {
    gone.current = false;
    return () => {
      gone.current = true;
      endCheck.current?.();
      pending.current?.(null);
      pending.current = null;
      if (cardBusy.current) cancelChipWrite();
    };
  }, []);
  const asksPassword = ask?.kind === 'password';
  useEffect(() => {
    if (!asksPassword || !own) return undefined;
    const timer = setTimeout(warmPasswordScorer, 0);
    return () => clearTimeout(timer);
  }, [asksPassword, own]);

  useImperativeHandle(ref, () => ({
    unlock: async () => {
      const typed = await open({kind: 'password'});
      if (!typed) return null;
      if (typed.seeds) return typed;
      if (gone.current) return null;
      const result = await new Promise((resolve, reject) => {
        endCheck.current = () => resolve(null);
        auth.ask().then(resolve, reject);
      }).finally(() => {
        endCheck.current = null;
      });
      if (gone.current) return null;
      if (result) return {seeds: result.seeds, password: typed.password};
      const state = auth.lockState();
      if (state === 'missing' || state === 'no-lock' || state === 'failed') throw Object.assign(new Error(ERRORS.lock), {plain: true});
      return null;
    },
    stage: now => {
      cardBusy.current = now != null;
      if (!gone.current) setStage(now);
    },
    isStopped: () => gone.current || cardStopped.current,
    askCheck: async error => (await open({kind: 'check', error})) === true,
  }));

  const gate = asksPassword && own ? getPasswordGate(password, repeat) : null;
  const ready = own ? !!gate?.canContinue : password.length > 0;
  const submit = async () => {
    if (checking || !ready) return;
    if (own) return settle({password});
    setChecking(true);
    try {
      settle({seeds: await checkPinForUser(password, account.id, false), password});
    } catch (e) {
      setFailed('wrong');
    } finally {
      setChecking(false);
    }
  };
  const error = own ? gate?.error : failed;
  const isCheck = ask?.kind === 'check';
  // The words stay while the sheet slides out.
  const shown = useRef({});
  if (ask) shown.current = ask;
  const cardStage = IS_ANDROID ? stage : null;
  const lastStage = useRef(null);
  if (cardStage) lastStage.current = cardStage;

  return (
    <>
      <Sheet
        visible={asksPassword}
        onClose={() => !checking && settle(null)}
        onDismiss={() => next.dismissed('ask')}
        swipe={!checking}
        holdsAction
        icon={<Icon name="shieldAlert" />}
        title="Lock the backup"
        body={own ? 'Choose a password for the card. You need it to restore from the card.' : 'Enter your Valu Wallet password. You need it to restore from the card.'}
        testID="card-password-sheet"
        buttons={[
          {label: 'Continue', variant: 'accent', onPress: submit, loading: checking, disabled: !ready, testID: 'card-password-continue'},
          {label: 'Cancel', onPress: () => settle(null), disabled: checking, testID: 'card-password-cancel'},
        ]}>
        <View style={styles.fields}>
          <PasswordPill
            value={password}
            onChangeText={t => {
              setPassword(t);
              setFailed(null);
            }}
            label={own ? 'Card password' : 'Valu Wallet password'}
            error={error === 'wrong' || error === 'weak'}
            editable={!checking}
            returnKeyType={own ? 'next' : 'done'}
            onSubmitEditing={own ? () => second.current?.focus() : submit}
            testID="card-password"
          />
          {own ? (
            <PasswordPill ref={second} value={repeat} onChangeText={setRepeat} label="Repeat password" error={error === 'mismatch'} editable={!checking} onSubmitEditing={submit} testID="card-password-repeat" />
          ) : null}
          <ErrorText>{ERRORS[error]}</ErrorText>
          {deviceLock ? null : (
            <View style={styles.links}>
              <TextLink
                label={own ? 'Use the Valu Wallet password' : 'Use a different password'}
                onPress={() => {
                  if (checking) return;
                  setOwn(o => !o);
                  clear();
                }}
                testID="card-password-mode"
              />
            </View>
          )}
        </View>
      </Sheet>
      <Sheet
        visible={isCheck}
        onClose={() => settle(false)}
        onDismiss={() => next.dismissed('ask')}
        holdsAction
        icon={<Icon name="nfcCard48" />}
        title={shown.current.error ? 'Card not checked' : 'Backup written'}
        body={shown.current.error ?? 'Hold the card to your phone once more, so Valu Wallet can check the backup on it.'}
        testID="card-check-sheet"
        buttons={[
          {label: 'Check the card', variant: 'accent', onPress: () => settle(true), testID: 'card-check'},
          {label: 'Skip the check', onPress: () => settle(false), testID: 'card-check-skip'},
        ]}
      />
      <Sheet
        visible={cardStage != null}
        onClose={stopCard}
        holdsAction
        icon={<Icon name="nfcCard48" />}
        title={lastStage.current === 'writing' ? 'Writing to the card' : 'Hold the card'}
        body={lastStage.current === 'writing' ? 'Hold still.' : 'Hold the card against the back of your phone.'}
        testID="card-hold-sheet"
        buttons={[{label: 'Cancel', variant: 'subtle', onPress: stopCard, testID: 'card-hold-cancel'}]}
      />
      {auth.element}
    </>
  );
});

const styles = StyleSheet.create({
  fields: {gap: 8},
  links: {flexDirection: 'row', justifyContent: 'center', minHeight: 44},
});
