// V11 "Name your account" and its states "Name filled" and "Name already exists" (Paper page
// "Onboarding - Valu login (draft 2026-12-08)"). Create: the first step. Recover: after the import
// step. Always before Create password. Rule: logic/profileName.js. Continue is off while the name is
// empty. On Continue the name is checked against the profiles on the phone; a duplicate shows the
// error, and Continue stays off until the name changes.
import React, {useEffect, useRef, useState} from 'react';
import {Platform, StyleSheet, Text, TextInput, View} from 'react-native';
import {useSelector} from 'react-redux';
import ValuButton from '../../components/ValuButton';
import {DenseScreen, ErrorText, Heading, StepList, TopBar, useFocusOnArrival} from '../../components/Layout';
import StepIcon from '../../components/StepIcons';
import {PROFILE_NAME_MAX, checkProfileName} from '../../logic/profileName';
import {biometryName} from '../../logic/biometry';
import {ROUTES, nextRoute, stepListFor} from '../../logic/steps';
import {colors, radius, type} from '../../theme/tokens';
import {useOnboarding} from '../OnboardingContext';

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
  // Creating sends the user back here when the phone already has a profile with this name, also
  // when the store did not list it (a startup that failed before it loaded the accounts).
  const takenParam = route?.params?.taken;
  const takenAt = route?.params?.at;
  useEffect(() => {
    if (takenParam != null) setTaken(takenParam);
  }, [takenParam, takenAt]);
  const biometry = ob.biometry?.biometry === true;
  const steps = stepListFor(ob.path, ROUTES.name, {biometry, bioName: biometryName(ob.biometry)});

  useFocusOnArrival(() => input.current?.focus());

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
    navigation.navigate(nextRoute(ob.path, ROUTES.name, {biometry}));
  };

  return (
    <DenseScreen
      topBar={<TopBar onBack={() => navigation.goBack()} />}
      footer={<ValuButton label="Continue" onPress={next} disabled={!canContinue} testID="name-continue" />}>
      <StepList done={steps.done} next={steps.next}>
        <View style={styles.content}>
          <Heading icon={<StepIcon name="profile" />} title="Name your account" body="This name is only for this phone." />
          <View style={styles.group}>
            <Text style={[type.labelSmall, styles.label]}>Account name</Text>
            <View style={[styles.field, focused && styles.focused, duplicate && styles.error]}>
              <TextInput
                ref={input}
                value={value}
                onChangeText={setValue}
                onFocus={() => setFocused(true)}
                onBlur={() => setFocused(false)}
                maxLength={PROFILE_NAME_MAX}
                placeholder="For example, Main wallet"
                placeholderTextColor={colors.textPlaceholder}
                autoCapitalize="sentences"
                returnKeyType="done"
                submitBehavior="blurAndSubmit"
                onSubmitEditing={next}
                selectionColor={colors.accent}
                cursorColor={colors.accent}
                accessibilityLabel="Account name"
                style={[type.bodyLarge, styles.input]}
                testID="name-input"
                {...NO_AUTOFILL}
              />
            </View>
            <ErrorText>{duplicate ? 'An account with this name already exists.' : null}</ErrorText>
          </View>
        </View>
      </StepList>
    </DenseScreen>
  );
}

const styles = StyleSheet.create({
  content: {gap: 24},
  group: {gap: 8},
  label: {color: colors.text},
  field: {
    height: 56,
    justifyContent: 'center',
    paddingHorizontal: 20,
    borderRadius: radius.field,
    backgroundColor: colors.fillField,
    borderWidth: 1,
    borderColor: 'transparent',
  },
  focused: {borderColor: colors.accent},
  error: {borderColor: colors.error},
  input: {color: colors.text, padding: 0},
});
