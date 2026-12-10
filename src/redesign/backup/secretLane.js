// Which backup screen shows the stored wallet secret. The old app took any text as a seed (a WIF
// key, 12 to 24 words, free text), so a wallet can hold each of these forms:
// 'words'  a valid 24-word BIP39 phrase: Write down, then Verify (as before)
// 'secret' any other secret: one screen that shows it exactly as stored (ShowSecret)
// 'none'   no secret: nothing to show, back to "Choose a way"
// kind (secret lane): 'phrase' (12, 15, 18 or 21 valid BIP39 words, or 24 that only pass in lower
// case), 'key' (a WIF private key) or 'text'. Nothing here logs or keeps the secret.
import {isValid24WordBip39Mnemonic} from '../../utils/seedDetails/seedDetails';
import {checkPhrase, checkPrivateKey} from '../logic/importValidation';

const COPY = {
  phrase: {
    title: 'Your recovery phrase',
    body: 'These words restore your wallet. Write them on paper in this order.',
  },
  key: {
    title: 'Your private key',
    body: 'This key restores your wallet. Write it on paper exactly as shown.',
  },
  text: {
    title: 'Your recovery text',
    body: 'This text restores your wallet. Write it on paper exactly as shown, with every space and capital letter.',
  },
};

export function secretLane(secret) {
  if (typeof secret !== 'string' || secret.trim().length === 0) return {lane: 'none', kind: null};
  if (isValid24WordBip39Mnemonic(secret)) return {lane: 'words', kind: 'phrase'};
  if (checkPhrase(secret.trim().split(/\s+/)).status === 'valid') return {lane: 'secret', kind: 'phrase'};
  if (checkPrivateKey(secret).status === 'valid') return {lane: 'secret', kind: 'key'};
  return {lane: 'secret', kind: 'text'};
}

export const secretCopy = kind => COPY[kind] ?? COPY.text;
