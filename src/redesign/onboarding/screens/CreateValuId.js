// Create a Valu@ address ("I'm new to Valu", mockup v2, Max 2026-12-16; replaces "Create your Valu
// ID" and "Valu@ address available"). After Face ID, before Creating. The address is prepared from
// the profile name of "What's your name?" (credentials/freeValuId.js freeIdNameFrom: lower case,
// spaces become _, other characters are left out) and four random digits: "Bob Stones" ->
// bob_stones_4821.valuid@. It shows in the gradient tag; the pencil turns the tag into a field for
// the name part, and the four digits stay. The name is checked by itself (credentials/freeIdCheck.js:
// debounced, the existing public name check; no Check availability button). The status line has a
// fixed place, so nothing moves while it checks, and it is empty until there is a result. A name
// with no letters or numbers opens with an empty field; a name of 1 or 2 opens in the field too.
// Continue keeps the choice in the onboarding run: the claim itself starts at Creating, once the
// keys exist (state/valuIdClaim.js). Skip: no ID; Home then offers "Create your Valu ID".
// retry (route param): opened from Home (Choose another Valu ID after a refused or failed claim, or
// Create your Valu ID after Skip; fresh: true). The wallet exists: Continue starts the claim at once
// and goes back. No Skip. Starts from the shown profile name.
// DESIGN.md wins over Paper: the white primary button (height 50), the text button, the DESIGN.md
// field and card; the prepared tag keeps Paper's gradient (a Paper-only element of the mockup).
import React, {useEffect, useMemo, useRef, useState} from 'react';
import {AccessibilityInfo, ActivityIndicator, Keyboard, Platform, Pressable, StyleSheet, View} from 'react-native';
import {useSelector, useStore} from 'react-redux';
import Svg, {Circle, Defs, LinearGradient, Path, Rect, Stop} from 'react-native-svg';
import {Text, TextInput} from '../../components/Text';
import ValuButton, {TextLink} from '../../components/ValuButton';
import {DenseScreen, Heading, TopBar, useFocusOnArrival, useRevealOnFocus} from '../../components/Layout';
import Sheet from '../../components/Sheet';
import Icon from '../../components/Icon';
import {RIPPLE_ICON, pressedStyle} from '../../components/press';
import {
  FREE_ID,
  checkFreeIdPublic,
  freeIdFqn,
  freeIdLabel,
  freeIdNameFrom,
  freeIdNameLongEnough,
  freeIdNamePart,
  freeIdNameTyped,
  randomIdDigits,
} from '../../credentials/freeValuId';
import {ID_CHECK_TEXT, IDLE, createIdChecker} from '../../credentials/freeIdCheck';
import {DEV_MAINNET_BLOCK, blocksNetworkInDev, valuNetworkOf} from '../../credentials/devNetworkGuard';
import {breakableId} from '../../credentials/breakableId';
import {startValuIdClaim} from '../../state/valuIdClaim';
import {useShownProfile} from '../../accounts/AccountUi';
import {ROUTES, nextRoute} from '../../logic/steps';
import {useOnboarding} from '../OnboardingContext';
import {FieldCard, fieldStyles} from '../fieldCard';
import {colors, radius, type} from '../../theme/tokens';

// No autocorrect and no spell check (QA 2: the keyboard changed "qa onb zed" to "saving zed").
// Android: autoCorrect false only asks for no suggestions, which Gboard does not always honour; the
// visible-password variation turns its corrections off (the text still shows, nothing is masked).
export const NO_AUTOFILL = Platform.select({
  ios: {textContentType: 'none', autoCorrect: false, spellCheck: false},
  default: {autoComplete: 'off', importantForAutofill: 'no', autoCorrect: false, spellCheck: false, keyboardType: 'visible-password'},
});

// The tag's gradient (Paper, mockup v2) and its dark text and icons.
const TAG_STOPS = ['#21CBFF', '#33E4BF', '#45FC7E'];
const TAG_INK = colors.textOnPrimary;
const TOUCH = Platform.OS === 'android' ? 48 : 44;
// The status line's colours on the card (success and error: DESIGN.md tokens).
const TONE = {muted: colors.textSecondary, ok: colors.success, error: colors.error};

