// Create your Valu ID ("I'm new to Valu", Max's review 2026-12-15; Figma "Create a Valu@ address",
// 2224:10175, 10242, 10308, and the V4 panel 2185:27705 to 27989). The first step after the start
// screen: the Valu ID is not the profile name. The user types a name; the full ID with its four
// digits shows live under the field (credentials/freeValuId.js: "Bob Stones" ->
// bob_stones_4821.valuid@). "Check availability" asks the public name check (no account needed:
// the wallet does not exist yet). A free name shows the "Valu@ address available" state with the ID
// in a tag (X: change the name). "Claim this address" keeps the choice in the onboarding run: the
// claim itself runs at Creating, once the keys exist (state/valuIdClaim.js). A refused name shows
// next to the field and gets new digits.
// Skip: no ID (the name check needs the internet; the wallet must not depend on it).
// retry (route param): opened from Customize your profile after the claim was refused, or from the
// Home Valu ID row after the ID was not made (outside onboarding: no onboarding context). The wallet
// exists: "Claim this address" starts the claim at once and goes back. No step list, no Skip.
// DESIGN.md wins over Figma: one white filled button (Figma's "Claim this address" is blue), the
// text button under it, the platform's back button and text field.
import React, {useEffect, useRef, useState} from 'react';
import {Keyboard, Platform, Pressable, StyleSheet, View, useWindowDimensions} from 'react-native';
import {useSelector, useStore} from 'react-redux';
import Svg, {Path} from 'react-native-svg';
import {TEXT_FIELD_LABEL, Text, TextInput} from '../../components/Text';
import ValuButton, {TextLink} from '../../components/ValuButton';
import {DenseScreen, ErrorText, Heading, StepList, TopBar, useFocusOnArrival, useRevealOnFocus} from '../../components/Layout';
import Sheet from '../../components/Sheet';
import Icon from '../../components/Icon';
import StepIcon from '../../components/StepIcons';
import {RIPPLE_ICON, pressedStyle} from '../../components/press';
import {
  FREE_ID,
  ID_REFUSALS,
  checkFreeIdPublic,
  freeIdFqn,
  freeIdLabel,
  freeIdNameLongEnough,
  freeIdNamePart,
  randomIdDigits,
} from '../../credentials/freeValuId';
import {DEV_MAINNET_BLOCK, blocksNetworkInDev, valuNetworkOf} from '../../credentials/devNetworkGuard';
import {breakableId} from '../../credentials/breakableId';
import {startValuIdClaim} from '../../state/valuIdClaim';
import {biometryName} from '../../logic/biometry';
import {isShortScreen} from '../../components/shortScreen';
import {ROUTES, nextRoute, stepListFor} from '../../logic/steps';
import {useOnboarding} from '../OnboardingContext';
import {colors, radius, type} from '../../theme/tokens';

// No autocorrect and no spell check (QA 2: the keyboard changed "qa onb zed" to "saving zed").
// Android: autoCorrect false only asks for no suggestions, which Gboard does not always honour; the
// visible-password variation turns its corrections off (the text still shows, nothing is masked).
export const NO_AUTOFILL = Platform.select({
  ios: {textContentType: 'none', autoCorrect: false, spellCheck: false},
  default: {autoComplete: 'off', importantForAutofill: 'no', autoCorrect: false, spellCheck: false, keyboardType: 'visible-password'},
});

// The hint under the field (Figma: "Minimum 3 characters" / "Use Letters, numbers, and emojis
// only (no spaces or special charcters)"). The server takes letters, numbers, _ and - only (no
// emoji); a space becomes _ and other characters are left out, so the hint says that.
export const VALU_ID_HINT = `At least ${FREE_ID.nameMin} letters or numbers. Spaces become _. Other characters are left out.`;
export const VALU_ID_SHORT = `Use at least ${FREE_ID.nameMin} letters or numbers.`;

