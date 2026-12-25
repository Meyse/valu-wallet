// Import phrase 03 - Enter phrase, and its invalid-word state. Word 1 is focused when it opens, but
// not on a short phone (shortScreen.js; Android re-check of 2026-12-18, 360 x 640): there the room
// above the suggestion bar and Continue holds one slot row, and the heading would scroll away.
// Opened from the import sheet on Welcome ("Recovery phrase"). Max, 2026-12-17: 24 slots (the Verus
// standard) and a small link for 12; Paste in the top bar; word suggestions above the keyboard; a
// pasted private key is caught and opens the key screen. "Use a private key" opens 03b. The heading stays
// in view when the keyboard opens (DenseScreen keepHeading) and Continue stays on the keyboard at large
// text (pinFooter). With the keyboard closed Continue is pinned only while the heading and word 1 show
// above it (restEnd).
import React, {useCallback, useMemo, useRef, useState} from 'react';
import {AccessibilityInfo, Keyboard, Platform, View, useWindowDimensions} from 'react-native';
import {Text} from '../../components/Text';
import ValuButton, {TextLink} from '../../components/ValuButton';
import {DenseScreen, ErrorText, HeaderButton, Heading, StepBlock, TopBar, useFocusOnArrival, useRevealOnFocus} from '../../components/Layout';
import StepIcon from '../../components/StepIcons';
import {Grid, WordSlot, WordSuggestionBar} from '../../components/PhraseGrid';
import {isShortScreen} from '../../components/shortScreen';
import {
  DEFAULT_PHRASE_LENGTH,
  absorbAfterFill,
  checkPhrase,
  classifyPaste,
  countListWords,
  normalizeWord,
  placeWords,
  wordHelp,
} from '../../logic/importValidation';
import {ROUTES} from '../../logic/steps';
import {radius, type} from '../../theme/tokens';
import {themedStyles} from '../../theme/theme';
import {useOnboarding} from '../OnboardingContext';
import {useAfterImport} from '../import/afterImport';
import useSecureScreen from '../../components/useSecureScreen';
import {clearPastedSecret, readClipboard} from '../import/pasteSecret';
import {switchLane} from '../import/lanes';

// Text this long with no space can be a private key (a WIF key has 51 or 52 characters); shorter
// text is a word being typed and is not checked as a key.
const KEY_CHECK_LENGTH = 20;

// Paper round 8 has two takes of this screen: with the step list and the import icon ("Alternative -
// Import phrase 03 - step list, scrolls"), and the title only ("Import phrase 03 - Enter phrase").
// This keeps the import icon; the step list is gone from every onboarding step (Max 2026-12-16).

