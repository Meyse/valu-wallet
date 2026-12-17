// Checks for the import screens (R03, R03b, R03e, R03f).
// Nothing here derives keys. The result string is what the app later passes to
// createProfileFromSeed, exactly as the old import screens do.
import {validateMnemonic, wordlists} from 'bip39';
import {ECPair, networks} from '@bitgo/utxo-lib';

export const PHRASE_LENGTHS = [12, 15, 18, 21, 24];
// Every Verus wallet makes 24 words (Max, 2026-12-17): the phrase screen opens on 24 slots, and a
// small link switches to 12.
export const DEFAULT_PHRASE_LENGTH = 24;
// Suggestions above the keyboard: at most this many words.
export const SUGGESTION_LIMIT = 3;

// How many suggestions the bar shows at a system text size (fontScale). The bar stays one row: from
// 130 % (the stacked size, components/Text.js STACK_SCALE) a word is wide, so fewer show; the rest
// of the list is one more letter away. iOS: 135 % is the largest normal size, the accessibility sizes
// go on from 160 %.
export const suggestionCount = fontScale => {
  if (!(fontScale >= 1.3)) return SUGGESTION_LIMIT;
  return fontScale >= 1.6 ? 1 : 2;
};

const WORDLIST = wordlists.EN;
const WORDSET = new Set(WORDLIST);

export const normalizeWord = word => String(word ?? '').trim().toLowerCase();

export const isPhraseWord = word => WORDSET.has(normalizeWord(word));

// Suggestions for the focused slot: words that start with what the user typed.
export const suggestWords = (prefix, limit = SUGGESTION_LIMIT, minLength = 2) => {
  const clean = normalizeWord(prefix);
  if (clean.length < minLength) return [];
  const out = [];
  for (const word of WORDLIST) {
    if (word.startsWith(clean)) {
      out.push(word);
      if (out.length >= limit) break;
    }
  }
  return out;
};

// Help for the focused word slot (the suggestion bar above the keyboard). From 2 letters:
// - words: up to `limit` list words that start with the text;
// - unique: the one list word that starts with the text, when there is exactly one (the slot fills
//   with it and the focus moves on; BIP39 words differ in their first 4 letters);
// - unknown: no list word starts with the text. Then words are the closest list words: those that
//   share the longest start with the text ("absnt": absent, absorb, abstract).
export const wordHelp = (text, limit = SUGGESTION_LIMIT) => {
  const clean = normalizeWord(text);
  if (clean.length < 2) return {words: [], unique: null, unknown: false};
  const words = suggestWords(clean, limit);
  if (words.length > 0) {
    const unique = suggestWords(clean, 2).length === 1 ? words[0] : null;
    return {words, unique, unknown: false};
  }
  for (let n = clean.length - 1; n >= 1; n -= 1) {
    const near = suggestWords(clean.slice(0, n), limit, 1);
    if (near.length > 0) return {words: near, unique: null, unknown: true};
  }
  return {words: [], unique: null, unknown: true};
};

// After a unique word fills slot i and the focus moves on, the user may still type the rest of that
// word, then a space or Next. Those keys land in the next slot: they are swallowed, so they never
// start the next word or skip a slot. carry: {rest, typed} (the letters of the filled word the user
// had not typed yet, and those swallowed so far). text: what the next (empty) slot received.
// Returns {swallow, carry, text}: swallow true keeps the slot empty; else `text` goes in the slot.
export const absorbAfterFill = (carry, text) => {
  const raw = String(text ?? '');
  if (!carry) return {swallow: false, carry: null, text: raw};
  if (raw.trim().length === 0) return {swallow: true, carry: null, text: ''};
  // More than one character at once is a paste, not the rest of the word: it goes in as it is.
  if (normalizeWord(raw).length > 1) return {swallow: false, carry: null, text: raw};
  const typed = carry.typed + normalizeWord(raw);
  if (carry.typed.length < carry.rest.length && carry.rest.startsWith(typed)) {
    return {swallow: true, carry: {...carry, typed}, text: ''};
  }
  // The swallowed letters were the whole rest of the filled word, and a letter follows. Mostly the
  // user typed the word to its end and starts the next one. But "orb" (orbit) then "item" also
  // swallows "it": when the swallowed letters and this one start a list word, keep them all.
  if (carry.typed === carry.rest) {
    const joined = typed;
    return {swallow: false, carry: null, text: carry.typed && suggestWords(joined, 1).length > 0 ? joined : raw};
  }
  // The letters were not the rest of the filled word: they are a new word, keep all of them.
  return {swallow: false, carry: null, text: carry.typed + raw};
};

