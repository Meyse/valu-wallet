// V11 "Name your profile" and its states "Name filled" and "Name already exists" (Paper page
// "Onboarding - Valu login (draft 2026-12-08)"). Recover: after the import step.
// "I'm new to Valu" (mockup v2, Max 2026-12-16): the first step, "What's your name?", a centred
// heading and a card with the field, no step list. The name is the profile name (and Create a Valu@
// address starts from it). Always before Create password. Rule: logic/profileName.js. Continue is off while the name is
// empty. On Continue the name is checked against the profiles on the phone; a duplicate shows the
// error, and Continue stays off until the name changes.
// Add profile (A2, A6): the same step inside the app, without a step list, with the button "Add
// account". After a recover way, the wallet is first looked up among the accounts on the phone: an
// account that holds it opens instead, with A5, and the name step is skipped.
import React, {useEffect, useRef, useState} from 'react';
import {ActivityIndicator, Platform, Pressable, StyleSheet, View} from 'react-native';
import {TEXT_FIELD_LABEL, Text, TextInput} from '../../components/Text';
import {readStoredAccounts} from '../../../utils/asyncStore/authDataStorage';
import {publicIdsForSecret} from '../../accounts/walletIdentity';
import {accountHoldingWallet} from '../../accounts/accountList';
import {adoptCloudBackupIds} from '../../state/backupState';
import {useAccounts} from '../../accounts/AccountsContext';
import {useSelector} from 'react-redux';
import ValuButton from '../../components/ValuButton';
import {DenseScreen, ErrorText, Heading, StepList, TopBar, useFocusOnArrival} from '../../components/Layout';
import {FieldCard, fieldStyles} from '../fieldCard';
import StepIcon from '../../components/StepIcons';
import {PROFILE_NAME_MAX, checkProfileName} from '../../logic/profileName';
import {biometryName} from '../../logic/biometry';
import {ROUTES, nextRoute, stepListFor} from '../../logic/steps';
import {colors, radius, type} from '../../theme/tokens';
import {useOnboarding} from '../OnboardingContext';
import TestnetSheet, {TESTNET_TAPS} from '../TestnetSheet';

const NO_AUTOFILL = Platform.select({
  ios: {textContentType: 'none', autoCorrect: false},
  default: {autoComplete: 'off', importantForAutofill: 'no', autoCorrect: false},
});

