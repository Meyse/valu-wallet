// The rule that picks the backup screen and its title from the stored wallet secret. Fixtures are
// public test values: the BIP39 "abandon" vectors and the Bitcoin wiki example WIF.
const {secretLane, secretCopy} = require('../secretLane');

const words = (n, last) => [...Array(n - 1).fill('abandon'), last].join(' ');
const PHRASE_24 = words(24, 'art');
const PHRASE_12 = words(12, 'about');
const EXAMPLE_WIF = '5HueCGU8rMjxEXxiPuD5BDku4MkFqeZyd4dZ1jvhTVqvbTLvyTJ';

describe('secretLane', () => {
  it('keeps a valid 24-word phrase on the words lane', () => {
    expect(secretLane(PHRASE_24)).toEqual({lane: 'words', kind: 'phrase', importable: true});
  });

  it('shows a shorter valid phrase as a recovery phrase', () => {
    expect(secretLane(PHRASE_12)).toEqual({lane: 'secret', kind: 'phrase', importable: true});
    expect(secretCopy('phrase').title).toBe('Your recovery phrase');
  });

  it('shows a WIF key as a private key', () => {
    expect(secretLane(EXAMPLE_WIF)).toEqual({lane: 'secret', kind: 'key', importable: true});
    expect(secretCopy('key').title).toBe('Your private key');
  });

  it('shows any other text as recovery text, also 24 words that fail the checksum', () => {
    const text = {lane: 'secret', kind: 'text', importable: false};
    expect(secretLane('my old wallet passphrase')).toEqual(text);
    expect(secretLane(words(24, 'abandon'))).toEqual(text);
    expect(secretCopy('text').title).toBe('Your recovery text');
  });

  it('shows a phrase or key that is not in the exact import form as recovery text', () => {
    // The wallet comes from the exact text: a grid of words or a lower-cased import would differ.
    const text = {lane: 'secret', kind: 'text', importable: false};
    expect(secretLane(PHRASE_24.replace(' ', '  '))).toEqual(text);
    expect(secretLane(`${PHRASE_24}\n`)).toEqual(text);
    expect(secretLane(PHRASE_12.toUpperCase())).toEqual(text);
    expect(secretLane(` ${EXAMPLE_WIF}`)).toEqual(text);
  });

  it('has nothing to show for an empty or missing secret', () => {
    const none = {lane: 'none', kind: null, importable: false};
    expect(secretLane('')).toEqual(none);
    expect(secretLane('  \n')).toEqual(none);
    expect(secretLane(undefined)).toEqual(none);
  });
});