// The number of slots that hold a list word ("6 of 24" above the keyboard).
export const countListWords = words => words.filter(w => WORDSET.has(normalizeWord(w))).length;

// Splits pasted text into words. Returns null when the count is not a phrase length.
export const parsePastedPhrase = text => {
  const words = String(text ?? '')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map(normalizeWord);
  return PHRASE_LENGTHS.includes(words.length) ? words : null;
};

// Typed or pasted text in word slot `index` that holds whitespace: the first word goes in the slot,
// the next words in the following slots. Returns {words, focus}, or {overflow: n} when the n words
// do not fit in the slots left: a word is never dropped in silence.
export const placeWords = (prev, index, text) => {
  const list = String(text ?? '').trim().split(/\s+/).filter(Boolean).map(normalizeWord);
  if (list.length > prev.length - index) return {overflow: list.length};
  const words = [...prev];
  list.forEach((w, k) => {
    words[index + k] = w;
  });
  return {words, focus: Math.min(index + list.length, prev.length - 1)};
};

// status: 'incomplete' | 'unknown-word' | 'checksum' | 'valid'
export const checkPhrase = words => {
  const clean = words.map(normalizeWord);
  const unknown = clean
    .map((word, index) => (word.length > 0 && !WORDSET.has(word) ? index : -1))
    .filter(index => index >= 0);

  if (unknown.length > 0) {
    return {status: 'unknown-word', unknownIndexes: unknown, phrase: null};
  }
  if (!PHRASE_LENGTHS.includes(clean.length) || clean.some(word => word.length === 0)) {
    return {status: 'incomplete', unknownIndexes: [], phrase: null};
  }
  const phrase = clean.join(' ');
  if (!validateMnemonic(phrase, WORDLIST)) {
    return {status: 'checksum', unknownIndexes: [], phrase: null};
  }
  return {status: 'valid', unknownIndexes: [], phrase};
};

// A private key is a WIF key for any network the wallet knows. Whitespace around a
// pasted key is not part of a WIF key, so it is removed.
export const checkPrivateKey = text => {
  const key = String(text ?? '').trim();
  if (key.length === 0) return {status: 'empty', key: null};
  try {
    ECPair.fromWIF(key, Object.values(networks));
    return {status: 'valid', key};
  } catch (e) {
    return {status: 'invalid', key: null};
  }
};

// Pasted text on the phrase screen (the Paste button, or a paste into a word slot): a phrase of
// 12 to 24 words, a private key (a key is one long code; it opens the key screen), or neither.
export const classifyPaste = text => {
  const words = parsePastedPhrase(text);
  if (words) return {kind: 'phrase', words};
  const key = checkPrivateKey(text);
  if (key.status === 'valid') return {kind: 'key', key: key.key};
  return {kind: 'none'};
};

// A QR code can hold a recovery phrase or a private key.
export const classifyScannedText = text => {
  const words = parsePastedPhrase(text);
  if (words) {
    const result = checkPhrase(words);
    if (result.status === 'valid') return {kind: 'phrase', secret: result.phrase};
  }
  const key = checkPrivateKey(text);
  if (key.status === 'valid') return {kind: 'key', secret: key.key};
  return {kind: 'invalid', secret: null};
};