export default function ImportPhrase({navigation}) {
  const styles = useStyles();
  useSecureScreen();
  const ob = useOnboarding();
  const [count, setCount] = useState(DEFAULT_PHRASE_LENGTH);
  const [words, setWords] = useState(() => Array(DEFAULT_PHRASE_LENGTH).fill(''));
  const [focus, setFocus] = useState(0);
  const [pasteError, setPasteError] = useState(null);
  // A private key that was pasted here (not words): the notice offers the key screen.
  const [pastedKey, setPastedKey] = useState(null);
  const refs = useRef([]);
  const scroll = useRef(null);
  // After a unique word filled a slot: {slot, rest, typed} (absorbAfterFill).
  const carry = useRef(null);

  const short = isShortScreen(useWindowDimensions().height);
  useFocusOnArrival(() => !short && refs.current[0]?.focus());
  // The focused slot shows in full above the suggestion bar and Continue, also when the screen is
  // small (Android 360 x 640 check of 2026-12-17: one slot row above the bar).
  const revealSlot = useRevealOnFocus();
  // The heading and word 1 show on arrival: else Continue ends the content until the keyboard opens
  // (DenseScreen restEnd; Max, 2026-12-18, 360 x 640 at the largest text and display size).
  const firstSlot = useCallback(() => refs.current[0], []);

  const result = useMemo(() => checkPhrase(words), [words]);
  const help = focus >= 0 && focus < count ? wordHelp(words[focus]) : null;
  // A slot shows its error once the user has left it, or at once when no list word starts with it.
  const shownUnknown = result.unknownIndexes.filter(i => i !== focus || help?.unknown);
  const allFilled = words.every(w => normalizeWord(w).length > 0);

  // A refused paste: {text, top}. The top bar Paste shows it under the title, near the button; a
  // paste into a slot shows it under the grid, with the word errors.
  let error = null;
  if (pasteError) error = pasteError.top ? null : pasteError.text;
  else if (shownUnknown.length > 0) {
    const n = shownUnknown[0];
    error =
      n === focus && help?.words.length
        ? `Word ${n + 1} is not a valid word. Pick a word above the keyboard.`
        : `Word ${n + 1} is not a valid word. Check the spelling.`;
  } else if (allFilled && result.status === 'checksum') {
    error = 'These words are not a valid recovery phrase. Check each word and the order.';
  }

  const setLength = n => {
    if (n === count) return;
    carry.current = null;
    setCount(n);
    setWords(prev => Array.from({length: n}, (_, i) => prev[i] ?? ''));
    setPasteError(null);
    if (focus >= n) setFocus(n - 1);
  };

  const fill = list => {
    carry.current = null;
    setCount(list.length);
    setWords(list);
    setPasteError(null);
    setPastedKey(null);
    refs.current[focus]?.blur();
    setFocus(-1);
    // A pasted phrase that is taken leaves the clipboard (DESIGN.md: a secret does not stay there).
    if (checkPhrase(list).status === 'valid') clearPastedSecret();
  };

  // A private key, not words: the notice under the title, with the keyboard closed.
  const showKey = key => {
    carry.current = null;
    setPasteError(null);
    setPastedKey(key);
    clearPastedSecret();
    Keyboard.dismiss();
    scroll.current?.scrollTo({y: 0, animated: true});
    if (Platform.OS === 'ios') AccessibilityInfo.announceForAccessibility?.(KEY_NOTICE);
  };

  // Puts `word` in slot i and moves on. rest: the letters of the word the user did not type (a
  // unique match); keys for them that land in the next slot are swallowed.
  const pick = (i, word, rest = null) => {
    setWords(prev => prev.map((w, k) => (k === i ? word : w)));
    if (i < count - 1) {
      carry.current = rest != null ? {slot: i + 1, rest, typed: ''} : null;
      refs.current[i + 1]?.focus();
    } else {
      carry.current = null;
    }
  };

  const onChange = (i, input) => {
    let text = input;
    setPasteError(null);
    setPastedKey(null);
    if (carry.current?.slot === i) {
      const absorbed = absorbAfterFill(carry.current, text);
      carry.current = absorbed.carry ? {...absorbed.carry, slot: i} : null;
      if (absorbed.swallow) {
        // A new array: the slot shows empty again.
        setWords(prev => [...prev]);
        return;
      }
      text = absorbed.text;
    }
    // A full phrase in one slot (any whitespace: spaces, tabs, line breaks) replaces the grid; a
    // private key opens the key notice.
    if (text.trim().length > KEY_CHECK_LENGTH) {
      const found = classifyPaste(text);
      if (found.kind === 'phrase') {
        fill(found.words);
        return;
      }
      if (found.kind === 'key') {
        setWords(prev => [...prev]);
        showKey(found.key);
        return;
      }
    }
    // A space or a line break ends the word and moves to the next slot. Words that do not fit are
    // refused, never dropped: a cut phrase can pass the checksum and open a different wallet.
    if (/\s/.test(text) && text.trim().length > 0) {
      const placed = placeWords(words, i, text);
      if (placed.overflow) {
        setPasteError({text: `The copied text has ${placed.overflow} words. Only ${count - i} fit from word ${i + 1}.`, top: false});
        return;
      }
      setWords(placed.words);
      refs.current[placed.focus]?.focus();
      return;
    }
    const clean = text.replace(/\s/g, '').toLowerCase();
    const before = normalizeWord(words[i]);
    // Typed on (not deleted): when only one list word starts with the text, it fills the slot and
    // the focus moves on. Only into an empty next slot: in the last slot, or before a word already
    // there, the keys that follow would change a word (the bar still shows the word to tap).
    const nextEmpty = i < count - 1 && !normalizeWord(words[i + 1]);
    if (nextEmpty && clean.length > before.length && clean.startsWith(before)) {
      const {unique} = wordHelp(clean);
      if (unique) {
        pick(i, unique, unique.slice(clean.length));
        return;
      }
    }
    setWords(prev => prev.map((w, k) => (k === i ? clean : w)));
  };

  const paste = async () => {
    const found = classifyPaste(await readClipboard());
    if (found.kind === 'phrase') fill(found.words);
    else if (found.kind === 'key') showKey(found.key);
    else {
      setPastedKey(null);
      setPasteError({text: 'The copied text is not a recovery phrase or a private key.', top: true});
    }
  };

  // A refused paste leaves the earlier words in the grid: they must not go on as the phrase.
  // A caught key is not the phrase either: the words behind its notice do not go on.
  const canContinue = result.status === 'valid' && !pasteError && !pastedKey;
  // An edit of the words (or a paste that stops them) during the probe wait after Continue cancels
  // that wait (useAfterImport).
  const afterImport = useAfterImport(ob, navigation, canContinue ? result.phrase : null);

  const next = () => {
    if (!canContinue) return;
    // Also sets the shielded (Z) seed flag (24 words) and clears a name confirmed for another phrase.
    ob.setRecoverySecret(result.phrase);
    afterImport(ROUTES.importPhrase, step => navigation.navigate(step));
  };

  const useKey = () => {
    const key = pastedKey;
    setPastedKey(null);
    switchLane(navigation, ROUTES.importKey, {key});
  };

  const bar =
    help != null ? (
      <WordSuggestionBar
        done={countListWords(words)}
        total={count}
        words={help.words}
        slot={focus}
        onPick={w => {
          setPasteError(null);
          pick(focus, w);
        }}
      />
    ) : null;

  return (
    <DenseScreen
      scrollRef={scroll}
      keyboardBar={bar}
      keepHeading
      pinFooter
      restEnd={firstSlot}
      topBar={
        <TopBar
          onBack={() => navigation.goBack()}
          right={<HeaderButton label="Paste" onPress={paste} testID="import-paste" />}
        />
      }
      footer={<ValuButton label="Continue" onPress={next} disabled={!canContinue} testID="import-continue" />}>
      <StepBlock>
        <View style={styles.content}>
          <Heading
            icon={<StepIcon name="import" />}
            title={`Enter your ${count} words`}
            body="Type each word, or paste all of them."
          />
          {pasteError?.top ? <ErrorText>{pasteError.text}</ErrorText> : null}
          {pastedKey ? (
            <View style={styles.notice} testID="import-key-notice">
              <Text style={[type.bodyLarge, styles.noticeText]} accessibilityLiveRegion="polite">
                {KEY_NOTICE}
              </Text>
              <ValuButton label="Use as private key" variant="subtle" onPress={useKey} testID="import-use-pasted-key" />
            </View>
          ) : null}
          <View>
            <Grid>
              {words.map((w, i) => (
                <WordSlot
                  key={`${count}-${i}`}
                  ref={el => (refs.current[i] = el)}
                  index={i}
                  value={w}
                  focused={focus === i}
                  error={shownUnknown.includes(i)}
                  onChangeText={text => onChange(i, text)}
                  onFocus={() => {
                    setFocus(i);
                    revealSlot();
                    if (carry.current && carry.current.slot !== i) carry.current = null;
                  }}
                  onBlur={() => setFocus(f => (f === i ? -1 : f))}
                  onSubmit={() => {
                    // Next right after a filled word ends that word: it must not skip a slot.
                    if (carry.current?.slot === i) {
                      carry.current = null;
                      return;
                    }
                    if (i < count - 1) refs.current[i + 1]?.focus();
                    else next();
                  }}
                  last={i === count - 1}
                />
              ))}
            </Grid>
            <ErrorText>{error}</ErrorText>
          </View>
          <View style={styles.links}>
            {count !== 24 ? (
              <TextLink label="My phrase has 24 words" onPress={() => setLength(24)} style={styles.linkPad} testID="import-length-24" />
            ) : null}
            {count !== 12 ? (
              <TextLink label="My phrase has 12 words" onPress={() => setLength(12)} style={styles.linkPad} testID="import-length-12" />
            ) : null}
            <TextLink label="Use a private key" onPress={() => switchLane(navigation, ROUTES.importKey)} style={styles.linkPad} testID="import-use-key" />
          </View>
        </View>
      </StepBlock>
    </DenseScreen>
  );
}

const KEY_NOTICE = 'This is a private key, not words.';

const useStyles = themedStyles(colors => ({
  content: {gap: 24},
  notice: {
    gap: 16,
    padding: 16,
    borderRadius: radius.md,
    backgroundColor: colors.fillSubtle,
    borderWidth: 1,
    borderColor: colors.borderPanel,
  },
  noticeText: {color: colors.text},
  // At large system text each link takes its own line (accessibility rule 6) and wraps to two or
  // more. The gap sits between the touch targets (each keeps its 44 / 48 minimum); linkPad keeps the
  // lines of one link together and off the next link (Android check at 303 dp wide, font 2.0: two
  // wrapped links read as one paragraph).
  links: {alignItems: 'center', gap: 8},
  linkPad: {paddingVertical: 8},
}));
