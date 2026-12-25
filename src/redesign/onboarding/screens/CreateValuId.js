// Choose your Valu ID ("I'm new to Valu"; Max 2026-12-17, replaces "Create a Valu@ address"). After
// Face ID, before Creating. The user types a name; the screen says that the name is public and cannot
// be changed. It shows only the name: never the four random digits and never ".valuid@" (no tag, no
// added part in the field, no preview line, no screen reader hint with the address). The app still
// makes the full label "<name>_<4 digits>" (credentials/freeValuId.js freeIdLabel, randomIdDigits)
// and checks it (credentials/freeIdCheck.js: debounced, the existing public name check); the full
// ID shows first on Home (credentials/valuIdRow.js). The status line has a fixed place, so nothing
// moves while it checks, and it is empty until there is an error: a free name shows no message and no
// mark (Max, 2026-12-17), and Continue turns on. Continue keeps the choice in the
// onboarding run: the claim itself starts at Creating, once the keys exist (state/valuIdClaim.js).
// Skip: no ID; Home then offers "Create your Valu ID".
// retry (route param): opened from Home (Choose another Valu ID after a refused or failed claim, or
// Create your Valu ID after Skip; fresh: true). The wallet exists: Continue starts the claim at once
// and goes back. No Skip.
// then: 'identityCheck' (Max, 2026-12-18: "First, create your Valu ID" of the Home identity check
// row): after Continue the claim starts and this page is replaced by "Making your Valu ID"
// (MakingValuId.js, MAKING_VALU_ID_ROUTE; idea A, 2026-12-18), so Back cannot return here: the name
// cannot be changed. That page leads to Home and the tall sheet "Get your HumanPass"
// (IDENTITY_INTRO_SHEET: VerifyIdentity.js, mode sheet); every way out of it is Home.
// DESIGN.md: the white primary button (height 50), the text button, the DESIGN.md field and card.
import React, {useEffect, useMemo, useRef, useState} from 'react';
import {AccessibilityInfo, ActivityIndicator, Keyboard, Platform, Pressable, StyleSheet, View} from 'react-native';
import {useSelector, useStore} from 'react-redux';
import Svg, {Circle, Path} from 'react-native-svg';
import {Text, TextInput} from '../../components/Text';
import ValuButton, {TextLink} from '../../components/ValuButton';
import {DenseScreen, Heading, TopBar, useFocusOnArrival, useRevealOnFocus} from '../../components/Layout';
import Sheet from '../../components/Sheet';
import {MAKING_VALU_ID_ROUTE} from '../../credentials/valuIdRow';
import Icon from '../../components/Icon';
import {
  FREE_ID,
  FREE_ID_NAME_MAX,
  checkFreeIdPublic,
  freeIdFqn,
  freeIdLabel,
  freeIdNameLongEnough,
  freeIdNamePart,
  freeIdNameTyped,
  randomIdDigits,
} from '../../credentials/freeValuId';
import {ID_CHECK_TEXT, IDLE, createIdChecker} from '../../credentials/freeIdCheck';
import {DEV_MAINNET_BLOCK, blocksNetworkInDev, valuNetworkOf} from '../../credentials/devNetworkGuard';
import {startValuIdClaim} from '../../state/valuIdClaim';
import {idFoundBeforeClaim} from '../../state/valuIdSearch';
import {ROUTES, nextRoute} from '../../logic/steps';
import {useOnboarding} from '../OnboardingContext';
import {FieldCard, useFieldStyles} from '../fieldCard';
import {type} from '../../theme/tokens';
import {useColors} from '../../theme/theme';

// No autocorrect and no spell check (QA 2: the keyboard changed "qa onb zed" to "saving zed").
// Android: autoCorrect false only asks for no suggestions, which Gboard does not always honour; the
// visible-password variation turns its corrections off (the text still shows, nothing is masked).
export const NO_AUTOFILL = Platform.select({
  ios: {textContentType: 'none', autoCorrect: false, spellCheck: false},
  default: {autoComplete: 'off', importantForAutofill: 'no', autoCorrect: false, spellCheck: false, keyboardType: 'visible-password'},
});