// Figma icons user-check (16) and close X, in the tag's dark colour.
function UserCheck() {
  return (
    <Svg width={24} height={24} viewBox="0 0 24 24" fill="none" accessible={false}>
      <Path
        d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM16 11l2 2 4-4"
        stroke={colors.textOnPrimary}
        strokeWidth={1.5}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

function CloseX() {
  return (
    <Svg width={20} height={20} viewBox="0 0 24 24" fill="none" accessible={false}>
      <Path d="M18 6 6 18M6 6l12 12" stroke={colors.textOnPrimary} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

// The live ID: the name part as typed (cleaned), then the part the app adds, in the ID colour.
export function LiveId({label, style, testID}) {
  const namePart = freeIdNamePart(label);
  const added = `${label.slice(namePart.length)}.${FREE_ID.namespace}`;
  return (
    <Text style={[type.bodyLarge, styles.liveId, style]} testID={testID} accessibilityLabel={`Your Valu ID: ${freeIdFqn(label)}`}>
      {breakableId(namePart)}
      <Text style={[type.bodyLarge, styles.idSuffix]}>{breakableId(added)}</Text>
    </Text>
  );
}

// Outside onboarding (the Home stack, retry mode): nothing kept, no biometry step.
const NO_ONBOARDING = Object.freeze({valuIdChoice: null, testProfile: false, biometry: null, setValuIdChoice: () => {}});

// Inside the DenseScreen: gives its reveal of the focused field (with `extra` room under it) to
// `target`, and shows the field again when that room grows while it has the focus (the live ID
// comes with the first letters).
function FieldReveal({extra, focused, target}) {
  const reveal = useRevealOnFocus(extra);
  useEffect(() => {
    target.current = reveal;
  }, [reveal, target]);
  useEffect(() => {
    if (focused) reveal();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [extra]);
  return null;
}

export default function CreateValuId({navigation, route}) {
  const ob = useOnboarding() ?? NO_ONBOARDING;
  const store = useStore();
  const retry = route?.params?.retry === true;
  const openAccount = useSelector(state => state.authentication.activeAccount);
  // The network of the profile: the one that will be made (the hidden testnet switch on the start
  // screen), or after the wallet exists, its own.
  const network = retry ? valuNetworkOf(openAccount) : ob.testProfile ? 'VRSCTEST' : 'VRSC';
  const kept = retry ? null : ob.valuIdChoice;
  const [name, setName] = useState(kept?.name ?? '');
  const [digits, setDigits] = useState(kept ? kept.label.slice(-FREE_ID.digits) : null);
  // 'edit' | 'checking' | 'available'
  const [phase, setPhase] = useState(kept ? 'available' : 'edit');
  // The exact label the last check found free: the available state shows and claims this one.
  const [checked, setChecked] = useState(kept?.label ?? null);
  const [error, setError] = useState(null);
  const [focused, setFocused] = useState(false);
  const [devBlock, setDevBlock] = useState(false);
  const field = useRef(null);
  const alive = useRef(true);
  // Each check answers only the name it was asked for.
  const asked = useRef(0);
  const steps = stepListFor('create', ROUTES.valuId, {
    biometry: ob.biometry?.biometry === true,
    bioName: biometryName(ob.biometry),
  });

  // New digits: none until they come (no check of the old label meanwhile).
  const reroll = () => {
    setDigits(null);
    return randomIdDigits()
      .then(d => alive.current && setDigits(d))
      .catch(() => {});
  };
  useEffect(() => {
    alive.current = true;
    if (!digits) reroll();
    return () => {
      alive.current = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useFocusOnArrival(() => phase === 'edit' && field.current?.focus());

  // With the keyboard open, the field shows with what belongs under it (the live ID, an error, the
  // hint) above Check availability (QA 2: the hint was cut behind the button). below: their height.
  // The reveal comes from the DenseScreen (its context), so FieldReveal, rendered inside it, gives it.
  const [below, setBelow] = useState(0);
  const revealRef = useRef(null);
  const revealField = () => revealRef.current?.();
  // The available state: the keyboard closes and the screen starts at its title again (QA 2: the
  // scroll position of the open keyboard stayed and cut the two-line title at the top).
  const scroll = useRef(null);
  const available = phase === 'available';
  const short = isShortScreen(useWindowDimensions().height);
  useEffect(() => {
    if (!available) return undefined;
    const top = () => scroll.current?.scrollTo({y: 0, animated: false});
    Keyboard.dismiss();
    const frame = requestAnimationFrame(top);
    const sub = Keyboard.addListener('keyboardDidHide', top);
    return () => {
      cancelAnimationFrame(frame);
      sub.remove();
    };
  }, [available]);

  const label = freeIdLabel(name, digits);
  const longEnough = freeIdNameLongEnough(name);

  const edit = text => {
    setName(text);
    setError(null);
    asked.current += 1;
    if (phase !== 'edit') setPhase('edit');
  };

  const check = async () => {
    if (phase !== 'edit') return;
    if (!longEnough || !label) {
      setError(VALU_ID_SHORT);
      return;
    }
    if (blocksNetworkInDev(network)) {
      setDevBlock(true);
      return;
    }
    const ask = (asked.current += 1);
    const asking = label;
    setError(null);
    setPhase('checking');
    try {
      await checkFreeIdPublic(asking, network);
      if (!alive.current || ask !== asked.current) return;
      setChecked(asking);
      setPhase('available');
    } catch (e) {
      if (!alive.current || ask !== asked.current) return;
      setPhase('edit');
      // A refused name: new digits too (the same name can be free with other digits).
      if (e?.refusal === 'unavailable') reroll();
      setError(ID_REFUSALS[e?.refusal] ?? ID_REFUSALS.failed);
    }
  };

  const change = () => {
    asked.current += 1;
    setPhase('edit');
    requestAnimationFrame(() => field.current?.focus());
  };

  const claim = () => {
    if (phase !== 'available' || !checked) return;
    if (retry) {
      startValuIdClaim(checked, {getState: store.getState});
      navigation.goBack();
      return;
    }
    ob.setValuIdChoice({label: checked, name: name.trim()});
    navigation.navigate(nextRoute('create', ROUTES.valuId, {biometry: ob.biometry?.biometry === true}));
  };

  const skip = () => {
    ob.setValuIdChoice(null);
    navigation.navigate(nextRoute('create', ROUTES.valuId, {biometry: ob.biometry?.biometry === true}));
  };

  const content = (
    <View style={styles.content}>
      <FieldReveal extra={below} focused={focused} target={revealRef} />
      <Heading
        icon={retry ? null : <StepIcon name="profile" />}
        title={available ? 'Valu@ address available' : retry ? 'Choose another Valu ID' : 'Create your Valu ID'}
        body="This will be your unique address across Valu and Verus platforms."
      />
      <View style={styles.group}>
        <Text {...TEXT_FIELD_LABEL} style={[type.label, styles.label]}>
          Your Valu ID will be
        </Text>
        {available && checked ? (
          <View style={styles.tag} testID="valu-id-available">
            <UserCheck />
            <Text style={[type.bodyLarge, styles.tagText]} accessibilityLabel={`Available: ${freeIdFqn(checked)}`}>
              {breakableId(freeIdFqn(checked))}
            </Text>
            <Pressable
              onPress={change}
              accessibilityRole="button"
              accessibilityLabel="Change name"
              hitSlop={12}
              android_ripple={RIPPLE_ICON}
              testID="valu-id-change"
              style={({pressed}) => [styles.tagClose, pressedStyle(pressed, styles.pressed)]}>
              <CloseX />
            </Pressable>
          </View>
        ) : (
          <>
            <View style={[styles.field, focused && styles.focused, error && styles.fieldError]}>
              <TextInput
                ref={field}
                value={name}
                editable={phase === 'edit'}
                onChangeText={edit}
                onFocus={() => {
                  setFocused(true);
                  revealField();
                }}
                onBlur={() => setFocused(false)}
                onSubmitEditing={check}
                maxLength={60}
                placeholder="For example, Alex Stone"
                placeholderTextColor={colors.textPlaceholder}
                autoCapitalize="none"
                returnKeyType="done"
                submitBehavior="blurAndSubmit"
                selectionColor={colors.accent}
                cursorColor={colors.accent}
                accessibilityLabel="Your Valu ID will be"
                accessibilityHint={VALU_ID_HINT}
                style={[type.bodyLarge, styles.input]}
                testID="valu-id-input"
                {...NO_AUTOFILL}
              />
            </View>
            <View style={styles.below} onLayout={e => setBelow(Math.ceil(e.nativeEvent.layout.height))}>
              {label ? <LiveId label={label} testID="valu-id-live" /> : null}
              <ErrorText reveal>{error}</ErrorText>
              <Text style={[type.caption, styles.hint]} testID="valu-id-hint">
                {VALU_ID_HINT}
              </Text>
            </View>
          </>
        )}
      </View>
    </View>
  );

  return (
    <DenseScreen
      scrollRef={scroll}
      topBar={<TopBar onBack={() => navigation.goBack()} />}
      footer={
        <View style={styles.footer}>
          {available ? (
            <ValuButton label="Claim this address" onPress={claim} testID="valu-id-claim" />
          ) : (
            <ValuButton
              label="Check availability"
              onPress={check}
              loading={phase === 'checking'}
              disabled={!label || !longEnough}
              testID="valu-id-check"
            />
          )}
          {retry ? null : <TextLink label="Skip" onPress={skip} testID="valu-id-skip" />}
        </View>
      }>
      {/* A short phone, "address available": the next steps would end behind the button (QA 3), so only the done ones show. */}
      {retry ? content : <StepList done={steps.done} next={available && short ? [] : steps.next}>{content}</StepList>}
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
  group: {gap: 12},
  label: {color: colors.text},
  field: {
    minHeight: 50,
    justifyContent: 'center',
    paddingHorizontal: 16,
    borderRadius: radius.field,
    backgroundColor: colors.fillField,
    borderWidth: 1,
    // A field needs an edge of 3:1 (accessibility rule 2).
    borderColor: colors.borderField,
  },
  focused: {borderColor: colors.accent},
  fieldError: {borderColor: colors.error},
  input: {color: colors.text, paddingVertical: 12, paddingHorizontal: 0},
  liveId: {color: colors.text},
  idSuffix: {color: colors.idSuffix},
  hint: {color: colors.textSecondary},
  // The live ID, the error and the hint under the field, 12 apart (as the group).
  below: {gap: 12},
  tag: {
    minHeight: 50,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingLeft: 16,
    paddingRight: 12,
    paddingVertical: 6,
    borderRadius: radius.full,
    backgroundColor: colors.idTag,
  },
  tagText: {flex: 1, color: colors.textOnPrimary},
  tagClose: {width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center'},
  pressed: {opacity: 0.6},
  footer: {gap: 6},
});
