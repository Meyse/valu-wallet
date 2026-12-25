// R04 Create password, R05 too weak, R06 no match. Gate: logic/password.js (8 characters, zxcvbn score 2) and a match.
import React, {useEffect, useRef, useState} from 'react';
import {View} from 'react-native';
import {Text} from '../../components/Text';
import ValuButton from '../../components/ValuButton';
import {
  DenseScreen,
  ErrorText,
  Heading,
  InlineNote,
  StepBlock,
  TopBar,
  useFocusOnArrival,
} from '../../components/Layout';
import {METER_ROOM, Meter, PasswordField} from '../../components/PasswordFields';
import StepIcon from '../../components/StepIcons';
import {getPasswordGate, warmPasswordScorer} from '../../logic/password';
import {ROUTES, nextRoute} from '../../logic/steps';
import {type} from '../../theme/tokens';
import {themedStyles} from '../../theme/theme';
import {useOnboarding} from '../OnboardingContext';

const FIELDS_GAP = 24;
const CONTENT_GAP = 32; // styles.content gap: between the fields and the note
// Large text with the keyboard open, the note follows Continue (InlineNote): the button then
// follows the fields (iOS QA of mockup v2, SE at the largest text: four lines of this note kept
// Continue under the keyboard).
const FOOTNOTE = 'If you forget it, you need a backup of your profile to get back in.';

export default function CreatePassword({navigation}) {
  const styles = useStyles();
  const ob = useOnboarding();
  const [password, setPassword] = useState(ob.password ?? '');
  const [confirm, setConfirm] = useState(ob.password ?? '');
  // With Password focused, the Confirm password field shows whole above Continue (iOS QA: half hidden;
  // Android QA of mockup v2: behind Continue). On a short phone the label of Password stays in view
  // first; the keyboard's Next key then moves to Confirm password, which scrolls into view.
  const [confirmHeight, setConfirmHeight] = useState(0);
  const [noteHeight, setNoteHeight] = useState(0);
  const first = useRef(null);
  const second = useRef(null);
  const gate = getPasswordGate(password, confirm);

  useFocusOnArrival(() => first.current?.focus());
  // Build the word index while the screen slides in, not on the first key.
  useEffect(() => {
    const t = setTimeout(warmPasswordScorer, 0);
    return () => clearTimeout(t);
  }, []);

  const next = () => {
    if (!gate.canContinue) return;
    ob.setPassword(password);
    navigation.navigate(nextRoute(ob.path, ROUTES.password, ob.flow));
  };

  return (
    <DenseScreen
      topBar={<TopBar onBack={() => navigation.goBack()} />}
      footer={
        <>
          <ValuButton label="Continue" onPress={next} disabled={!gate.canContinue} testID="password-continue" />
          <InlineNote where="footer">
            <Text style={[type.body, styles.footnote, styles.footnoteAfter]}>{FOOTNOTE}</Text>
          </InlineNote>
        </>
      }>
      <StepBlock>
        <View style={styles.content}>
          <Heading
            icon={<StepIcon name="password" />}
            title="Create a password"
            body="It unlocks Valu Wallet on this phone."
          />
          <View style={styles.fields}>
            <View>
              <PasswordField
                label="Password"
                value={password}
                onChangeText={setPassword}
                inputRef={first}
                returnKeyType="next"
                onSubmit={() => second.current?.focus()}
                revealExtra={METER_ROOM + FIELDS_GAP + confirmHeight + (noteHeight ? CONTENT_GAP + noteHeight : 0)}
                testID="password-new"
              />
              <Meter strength={gate.strength} />
              <ErrorText>{gate.error === 'weak' ? 'Make it longer. Try 3 or 4 unrelated words.' : null}</ErrorText>
            </View>
            <View onLayout={e => setConfirmHeight(Math.ceil(e.nativeEvent.layout.height))}>
              <PasswordField
                label="Confirm password"
                value={confirm}
                onChangeText={setConfirm}
                inputRef={second}
                placeholder="Repeat password"
                returnKeyType="done"
                onSubmit={next}
                error={gate.error === 'mismatch'}
                testID="password-confirm"
              />
              <ErrorText reveal>{gate.error === 'mismatch' ? 'Passwords do not match. Enter the same password in both fields.' : null}</ErrorText>
            </View>
          </View>
          <InlineNote where="content">
            <Text style={[type.body, styles.footnote]} onLayout={e => setNoteHeight(Math.ceil(e.nativeEvent.layout.height))}>
              {FOOTNOTE}
            </Text>
          </InlineNote>
        </View>
      </StepBlock>
    </DenseScreen>
  );
}

const useStyles = themedStyles(colors => ({
  content: {gap: 32},
  fields: {gap: FIELDS_GAP},
  footnote: {color: colors.textSecondary, opacity: colors.opacityQuiet},
  footnoteAfter: {marginTop: 16},
}));