// The copy of the step (Max, 2026-12-17): the name is public and permanent. No address, no digits.
export const VALU_ID_COPY = {
  title: 'Choose your Valu ID',
  retryTitle: 'Choose another Valu ID',
  body: 'People, apps and networks you interact with can see this name. You cannot change it later.',
  label: 'Name',
  placeholder: 'yourname',
};

const IS_ANDROID = Platform.OS === 'android';
// The status line's colours on the card (DESIGN.md tokens). A free name shows no message and no mark.
const TONE = {muted: 'textSecondary', error: 'error'}; // token names

// The mark at the end of the field: a spinner while it checks, "!" on an error. Nothing when free.
function StatusMark({status}) {
  const colors = useColors();
  if (status === 'checking') return <ActivityIndicator size="small" color={colors.text} testID="valu-id-mark-checking" />;
  if (status === 'error') {
    return (
      <Svg width={20} height={20} viewBox="0 0 20 20" fill="none" accessible={false} testID="valu-id-mark-error">
        <Circle cx={10} cy={10} r={9} fill={colors.error} />
        <Path d="M10 5.5v5.2M10 13.8v.2" stroke={colors.badgeInk} strokeWidth={1.8} strokeLinecap="round" />
      </Svg>
    );
  }
  return null;
}

// Outside onboarding (the Home stack, retry mode): nothing kept, no biometry step.
const NO_ONBOARDING = Object.freeze({valuIdChoice: null, valuIdDraft: null, testProfile: false, biometry: null, setValuIdChoice: () => {}});

// Inside the DenseScreen: reveals the focused field with the status line under it.
function FieldReveal({target}) {
  const reveal = useRevealOnFocus(28);
  useEffect(() => {
    target.current = reveal;
  }, [reveal, target]);
  return null;
}