export default function NameProfile({navigation, route}) {
  const ob = useOnboarding();
  const accounts = useSelector(state => state.authentication.accounts);
  const [value, setValue] = useState(ob.profileName ?? '');
  const [focused, setFocused] = useState(false);
  // The cut name that Continue found on the phone. The error stays until the name changes.
  const [taken, setTaken] = useState(null);
  const input = useRef(null);
  // Add profile only: the hidden testnet switch, as on Welcome (7 taps on the title).
  const taps = useRef(0);
  const [testSheet, setTestSheet] = useState(false);
  const onTitleTap = () => {
    taps.current += 1;
    if (taps.current >= TESTNET_TAPS) {
      taps.current = 0;
      setTestSheet(true);
    }
  };
  // Creating sends the user back here when the phone already has a profile with this name, also
  // when the store did not list it (a startup that failed before it loaded the accounts).
  const takenParam = route?.params?.taken;
  const takenAt = route?.params?.at;
  // A cloud restore (ImportCloud): the date and name of the file that opened. It can be an older
  // file of the backup than the list showed.
  const restored = route?.params?.restored;
  const restoredText = restored?.date
    ? restored.name
      ? `Restored the backup of ${restored.name} from ${restored.date}.`
      : `Restored the backup from ${restored.date}.`
    : null;
  useEffect(() => {
    if (takenParam != null) setTaken(takenParam);
  }, [takenParam, takenAt]);
  const biometry = ob.biometry?.biometry === true;
  const add = ob.mode === 'add';
  // "I'm new to Valu": the first step (mockup v2).
  const newUser = !add && ob.path === 'create';
  const accountsUi = useAccounts();
  const steps = stepListFor(ob.path, ROUTES.name, {biometry, bioName: biometryName(ob.biometry), add});
  // A5: a recovered wallet that an account on this phone holds. Looked up once per secret.
  const [checking, setChecking] = useState(add && ob.path === 'import');
  useEffect(() => {
    if (!(add && ob.path === 'import')) return;
    let alive = true;
    setChecking(true);
    (async () => {
      let holder = null;
      try {
        const [ids, stored] = await Promise.all([publicIdsForSecret(ob.secret), readStoredAccounts()]);
        holder = accountHoldingWallet(stored, ids);
      } catch (e) {
        holder = null;
      }
      if (!alive) return;
      if (holder) {
        // A cloud restore of this wallet: the account keeps the ids of the opened file, so its next
        // save does not make a second row in the restore list. A failed write only loses that.
        if (ob.cloudBackupId) {
          await adoptCloudBackupIds(holder.accountHash, {
            cloudBackupId: ob.cloudBackupId,
            cloudWalletId: ob.cloudWalletId,
          }).catch(() => {});
          if (!alive) return;
        }
        // The phrase or key is not needed: drop it, leave Add profile, open that account.
        ob.reset();
        navigation.getParent()?.goBack();
        accountsUi?.showAlreadyHave(holder);
        return;
      }
      setChecking(false);
    })();
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [add, ob.path, ob.secret]);

  useFocusOnArrival(() => !checking && input.current?.focus());

  const result = checkProfileName(value, accounts);
  const duplicate = taken != null && result.name === taken;
  const canContinue = result.status !== 'empty' && result.status !== 'tooLong' && !duplicate;

  const next = () => {
    if (!canContinue) return;
    if (result.status === 'duplicate') {
      setTaken(result.name);
      return;
    }
    ob.setProfileName(result.name);
    navigation.navigate(nextRoute(ob.path, ROUTES.name, {biometry, add}));
  };

  if (checking) {
    return (
      <DenseScreen topBar={<TopBar onBack={() => navigation.goBack()} />}>
        <View style={styles.checking} testID="add-name-checking">
          <ActivityIndicator color={colors.text} />
        </View>
      </DenseScreen>
    );
  }

  const field = (
    <TextInput
      ref={input}
      value={value}
      onChangeText={setValue}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      maxLength={PROFILE_NAME_MAX}
      placeholder={newUser ? 'Your name' : 'For example, Main wallet'}
      placeholderTextColor={colors.textPlaceholder}
      autoCapitalize={newUser ? 'words' : 'sentences'}
      returnKeyType="done"
      submitBehavior="blurAndSubmit"
      onSubmitEditing={next}
      selectionColor={colors.accent}
      cursorColor={colors.accent}
      accessibilityLabel={newUser ? 'Your name' : 'Profile name'}
      style={[type.bodyLarge, newUser ? [fieldStyles.input, styles.grow] : styles.input]}
      testID="name-input"
      {...NO_AUTOFILL}
    />
  );
  const duplicateText = duplicate ? 'A profile with this name already exists. Choose a different name.' : null;

  if (newUser) {
    return (
      <DenseScreen
        topBar={<TopBar onBack={() => navigation.goBack()} />}
        footer={<ValuButton label="Continue" onPress={next} disabled={!canContinue} testID="name-continue" />}>
        <View style={styles.cardContent}>
          <Heading centered title="What's your name?" body="This is the name on your profile." />
          <FieldCard label="Your name">
            <View style={[fieldStyles.field, focused && fieldStyles.focused, duplicate && fieldStyles.error]}>{field}</View>
            <ErrorText reveal>{duplicateText}</ErrorText>
          </FieldCard>
        </View>
      </DenseScreen>
    );
  }

  const Steps = add ? React.Fragment : StepList;
  const stepProps = add ? {} : {done: steps.done, next: steps.next};
  return (
    <DenseScreen
      topBar={<TopBar onBack={() => navigation.goBack()} />}
      footer={
        <ValuButton
          label={add ? 'Add profile' : 'Continue'}
          onPress={next}
          disabled={!canContinue}
          testID={add ? 'add-name-submit' : 'name-continue'}
        />
      }>
      <Steps {...stepProps}>
        <View style={styles.content}>
          <Pressable accessible={false} focusable={false} onPress={add ? onTitleTap : undefined} testID="name-title-tap">
            <Heading icon={<StepIcon name="profile" />} title="Name your profile" body="This name shows on this phone and in your cloud backup." />
          </Pressable>
          {add && ob.testProfile ? (
            <Text style={[type.body, styles.test]} testID="name-testnet-label">
              Testnet wallet
            </Text>
          ) : null}
          {restoredText ? (
            <Text style={[type.body, styles.note]} testID="name-restored">
              {restoredText}
            </Text>
          ) : null}
          <View style={styles.group}>
            <Text {...TEXT_FIELD_LABEL} style={[type.labelSmall, styles.label]}>Profile name</Text>
            <View style={[styles.field, focused && styles.focused, duplicate && styles.error]}>{field}</View>
            <ErrorText reveal>{duplicateText}</ErrorText>
          </View>
        </View>
      </Steps>
      {add ? (
        <TestnetSheet
          visible={testSheet}
          onClose={() => setTestSheet(false)}
          testProfile={ob.testProfile}
          onConfirm={ob.setTestProfile}
          testID="name-testnet-confirm"
        />
      ) : null}
    </DenseScreen>
  );
}

const styles = StyleSheet.create({
  content: {gap: 24},
  cardContent: {gap: 32},
  grow: {flex: 1},
  checking: {paddingTop: 80, alignItems: 'center'},
  group: {gap: 8},
  label: {color: colors.text},
  note: {color: colors.textSecondary},
  test: {color: colors.highlight},
  field: {
    minHeight: 56,
    justifyContent: 'center',
    paddingHorizontal: 20,
    borderRadius: radius.field,
    backgroundColor: colors.fillField,
    borderWidth: 1,
    // A field needs an edge of 3:1 (accessibility rule 2).
    borderColor: colors.borderField,
  },
  focused: {borderColor: colors.accent},
  error: {borderColor: colors.error},
  input: {color: colors.text, padding: 0},
});
