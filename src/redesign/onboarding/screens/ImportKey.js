// R03e Import private key and R03f invalid key. Opened from the import sheet ("Private key"), from
// the phrase screen ("Use a private key"), or with a key the phrase screen caught in a paste
// (params.key, "Use as private key"). Max, 2026-12-17: Paste in the top bar, a hint of what a key
// looks like, Scan QR (the import sheet's camera lane) and "Use words instead". No auto-focus
// (Max, Android device check of 2026-12-17): the screen opens with the keyboard closed, so the
// heading, field, hint and both links show at once; a tap on the field or Paste starts the input.
import React, {useEffect, useState} from 'react';
import {Keyboard, Platform, StyleSheet, View} from 'react-native';
import {TEXT_FIELD_LABEL, Text, TextInput} from '../../components/Text';
import ValuButton, {TextLink} from '../../components/ValuButton';
import {DenseScreen, ErrorText, HeaderButton, Heading, StepBlock, TopBar, useRevealOnFocus} from '../../components/Layout';
import StepIcon from '../../components/StepIcons';
import {checkPrivateKey} from '../../logic/importValidation';
import {ROUTES, nextRoute} from '../../logic/steps';
import {REVEAL_MARGIN} from '../../components/revealTarget';
import {colors, radius, type} from '../../theme/tokens';
import {useOnboarding} from '../OnboardingContext';
import useSecureScreen from '../../components/useSecureScreen';
import {useCameraGate} from '../import/cameraGate';
import {clearPastedSecret, readClipboard} from '../import/pasteSecret';
import {switchLane} from '../import/lanes';

const NO_AUTOFILL = Platform.select({
  ios: {textContentType: 'none', spellCheck: false, autoCorrect: false},
  default: {autoComplete: 'off', importantForAutofill: 'no', autoCorrect: false, keyboardType: 'visible-password'},
});

export default function ImportKey({navigation, route}) {
  useSecureScreen();
  const ob = useOnboarding();
  const camera = useCameraGate(navigation);
  const prefill = route?.params?.key;
  const [key, setKey] = useState(prefill ?? '');
  const [focused, setFocused] = useState(false);
  const [checked, setChecked] = useState(!!prefill);
  const [hintHeight, setHintHeight] = useState(0);
  // With the field focused, the hint under it stays fully in view above Continue: the room under
  // a field (REVEAL_MARGIN, 40) plus what the hint needs beyond it (a hint of 2 lines at large text).
  // extra > 0 lets the label scroll away before the hint does (revealTarget).
  const revealField = useRevealOnFocus(Math.max(1, Math.ceil(hintHeight) + HINT_GAP - REVEAL_MARGIN));

  // A key handed over by the phrase screen fills the field once; it does not stay in the route.
  useEffect(() => {
    if (!prefill) return;
    setKey(prefill);
    setChecked(true);
    navigation.setParams({key: undefined});
  }, [prefill, navigation]);

  const result = checkPrivateKey(key);
  // The error shows when the user leaves the field or pastes a key, not on every keystroke.
  const invalid = checked && result.status === 'invalid';

  const paste = async () => {
    const text = (await readClipboard()).trim();
    setKey(text);
    setChecked(true);
    // A pasted key that is taken leaves the clipboard (DESIGN.md: a secret does not stay there).
    if (checkPrivateKey(text).status === 'valid') clearPastedSecret();
  };

  const next = () => {
    if (result.status !== 'valid') {
      setChecked(true);
      return;
    }
    ob.setRecoverySecret(result.key);
    navigation.navigate(nextRoute('import', ROUTES.importKey));
  };

  const scan = () => {
    Keyboard.dismiss();
    camera.open();
  };

  return (
    <>
      <DenseScreen
        keepHeading
        topBar={
          <TopBar
            onBack={() => navigation.goBack()}
            right={<HeaderButton label="Paste" onPress={paste} testID="key-paste" />}
          />
        }
        footer={
          <ValuButton label="Continue" onPress={next} disabled={result.status !== 'valid'} testID="key-continue" />
        }>
        <StepBlock>
          <View style={styles.content}>
            <Heading
              icon={<StepIcon name="import" />}
              title="Enter your private key"
              body="Type, paste or scan the key of your profile."
            />
            <View>
              <Text {...TEXT_FIELD_LABEL} style={[type.bodyStrong, styles.label]}>Private key</Text>
              <View style={[styles.field, focused && styles.focused, invalid && styles.error]}>
                <TextInput
                  value={key}
                  onChangeText={text => {
                    // A whole key pasted into the field (not one typed character), also over a
                    // selected text of the same length.
                    const pasted = text.length - key.length !== 1 && checkPrivateKey(text).status === 'valid';
                    setKey(text);
                    if (pasted) {
                      setChecked(true);
                      clearPastedSecret();
                    } else if (checked && checkPrivateKey(text).status === 'valid') setChecked(false);
                  }}
                  onFocus={() => {
                    setFocused(true);
                    revealField();
                  }}
                  onBlur={() => {
                    setFocused(false);
                    if (key.length > 0) setChecked(true);
                  }}
                  multiline
                  // A key has no line breaks: Done closes the keyboard and checks the key.
                  submitBehavior="blurAndSubmit"
                  returnKeyType="done"
                  onSubmitEditing={() => key.length > 0 && setChecked(true)}
                  autoCapitalize="none"
                  selectionColor={colors.accent}
                  cursorColor={colors.accent}
                  accessibilityLabel="Private key"
                  accessibilityHint={HINT}
                  style={[type.label, styles.input]}
                  testID="key-input"
                  {...NO_AUTOFILL}
                />
              </View>
              <Text
                style={[type.body, styles.hint]}
                onLayout={e => setHintHeight(e.nativeEvent.layout.height)}
                importantForAccessibility="no"
                accessibilityElementsHidden>
                {HINT}
              </Text>
              <ErrorText reveal style={{marginTop: 8}}>
                {invalid ? 'This key is not valid. Check it and try again.' : null}
              </ErrorText>
              {/* Right under the hint, in the scrolling content: in view with the field, never
                  behind the keyboard or Continue. */}
              <View style={styles.links}>
                <TextLink label="Scan QR" onPress={scan} testID="key-scan" />
                <TextLink label="Use words instead" onPress={() => switchLane(navigation, ROUTES.importPhrase)} testID="key-use-words" />
              </View>
            </View>
          </View>
        </StepBlock>
      </DenseScreen>
      {camera.element}
    </>
  );
}

const HINT = 'One long code of letters and numbers.';
const HINT_GAP = 8; // styles.hint marginTop

const styles = StyleSheet.create({
  content: {gap: 24},
  field: {
    minHeight: 112,
    paddingHorizontal: 20,
    paddingVertical: 16,
    borderRadius: radius.lg,
    backgroundColor: colors.fillSubtle,
    borderWidth: 1,
    // A field needs an edge of 3:1 (accessibility rule 2).
    borderColor: colors.borderField,
  },
  label: {color: colors.textSecondary, marginBottom: 8},
  hint: {color: colors.textSecondary, marginTop: 8},
  focused: {borderColor: colors.accent},
  error: {borderColor: colors.error},
  input: {flex: 1, color: colors.text, lineHeight: 22, padding: 0, textAlignVertical: 'top'},
  // flexWrap: at large system text the two links take a line each (accessibility rule 6).
  links: {flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', columnGap: 32, minHeight: 44, marginTop: 8},
});