export default function CreateValuId({navigation, route}) {
  const fieldStyles = useFieldStyles();
  const colors = useColors();
  const ob = useOnboarding() ?? NO_ONBOARDING;
  const store = useStore();
  const retry = route?.params?.retry === true;
  const fresh = route?.params?.fresh === true;
  const thenCheck = retry && route?.params?.then === 'identityCheck';
  const openAccount = useSelector(state => state.authentication.activeAccount);
  // The network of the profile: the one that will be made (the hidden testnet switch on the start
  // screen), or after the wallet exists, its own.
  const network = retry ? valuNetworkOf(openAccount) : ob.testProfile ? 'VRSCTEST' : 'VRSC';
  // A choice of this run (Back to Face ID and on again): it shows again.
  const kept = retry ? null : ob.valuIdChoice;
  // The screen as the user left it in this run (Back, then on again): the typed name, and the
  // digits in any case (Android QA of mockup v2: both were lost).
  const draft = retry ? null : ob.valuIdDraft?.current ?? null;
  // The field starts empty (the profile name is "Profile 1" now, not a name to start from).
  const start = useMemo(
    () => (draft ? draft.part : kept ? freeIdNamePart(kept.label) : ''),
    [], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const [part, setPart] = useState(start);
  const [digits, setDigits] = useState(draft?.digits ?? (kept ? kept.label.slice(-FREE_ID.digits) : null));
  const [check, setCheck] = useState(IDLE);
  const [focused, setFocused] = useState(false);
  // The short-name message shows once the field is left or Continue is pressed (not while typing).
  const [showShort, setShowShort] = useState(false);
  const [devBlock, setDevBlock] = useState(false);
  const field = useRef(null);
  const typed = useRef(false);
  const revealRef = useRef(null);

  // Kept for Back and forward again in this run (draft above).
  useEffect(() => {
    if (!retry && ob.valuIdDraft) ob.valuIdDraft.current = {part, digits};
  }, [part, digits]); // eslint-disable-line react-hooks/exhaustive-deps

  // Android: the keyboard closed (Back, or its own key) leaves the field: the field blurs as on iOS,
  // so the short-name message shows and the next tap opens the keyboard again.
  useEffect(() => {
    if (!IS_ANDROID) return undefined;
    const sub = Keyboard.addListener('keyboardDidHide', () => {
      if (field.current?.isFocused?.()) field.current.blur();
    });
    return () => sub.remove();
  }, []);

  // Opens the keyboard on the field. Android: a field that is still focused after the keyboard was
  // closed is blurred first (the JS focus() does nothing on a focused field).
  const focusField = () => {
    const input = field.current;
    if (!input) return;
    if (IS_ANDROID && input.isFocused?.()) input.blur();
    input.focus();
  };

  const checker = useRef(null);
  if (!checker.current) {
    checker.current = createIdChecker({
      check: label => {
        if (blocksNetworkInDev(network)) {
          const e = new Error(DEV_MAINNET_BLOCK.body);
          e.refusal = 'devMainnet';
          return Promise.reject(e);
        }
        return checkFreeIdPublic(label, network);
      },
      onChange: setCheck,
    });
  }
  useEffect(() => () => checker.current.stop(), []);

  useEffect(() => {
    let alive = true;
    if (!digits) {
      randomIdDigits()
        .then(d => alive && setDigits(d))
        .catch(() => {});
    }
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useFocusOnArrival(() => field.current?.focus());

  // The full label (with the digits) is checked and claimed; it never shows on this screen.
  const label = freeIdLabel(part, digits);
  const longEnough = freeIdNameLongEnough(part);

  // Each new label is checked by itself: a kept one at once, a typed one after a pause.
  useEffect(() => {
    checker.current.request(label && longEnough ? label : null, {now: !typed.current});
  }, [label, longEnough]);

  useEffect(() => {
    if (check.status === 'error' && check.error === 'devMainnet') setDevBlock(true);
  }, [check]);

  const current = check.label === label ? check : IDLE;
  // A name of 1 or 2: Continue stays on and shows the message (Android QA of mockup v2).
  const tooShort = !!part.replace(/[_-]/g, '') && !longEnough;
  const short = tooShort && (showShort || !focused);
  const status = short
    ? {text: ID_CHECK_TEXT.short, tone: 'error', mark: 'error'}
    : current.status === 'checking'
      ? {text: ID_CHECK_TEXT.checking, tone: 'muted', mark: 'checking'}
      : current.status === 'error'
        ? {text: ID_CHECK_TEXT[current.error] ?? ID_CHECK_TEXT.failed, tone: 'error', mark: 'error'}
        : {text: '', tone: 'muted', mark: null};
  const available = current.status === 'available';
  // A check that did not answer (offline, a server error): Continue asks again.
  const canRetry = current.status === 'error' && (current.error === 'offline' || current.error === 'failed');

  // VoiceOver: the result of a check is announced once (the focus stays in the field; Android reads
  // the live region).
  const resultText = status.tone === 'muted' ? '' : status.text;
  useEffect(() => {
    if (Platform.OS === 'ios' && resultText) AccessibilityInfo.announceForAccessibility?.(resultText);
  }, [resultText]);

  const edit = text => {
    typed.current = true;
    setShowShort(false);
    setPart(freeIdNameTyped(text));
  };

  const goOn = () => {
    if (canRetry) {
      checker.current.request(label, {now: true});
      return;
    }
    if (!longEnough) {
      setShowShort(true);
      return;
    }
    if (!available || !label) return;
    if (retry) {
      // A restored profile whose chain search found its ID (or several) while this step was open: no
      // second ID and no "Making your Valu ID" page; Home shows the found one or the pick list
      // (state/valuIdSearch.js). No wait.
      if (idFoundBeforeClaim({getState: store.getState})) {
        navigation.goBack();
        return;
      }
      startValuIdClaim(label, {getState: store.getState});
      if (thenCheck) {
        // The keyboard goes first, so it never stays over the next page. replace: the name is
        // chosen and the claim has started, so Back from the page goes to Home, not to this screen.
        Keyboard.dismiss();
        navigation.replace(MAKING_VALU_ID_ROUTE, {fqn: freeIdFqn(label)});
      } else navigation.goBack();
      return;
    }
    ob.setValuIdChoice({label, name: freeIdNamePart(label)});
    navigation.navigate(nextRoute('create', ROUTES.valuId, {biometry: ob.biometry?.biometry === true}));
  };

  const skip = () => {
    ob.setValuIdChoice(null);
    navigation.navigate(nextRoute('create', ROUTES.valuId, {biometry: ob.biometry?.biometry === true}));
  };

  const fieldError = status.tone === 'error';

  return (
    <DenseScreen
      topBar={<TopBar onBack={() => navigation.goBack()} />}
      footer={
        <View style={styles.footer}>
          <ValuButton label="Continue" onPress={goOn} disabled={!(available || canRetry || tooShort)} testID="valu-id-continue" />
          {retry ? null : <TextLink label="Skip" onPress={skip} testID="valu-id-skip" />}
        </View>
      }>
      <FieldReveal target={revealRef} />
      <View style={styles.content}>
        <Heading centered title={retry && !fresh ? VALU_ID_COPY.retryTitle : VALU_ID_COPY.title} body={VALU_ID_COPY.body} />
        <FieldCard label={VALU_ID_COPY.label}>
          {/* The whole pill focuses the field. Not a stop of its own: the field inside is. */}
          <Pressable
            onPress={focusField}
            accessible={false}
            importantForAccessibility="no"
            testID="valu-id-field"
            style={[fieldStyles.field, focused && fieldStyles.focused, fieldError && fieldStyles.error]}>
            <TextInput
              ref={field}
              value={part}
              onChangeText={edit}
              onFocus={() => {
                setFocused(true);
                revealRef.current?.();
              }}
              onBlur={() => setFocused(false)}
              onSubmitEditing={goOn}
              maxLength={FREE_ID_NAME_MAX}
              placeholder={VALU_ID_COPY.placeholder}
              placeholderTextColor={colors.textPlaceholder}
              autoCapitalize="none"
              returnKeyType="done"
              submitBehavior="blurAndSubmit"
              selectionColor={colors.accent}
              cursorColor={colors.accent}
              accessibilityLabel="Valu ID name"
              style={[type.bodyLarge, fieldStyles.input, styles.input]}
              testID="valu-id-input"
              {...NO_AUTOFILL}
            />
            <View style={styles.mark}>
              <StatusMark status={status.mark} />
            </View>
          </Pressable>
          {/* One line of fixed room: nothing moves while it checks. */}
          <View style={styles.statusRoom}>
            <Text
              style={[type.bodySmall, {color: colors[TONE[status.tone]]}]}
              accessibilityLiveRegion="polite"
              accessibilityRole={status.tone === 'error' ? 'alert' : undefined}
              testID="valu-id-status">
              {status.text}
            </Text>
          </View>
        </FieldCard>
      </View>
      <Sheet
        visible={devBlock}
        onClose={() => setDevBlock(false)}
        icon={<Icon name="shieldAlert" />}
        title={DEV_MAINNET_BLOCK.title}
        body={DEV_MAINNET_BLOCK.body}
        testID="valu-id-dev-block"
        buttons={[{label: 'Close', onPress: () => setDevBlock(false), testID: 'valu-id-dev-block-close'}]}
      />
    </DenseScreen>
  );
}

const styles = StyleSheet.create({
  content: {gap: 32},
  input: {flex: 1, minWidth: 0},
  mark: {width: 24, height: 24, alignItems: 'center', justifyContent: 'center'},
  statusRoom: {minHeight: 18, paddingLeft: 20, justifyContent: 'center'},
  footer: {gap: 6},
});
