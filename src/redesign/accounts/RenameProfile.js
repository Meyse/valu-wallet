// Profile name (Profile tab; Max 2026-12-17: onboarding asks no name, the app names the profile
// "Profile 1", and the user renames it here). Not drawn: the page of Change password (a page of the
// Home stack: iOS the shared glass back button, Android the full-screen page with predictive back),
// with the field of the old name step (DESIGN.md Text field). Only the shown name changes
// (accounts/profileRename.js); the icon, the colour and the photo stay. Rule: 1 to 50 characters,
// spaces at both ends cut, not the name of another profile (logic/profileName.js).
import React, {useMemo, useRef, useState} from 'react';
import {Platform, StyleSheet, View} from 'react-native';
import {useSelector} from 'react-redux';
import {useObjectSelector} from '../../hooks/useObjectSelector';
import {TEXT_FIELD_LABEL, Text, TextInput} from '../components/Text';
import ValuButton from '../components/ValuButton';
import {DenseScreen, ErrorText, Heading, TopBar, useFocusOnArrival} from '../components/Layout';
import StepIcon from '../components/StepIcons';
import {PROFILE_NAME_MAX, checkProfileRename} from '../logic/profileName';
import {useProfileLooks} from '../state/profileLook';
import {colors, radius, type} from '../theme/tokens';
import {profileDisplayName} from './accountList';
import {renameProfile} from './profileRename';

const NO_AUTOFILL = Platform.select({
  ios: {textContentType: 'none', autoCorrect: false},
  default: {autoComplete: 'off', importantForAutofill: 'no', autoCorrect: false},
});

export const RENAME_COPY = {
  title: 'Profile name',
  body: 'This name shows on this phone and in your cloud backup.',
  label: 'Profile name',
  save: 'Save',
  duplicate: 'A profile with this name already exists. Choose a different name.',
  tooLong: `Use at most ${PROFILE_NAME_MAX} characters.`,
  failed: 'The name was not saved. Try again.',
};

export default function RenameProfile({navigation}) {
  const openHash = useSelector(state => state.authentication.activeAccount?.accountHash ?? null);
  const stored = useObjectSelector(state => state.authentication.accounts);
  const looks = useProfileLooks((stored ?? []).map(a => a.accountHash));
  const names = useMemo(
    () => (stored ?? []).map(a => ({hash: a.accountHash, name: profileDisplayName(a, looks[a.accountHash])})),
    [stored, looks],
  );
  const current = names.find(n => n.hash === openHash)?.name ?? '';
  const others = names.filter(n => n.hash !== openHash).map(n => n.name);
  const [value, setValue] = useState(null);
  const shown = value ?? current;
  const [focused, setFocused] = useState(false);
  const [busy, setBusy] = useState(false);
  // 'duplicate' | 'tooLong' | 'failed' | null: the message under the field, until the name changes.
  const [error, setError] = useState(null);
  const input = useRef(null);
  const leaving = useRef(false);

  useFocusOnArrival(() => input.current?.focus());

  const result = checkProfileRename(shown, others, current);
  const canSave = !busy && openHash != null && (result.status === 'valid' || result.status === 'same') && (error == null || error === 'failed');

  const change = text => {
    setValue(text);
    setError(null);
  };

  const save = async () => {
    if (!canSave || leaving.current) return;
    if (result.status === 'same') {
      leaving.current = true;
      navigation.goBack();
      return;
    }
    setBusy(true);
    try {
      // Checked again against the stored profiles, then saved.
      const done = await renameProfile(openHash, shown);
      if (done.status === 'valid' || done.status === 'same') {
        leaving.current = true;
        navigation.goBack();
        return;
      }
      setError(done.status === 'duplicate' || done.status === 'tooLong' ? done.status : 'failed');
    } catch (e) {
      setError('failed');
    } finally {
      if (!leaving.current) setBusy(false);
    }
  };

  const showError = error ?? (result.status === 'duplicate' || result.status === 'tooLong' ? result.status : null);
  const message = showError ? RENAME_COPY[showError] : null;

  return (
    <DenseScreen
      topBar={<TopBar onBack={() => navigation.goBack()} />}
      footer={<ValuButton label={RENAME_COPY.save} onPress={save} disabled={!canSave} loading={busy} testID="rename-save" />}>
      <View style={styles.content}>
        <Heading icon={<StepIcon name="profile" />} title={RENAME_COPY.title} body={RENAME_COPY.body} />
        <View style={styles.group}>
          <Text {...TEXT_FIELD_LABEL} style={[type.labelSmall, styles.label]}>
            {RENAME_COPY.label}
          </Text>
          <View style={[styles.field, focused && styles.focused, message && styles.error]}>
            <TextInput
              ref={input}
              value={shown}
              onChangeText={change}
              onFocus={() => setFocused(true)}
              onBlur={() => setFocused(false)}
              maxLength={PROFILE_NAME_MAX}
              placeholder="For example, Main profile"
              placeholderTextColor={colors.textPlaceholder}
              autoCapitalize="sentences"
              returnKeyType="done"
              submitBehavior="blurAndSubmit"
              onSubmitEditing={save}
              selectionColor={colors.accent}
              cursorColor={colors.accent}
              accessibilityLabel={RENAME_COPY.label}
              style={[type.bodyLarge, styles.input]}
              testID="rename-input"
              {...NO_AUTOFILL}
            />
          </View>
          <ErrorText reveal>{message}</ErrorText>
        </View>
      </View>
    </DenseScreen>
  );
}

const styles = StyleSheet.create({
  content: {gap: 24},
  group: {gap: 8},
  label: {color: colors.text},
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
