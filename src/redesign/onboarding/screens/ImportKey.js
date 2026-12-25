// R03e Import private key and R03f invalid key. Opened from the import sheet ("Private key"), from
// the phrase screen ("Use a private key"), or with a key the phrase screen caught in a paste
// (params.key, "Use as private key"). Max, 2026-12-17: Paste in the top bar, a hint of what a key
// looks like, Scan QR (the import sheet's camera lane) and "Use words instead". No auto-focus
// (Max, Android device check of 2026-12-17): the screen opens with the keyboard closed, so the
// heading, field, hint and both links show at once; a tap on the field or Paste starts the input.
// Short phone (shortScreen.js; Android re-check of 2026-12-18, 360 x 640): no step icon, smaller gaps
// and a shorter field, so Scan QR and "Use words instead" show without a scroll. Continue stays on
// the keyboard at every text size (pinFooter), as on the phrase screen; with the keyboard closed it
// is pinned only while the heading and the field show above it (restEnd).
import React, {useCallback, useEffect, useRef, useState} from 'react';
import {Keyboard, Platform, View, useWindowDimensions} from 'react-native';
import {TEXT_FIELD_LABEL, Text, TextInput} from '../../components/Text';
import ValuButton, {TextLink} from '../../components/ValuButton';
import {DenseScreen, ErrorText, HeaderButton, Heading, StepBlock, TopBar, useRevealOnFocus} from '../../components/Layout';
import StepIcon from '../../components/StepIcons';
import {checkPrivateKey} from '../../logic/importValidation';
import {ROUTES} from '../../logic/steps';
import {REVEAL_MARGIN} from '../../components/revealTarget';
import {isShortScreen} from '../../components/shortScreen';
import {radius, type} from '../../theme/tokens';
import {themedStyles, useColors} from '../../theme/theme';
import {useOnboarding} from '../OnboardingContext';
import {useAfterImport} from '../import/afterImport';
import useSecureScreen from '../../components/useSecureScreen';
import {useCameraGate} from '../import/cameraGate';
import {clearPastedSecret, readClipboard} from '../import/pasteSecret';
import {switchLane} from '../import/lanes';

const NO_AUTOFILL = Platform.select({
  ios: {textContentType: 'none', spellCheck: false, autoCorrect: false},
  default: {autoComplete: 'off', importantForAutofill: 'no', autoCorrect: false, keyboardType: 'visible-password'},
});

// Inside the DenseScreen, where its reveal is (as FieldReveal of CreateValuId): called in ImportKey
// itself, above the DenseScreen, useRevealOnFocus found no screen and did nothing, so the reveal knew
// nothing of the hint and kept only REVEAL_MARGIN under the field (iOS check of 2026-12-18, 402 x 874
// at the largest text, field tapped: the hint's first line cut by Continue, its second line hidden).
// iOS only: Android reveals the field when the keyboard changes the layout, with no extra, as its
// device checks of 2026-12-18 passed (360 x 640 at text size 1 and at the largest text, where the
// field wins); the extra there would move that checked layout.
function KeyReveal({target, extra}) {
  const reveal = useRevealOnFocus(extra);
  useEffect(() => {
    target.current = reveal;
  }, [reveal, target]);
  return null;
}

export default function ImportKey({navigation, route}) {
  const colors = useColors();
  const styles = useStyles();
  useSecureScreen();
  const ob = useOnboarding();
  const camera = useCameraGate(navigation);
  const prefill = route?.params?.key;
  const [key, setKey] = useState(prefill ?? '');
  const [focused, setFocused] = useState(false);
  const [checked, setChecked] = useState(!!prefill);
  const [hintHeight, setHintHeight] = useState(0);
  const short = isShortScreen(useWindowDimensions().height);
  // The heading and the key field show on arrival: else Continue ends the content until the keyboard
  // opens (DenseScreen restEnd; Max, 2026-12-18).
  const input = useRef(null);
  const field = useCallback(() => input.current, []);
  // With the field focused, the hint under it stays fully in view above Continue. The reveal measures
  // the input (the field inside its 1 dp border); under it: the border, the gap, the hint and
  // HINT_ROOM. Beyond the room every field has (REVEAL_MARGIN) that is the extra; extra > 0 lets the
  // label scroll away before the hint does (revealTarget). KeyReveal gives the function (iOS).
  const revealField = useRef(null);
  const hintExtra = Math.max(1, 1 + HINT_GAP + Math.ceil(hintHeight) + HINT_ROOM - REVEAL_MARGIN);

  // A key handed over by the phrase screen fills the field once; it does not stay in the route.
  useEffect(() => {
    if (!prefill) return;
    setKey(prefill);
    setChecked(true);
    navigation.setParams({key: undefined});
  }, [prefill, navigation]);

  const result = checkPrivateKey(key);
  // An edit of the key during the probe wait after Continue cancels that wait (useAfterImport).
  const afterImport = useAfterImport(ob, navigation, result.status === 'valid' ? result.key : null);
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
    afterImport(ROUTES.importKey, step => navigation.navigate(step));
  };

  const scan = () => {
    Keyboard.dismiss();
    camera.open();
  };

  return (
    <>
      <DenseScreen
        keepHeading
        pinFooter
        restEnd={field}
        topBar={
          <TopBar
            onBack={() => navigation.goBack()}
            right={<HeaderButton label="Paste" onPress={paste} testID="key-paste" />}
          />
        }
        footer={
          <ValuButton label="Continue" onPress={next} disabled={result.status !== 'valid'} testID="key-continue" />
        }>
        {Platform.OS === 'ios' ? <KeyReveal target={revealField} extra={hintExtra} /> : null}
        <StepBlock>
          <View style={[styles.content, short && styles.contentShort]}>
            <Heading
              icon={short ? undefined : <StepIcon name="import" />}
              title="Enter your private key"
              body="Type, paste or scan the key of your profile."
            />
            <View>
              <Text {...TEXT_FIELD_LABEL} style={[type.bodyStrong, styles.label]}>Private key</Text>
              <View style={[styles.field, short && styles.fieldShort, focused && styles.focused, invalid && styles.error]}>
                <TextInput
                  ref={input}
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
                    revealField.current?.();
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
                  style={[type.label, styles.input, short && styles.inputShort]}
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
const HINT_ROOM = 12; // room under the revealed hint
// The field's least height: 112, on a short phone 80 (2 lines of a key at text size 1, 1 at the
// largest size; it grows with more). The input fills it inside the 1 dp border, its padding included, so the reveal
// measures the whole field and a tap anywhere in it focuses the input.
const FIELD_MIN = 112;
const FIELD_MIN_SHORT = 80;

const useStyles = themedStyles(colors => ({
  content: {gap: 24},
  contentShort: {gap: 16},
  field: {
    minHeight: FIELD_MIN,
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
  fieldShort: {minHeight: FIELD_MIN_SHORT},
  input: {
    minHeight: FIELD_MIN - 2,
    paddingHorizontal: 20,
    paddingVertical: 16,
    color: colors.text,
    lineHeight: 22,
    textAlignVertical: 'top',
  },
  inputShort: {minHeight: FIELD_MIN_SHORT - 2},
  // flexWrap: at large system text the two links take a line each (accessibility rule 6).
  links: {flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', columnGap: 32, minHeight: 44, marginTop: 8},
}));