function UserCheck() {
  return (
    <Svg width={28} height={28} viewBox="0 0 32 32" fill="none" accessible={false}>
      <Path d="M5.36 24.83v-1.07a7.47 7.47 0 0 1 7.47-7.47" stroke={TAG_INK} strokeWidth={1.4} strokeLinecap="round" />
      <Path d="M12.83 16.3a4.27 4.27 0 1 0 0-8.54 4.27 4.27 0 0 0 0 8.54Z" stroke={TAG_INK} strokeWidth={1.4} />
      <Circle cx={21.4} cy={21.6} r={5} stroke={TAG_INK} strokeWidth={1.4} />
      <Path d="m19.6 21.6 1.2 1.2 2.3-2.3" stroke={TAG_INK} strokeWidth={1.4} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

function Pencil() {
  return (
    <Svg width={20} height={20} viewBox="0 0 20 20" fill="none" accessible={false}>
      <Path d="M11.5 4.5l4 4M3.5 16.5l1-4 9-9 3 3-9 9-4 1z" stroke={TAG_INK} strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

// The mark at the end of the field: a spinner while it checks, a check when free, "!" on an error.
function StatusMark({status}) {
  if (status === 'checking') return <ActivityIndicator size="small" color={colors.text} testID="valu-id-mark-checking" />;
  if (status === 'ok') {
    return (
      <Svg width={20} height={20} viewBox="0 0 20 20" fill="none" accessible={false} testID="valu-id-mark-ok">
        <Circle cx={10} cy={10} r={9} fill={colors.success} />
        <Path d="M6 10.2l2.6 2.6L14 7.4" stroke={colors.surfaceCard} strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" />
      </Svg>
    );
  }
  if (status === 'error') {
    return (
      <Svg width={20} height={20} viewBox="0 0 20 20" fill="none" accessible={false} testID="valu-id-mark-error">
        <Circle cx={10} cy={10} r={9} fill={colors.error} />
        <Path d="M10 5.5v5.2M10 13.8v.2" stroke={colors.surfaceCard} strokeWidth={1.8} strokeLinecap="round" />
      </Svg>
    );
  }
  return null;
}

// The prepared address in the gradient tag, with the pencil.
function AddressTag({label, onEdit}) {
  const [size, setSize] = useState(null);
  const fqn = label ? freeIdFqn(label) : '';
  return (
    <View style={styles.tag} onLayout={e => setSize(e.nativeEvent.layout)} testID="valu-id-tag">
      {size ? (
        <Svg width={size.width} height={size.height} style={StyleSheet.absoluteFill} accessible={false}>
          <Defs>
            <LinearGradient id="valuIdTag" x1="0" y1="0" x2="1" y2="0">
              {TAG_STOPS.map((c, i) => (
                <Stop key={c} offset={String(i / (TAG_STOPS.length - 1))} stopColor={c} />
              ))}
            </LinearGradient>
          </Defs>
          <Rect x={0} y={0} width={size.width} height={size.height} rx={Math.min(size.height / 2, 30)} fill="url(#valuIdTag)" />
        </Svg>
      ) : null}
      <UserCheck />
      <Text style={[type.body, styles.tagText]} accessibilityLabel={fqn ? `Your Valu ID will be ${fqn}` : undefined} testID="valu-id-tag-text">
        {breakableId(fqn)}
      </Text>
      <Pressable
        onPress={onEdit}
        accessibilityRole="button"
        accessibilityLabel="Change the name part of your address"
        android_ripple={RIPPLE_ICON}
        testID="valu-id-edit"
        style={({pressed}) => [styles.tagEdit, pressedStyle(pressed, styles.pressed)]}>
        <Pencil />
      </Pressable>
    </View>
  );
}

// Outside onboarding (the Home stack, retry mode): nothing kept, no biometry step.
const NO_ONBOARDING = Object.freeze({valuIdChoice: null, profileName: '', testProfile: false, biometry: null, setValuIdChoice: () => {}});

// Inside the DenseScreen: reveals the focused field with the status line under it.
function FieldReveal({target}) {
  const reveal = useRevealOnFocus(28);
  useEffect(() => {
    target.current = reveal;
  }, [reveal, target]);
  return null;
}

export default function CreateValuId({navigation, route}) {
  const ob = useOnboarding() ?? NO_ONBOARDING;
  const store = useStore();
  const retry = route?.params?.retry === true;
  const fresh = route?.params?.fresh === true;
  const openAccount = useSelector(state => state.authentication.activeAccount);
  const shownName = useShownProfile().name;
  // The network of the profile: the one that will be made (the hidden testnet switch on the start
  // screen), or after the wallet exists, its own.
  const network = retry ? valuNetworkOf(openAccount) : ob.testProfile ? 'VRSCTEST' : 'VRSC';
  const source = retry ? shownName : ob.profileName;
  // A choice of this run for the same name (Back to Face ID and on again): it shows again.
  const kept = !retry && ob.valuIdChoice?.from === ob.profileName ? ob.valuIdChoice : null;
  const start = useMemo(() => (kept ? freeIdNamePart(kept.label) : freeIdNameFrom(source)), []); // eslint-disable-line react-hooks/exhaustive-deps
  const [part, setPart] = useState(start);
  const [digits, setDigits] = useState(kept ? kept.label.slice(-FREE_ID.digits) : null);
  // 'prepared' (the tag) | 'editing' (the field). A name too short to check opens in the field.
  const [mode, setMode] = useState(freeIdNameLongEnough(start) ? 'prepared' : 'editing');
  const [check, setCheck] = useState(IDLE);
  const [focused, setFocused] = useState(false);
  // The short-name message shows once the field is left or Continue is pressed (not while typing).
  const [showShort, setShowShort] = useState(false);
  const [devBlock, setDevBlock] = useState(false);
  const [textWidth, setTextWidth] = useState(0);
  // The natural width of the added part and the room of the line: whether the whole address shows.
  const [tailWidth, setTailWidth] = useState(0);
  const [lineWidth, setLineWidth] = useState(0);
  const field = useRef(null);
  const typed = useRef(false);
  const revealRef = useRef(null);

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

  useFocusOnArrival(() => mode === 'editing' && field.current?.focus());

  const label = freeIdLabel(part, digits);
  const longEnough = freeIdNameLongEnough(part);

  // Each new label is checked by itself: the prepared one at once, a typed one after a pause.
  useEffect(() => {
    checker.current.request(label && longEnough ? label : null, {now: !typed.current});
  }, [label, longEnough]);

  // Taken or banned while the tag shows: the field opens, so the user can change the name part.
  useEffect(() => {
    if (check.status === 'error' && check.error === 'devMainnet') setDevBlock(true);
    if (check.status === 'error' && check.error === 'unavailable' && mode === 'prepared') {
      setMode('editing');
      requestAnimationFrame(() => field.current?.focus());
    }
  }, [check, mode]);

  const current = check.label === label ? check : IDLE;
  const short = !!part.replace(/[_-]/g, '') && !longEnough && (showShort || !focused) && mode === 'editing';
  const status = short
    ? {text: ID_CHECK_TEXT.short, tone: 'error', mark: 'error'}
    : current.status === 'checking'
      ? {text: ID_CHECK_TEXT.checking, tone: 'muted', mark: 'checking'}
      : current.status === 'available'
        ? {text: ID_CHECK_TEXT.available, tone: 'ok', mark: 'ok'}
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

  // An "_" or "-" at the end is not part of the label (freeIdLabel): the field drops it once the
  // user leaves it or goes on, so it shows the address that is checked and claimed.
  const tidy = () => {
    const trimmed = part.replace(/[_-]+$/, '');
    if (trimmed !== part) setPart(trimmed);
    return trimmed === part;
  };
  // The field shows the whole address only when the name and the added part fit on its line.
  const cut = mode === 'editing' && lineWidth > 0 && textWidth + 4 + tailWidth > lineWidth + 1;

  const edit = text => {
    typed.current = true;
    setShowShort(false);
    setPart(freeIdNameTyped(text));
  };

  const startEdit = () => {
    typed.current = true;
    setMode('editing');
    requestAnimationFrame(() => field.current?.focus());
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
    if (mode === 'editing') {
      // The user approves the address they see: the field first shows the label as it is claimed,
      // and a long address that the field cuts shows in full in the tag.
      if (!tidy()) return;
      if (cut) {
        Keyboard.dismiss();
        setMode('prepared');
        return;
      }
    }
    if (retry) {
      startValuIdClaim(label, {getState: store.getState});
      navigation.goBack();
      return;
    }
    ob.setValuIdChoice({label, name: freeIdNamePart(label), from: ob.profileName});
    navigation.navigate(nextRoute('create', ROUTES.valuId, {biometry: ob.biometry?.biometry === true}));
  };

  const skip = () => {
    ob.setValuIdChoice(null);
    navigation.navigate(nextRoute('create', ROUTES.valuId, {biometry: ob.biometry?.biometry === true}));
  };

  const tail = digits ? `_${digits}.${FREE_ID.namespace}` : `.${FREE_ID.namespace}`;
  const fieldError = status.tone === 'error';

  return (
    <DenseScreen
      topBar={<TopBar onBack={() => navigation.goBack()} />}
      footer={
        <View style={styles.footer}>
          <ValuButton label="Continue" onPress={goOn} disabled={!(available || canRetry || (short && mode === 'editing'))} testID="valu-id-continue" />
          {retry ? null : <TextLink label="Skip" onPress={skip} testID="valu-id-skip" />}
        </View>
      }>
      <FieldReveal target={revealRef} />
      <View style={styles.content}>
        <Heading
          centered
          title={retry && !fresh ? 'Choose another Valu ID' : 'Create a Valu@ address'}
          body="This will be your unique address across Valu and Verus platforms."
        />
        <FieldCard label="Your valuid@ will be">
          {mode === 'prepared' ? (
            <AddressTag label={label} onEdit={startEdit} />
          ) : (
            <View style={[fieldStyles.field, focused && fieldStyles.focused, fieldError && fieldStyles.error]}>
              {/* The width of the typed name, so the added part follows it on the line. */}
              <Text
                style={[type.bodyLarge, styles.measure]}
                onLayout={e => setTextWidth(Math.ceil(e.nativeEvent.layout.width))}
                accessible={false}
                accessibilityElementsHidden
                importantForAccessibility="no-hide-descendants">
                {part || 'yourname'}
              </Text>
              <Text
                style={[type.bodyLarge, styles.measure]}
                onLayout={e => setTailWidth(Math.ceil(e.nativeEvent.layout.width))}
                accessible={false}
                accessibilityElementsHidden
                importantForAccessibility="no-hide-descendants">
                {tail}
              </Text>
              <View style={styles.line} onLayout={e => setLineWidth(Math.floor(e.nativeEvent.layout.width))}>
                <TextInput
                  ref={field}
                  value={part}
                  onChangeText={edit}
                  onFocus={() => {
                    setFocused(true);
                    revealRef.current?.();
                  }}
                  onBlur={() => {
                    setFocused(false);
                    tidy();
                  }}
                  onSubmitEditing={goOn}
                  maxLength={FREE_ID.labelMax - FREE_ID.digits - 1}
                  placeholder="yourname"
                  placeholderTextColor={colors.textPlaceholder}
                  autoCapitalize="none"
                  returnKeyType="done"
                  submitBehavior="blurAndSubmit"
                  selectionColor={colors.accent}
                  cursorColor={colors.accent}
                  accessibilityLabel="Name part of your Valu ID"
                  accessibilityHint={label ? `Your Valu ID will be ${freeIdFqn(label)}` : undefined}
                  style={[type.bodyLarge, fieldStyles.input, styles.input, textWidth ? {width: textWidth + 4} : null]}
                  testID="valu-id-input"
                  {...NO_AUTOFILL}
                />
                <Text style={[type.bodyLarge, styles.tail]} numberOfLines={1} accessible={false} importantForAccessibility="no" testID="valu-id-tail">
                  {tail}
                </Text>
              </View>
              <View style={styles.mark}>
                <StatusMark status={status.mark} />
              </View>
            </View>
          )}
          {/* One line of fixed room: nothing moves while it checks. */}
          <View style={styles.statusRoom}>
            <Text
              style={[type.bodySmall, {color: TONE[status.tone]}]}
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
  tag: {
    minHeight: 56,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingLeft: 14,
    paddingRight: 4,
    paddingVertical: 4,
    borderRadius: radius.field,
    overflow: 'hidden',
  },
  tagText: {flex: 1, color: TAG_INK},
  // The touch area: 44 (iOS), 48 (Android).
  tagEdit: {width: TOUCH, height: TOUCH, borderRadius: TOUCH / 2, alignItems: 'center', justifyContent: 'center'},
  pressed: {opacity: 0.6},
  // Measures the typed name: drawn nowhere.
  measure: {position: 'absolute', opacity: 0, left: 0, top: 0},
  line: {flex: 1, flexDirection: 'row', alignItems: 'center', minWidth: 0},
  input: {flexShrink: 1, minWidth: 24, maxWidth: '100%'},
  // The part the app adds, in the ID colour (as the live ID before).
  tail: {flexShrink: 1, color: colors.idSuffix},
  mark: {width: 24, height: 24, alignItems: 'center', justifyContent: 'center'},
  statusRoom: {minHeight: 18, paddingLeft: 20, justifyContent: 'center'},
  footer: {gap: 6},
});
