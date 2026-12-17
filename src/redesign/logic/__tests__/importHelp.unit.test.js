// Phrase and key import help (Max, 2026-12-17): 24 words by default, word suggestions above the
// keyboard, a pasted key caught on the phrase screen.
import {
  DEFAULT_PHRASE_LENGTH,
  absorbAfterFill,
  classifyPaste,
  countListWords,
  parsePastedPhrase,
  suggestionCount,
  wordHelp,
} from '../importValidation';

// Public BIP39 test vectors (trezor/python-mnemonic vectors.json). Not wallets of anyone.
const VECTOR_24 =
  'legal winner thank year wave sausage worth useful legal winner thank year ' +
  'wave sausage worth useful legal winner thank year wave sausage worth title';
// Public example WIF from the Bitcoin wiki "Wallet import format" page.
const EXAMPLE_WIF = '5HueCGU8rMjxEXxiPuD5BDku4MkFqeZyd4dZ1jvhTVqvbTLvyTJ';

describe('phrase length', () => {
  it('opens on 24 words, the Verus standard', () => {
    expect(DEFAULT_PHRASE_LENGTH).toBe(24);
  });

  it.each([12, 15, 18, 21, 24])('a pasted phrase of %i words sets the slot count', n => {
    const text = VECTOR_24.split(' ').slice(0, n).join(' ');
    expect(parsePastedPhrase(text)).toHaveLength(n);
  });

  it('counts only the slots that hold a list word', () => {
    expect(countListWords(['abandon', 'ac', '', 'ORBIT ', 'absnt'])).toBe(2);
  });
});

describe('word suggestions', () => {
  it('shows nothing before 2 letters', () => {
    expect(wordHelp('a')).toEqual({words: [], unique: null, unknown: false});
  });

  it('shows up to 3 list words for 2 letters', () => {
    expect(wordHelp('ac')).toEqual({words: ['access', 'accident', 'account'], unique: null, unknown: false});
  });

  it('names the one word left when only one list word starts with the text', () => {
    expect(wordHelp('orb')).toMatchObject({words: ['orbit'], unique: 'orbit', unknown: false});
    // A full list word that starts other words is not unique: the user ends it.
    expect(wordHelp('act').unique).toBeNull();
  });

  it('shows the closest list words for a wrong word', () => {
    expect(wordHelp('absnt')).toEqual({words: ['absent', 'absorb', 'abstract'], unique: null, unknown: true});
    expect(wordHelp('xq')).toEqual({words: [], unique: null, unknown: true});
  });
});

describe('keys typed after a filled word', () => {
  const carry = {rest: 'it', typed: ''};

  it('swallows the rest of the filled word and the space after it', () => {
    const a = absorbAfterFill(carry, 'i');
    expect(a).toMatchObject({swallow: true, carry: {rest: 'it', typed: 'i'}});
    const b = absorbAfterFill(a.carry, 't');
    expect(b).toMatchObject({swallow: true, carry: {rest: 'it', typed: 'it'}});
    expect(absorbAfterFill(b.carry, ' ')).toEqual({swallow: true, carry: null, text: ''});
  });

  it('lets the next word start once the filled word is typed to its end', () => {
    expect(absorbAfterFill({rest: 'it', typed: 'it'}, 'a')).toEqual({swallow: false, carry: null, text: 'a'});
    expect(absorbAfterFill({rest: '', typed: ''}, 'a')).toEqual({swallow: false, carry: null, text: 'a'});
  });

  it('keeps every letter of a new word that only starts like the rest', () => {
    const a = absorbAfterFill(carry, 'i');
    expect(absorbAfterFill(a.carry, 'r')).toEqual({swallow: false, carry: null, text: 'ir'});
  });

  it('keeps swallowed letters that start a new list word ("orb", then "item")', () => {
    expect(absorbAfterFill({rest: 'it', typed: 'it'}, 'e')).toEqual({swallow: false, carry: null, text: 'ite'});
  });

  it('takes a paste as it is, not as the rest of the word', () => {
    expect(absorbAfterFill({rest: 'it', typed: 'i'}, 'abandon')).toEqual({swallow: false, carry: null, text: 'abandon'});
  });

  it('does nothing without a filled word', () => {
    expect(absorbAfterFill(null, 'a')).toEqual({swallow: false, carry: null, text: 'a'});
  });
});

describe('paste on the phrase screen', () => {
  it('finds a phrase', () => {
    expect(classifyPaste(` ${VECTOR_24}\n`)).toEqual({kind: 'phrase', words: VECTOR_24.split(' ')});
  });

  it('finds a private key', () => {
    expect(classifyPaste(`${EXAMPLE_WIF}\n`)).toEqual({kind: 'key', key: EXAMPLE_WIF});
  });

  it('finds neither in other text', () => {
    expect(classifyPaste('legal winner thank').kind).toBe('none');
    expect(classifyPaste(EXAMPLE_WIF.slice(0, -1) + 'K').kind).toBe('none');
  });
});

describe('suggestionCount (the bar stays one row at large system text)', () => {
  it.each([
    [1, 3],
    [1.15, 3],
    [1.29, 3],
    [1.3, 2],
    [1.35, 2],
    [1.59, 2],
    [1.6, 1],
    [2, 1],
    [3.1, 1],
  ])('text scale %s shows %s suggestions', (scale, count) => {
    expect(suggestionCount(scale)).toBe(count);
  });
  it('shows 3 when the scale is unknown', () => {
    expect(suggestionCount(undefined)).toBe(3);
    expect(suggestionCount(NaN)).toBe(3);
  });
});
