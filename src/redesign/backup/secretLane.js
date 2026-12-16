// Which backup screen shows the stored wallet secret. The old app took any text as a seed (a WIF
// key, 12 to 24 words, free text), so a wallet can hold each of these forms:
// 'words'  a valid 24-word BIP39 phrase: Write down, then Verify (as before)
// 'secret' any other secret: one screen that shows it exactly as stored (ShowSecret)
// 'none'   no secret: nothing to show, back to "Choose a way"
// kind (secret lane): 'phrase' (12, 15, 18 or 21 valid BIP39 words), 'key' (a WIF private key) or
// 'text'. Phrase and key only when the stored text is exactly what the import screens give back
// (lower case, one space between words, no space around; a key with no space around): the wallet
// comes from the exact text, so any other form shows as recovery text, character by character.
// importable: the redesign import can restore it (a phrase or a key; free text it cannot).
// Nothing here logs or keeps the secret.
import {isValid24WordBip39Mnemonic} from '../../utils/seedDetails/seedDetails';
import {checkPhrase, checkPrivateKey} from '../logic/importValidation';

const canonicalWords = secret => secret.trim().split(/\s+/).join(' ').toLowerCase();

const COPY = {
  phrase: {
    title: 'Your recovery phrase',
    body: 'These words restore your profile. Write them on paper in this order.',
  },
  key: {
    title: 'Your private key',
    body: 'This key restores your profile. Write it on paper exactly as shown.',
  },
  text: {
    title: 'Your recovery text',
    body: 'This text is the secret of your profile. Write it on paper exactly as shown, with every space and capital letter.',
  },
};

export function secretLane(secret) {
  if (typeof secret !== 'string' || secret.trim().length === 0) return {lane: 'none', kind: null, importable: false};
  const canonical = secret === canonicalWords(secret);
  if (canonical && isValid24WordBip39Mnemonic(secret)) return {lane: 'words', kind: 'phrase', importable: true};
  if (canonical && checkPhrase(secret.split(' ')).status === 'valid') {
    return {lane: 'secret', kind: 'phrase', importable: true};
  }
  if (secret === secret.trim() && checkPrivateKey(secret).status === 'valid') {
    return {lane: 'secret', kind: 'key', importable: true};
  }
  return {lane: 'secret', kind: 'text', importable: false};
}

export const secretCopy = kind => COPY[kind] ?? COPY.text;
