// The work of the card backup request (types/backup.js) that is not drawing: is NFC there, unlock the
// recovery phrase, write it, read it back, and the words of each failure. The encryption, the record and
// every check of the card are the existing ones (backup/chipBackup.js, utils/walletBackup). The phrase
// and the password stay in these calls: never in state, storage, a log or the answer.
import {ELECTRUM} from '../../utils/constants/intervalConstants';
import {chipWriteError, phoneHasNfc, writeChipBackup} from '../backup/chipBackup';
import {isNfcCancel, nfcReadError} from '../onboarding/import/nfcImport';

const plain = (message, code) => Object.assign(new Error(message), {plain: true, code});
// The user stopped it: the page is back, with no error.
export const stopped = () => plain('', 'STOPPED');

// 'none' (this phone has no NFC), 'off' or 'on'. Not known counts as on: the writer checks it again.
export async function nfcState() {
  if (!(await phoneHasNfc())) return 'none';
  try {
    const NfcManager = require('react-native-nfc-manager').default;
    return (await NfcManager.isEnabled()) ? 'on' : 'off';
  } catch (e) {
    return 'on';
  }
}

// These sheets say "card" where the backup screens say "chip".
const cardWords = ({title, body}) => `${title}. ${body}`.replace(/\bchip\b/g, 'card').replace(/\bChip\b/g, 'Card');

// The write had begun and gave an error: the card can hold the whole backup, a part of it or nothing.
const NOT_CONFIRMED = 'The write stopped before Valu Wallet could confirm it. Hold the card to your phone once more, so Valu Wallet can check what is on it.';

// Why nothing was written, or null when the user stopped it.
export function writeProblem(error) {
  const known = chipWriteError(error);
  if (!known) return null;
  if (known.noNfc) return 'This phone cannot use NFC.';
  if (/timed out/i.test(error?.message ?? '')) return 'No card found. Hold the card against your phone, then try again.';
  return cardWords(known);
}

// Writes the backup. Resolves to {written, problem}: the encrypted bytes for the card, and words when the
// write was not confirmed. Throws an error with plain words when nothing was written.
// isStopped(): the user tapped Cancel, also before the phone waited for a card.
export async function writeCard({mnemonic, password, onStage, assertActive, isStopped}) {
  let started = false;
  let record = null;
  try {
    await writeChipBackup({
      mnemonic,
      password,
      onStage: stage => {
        if (stage === 'writing') started = true;
        onStage(stage);
      },
      onRecord: bytes => {
        record = bytes;
      },
      cancelled: () => {
        if (isStopped()) return true;
        try {
          assertActive();
          return false;
        } catch (e) {
          return true;
        }
      },
    });
    return {written: record, problem: null};
  } catch (e) {
    assertActive();
    if (started) return {written: record, problem: NOT_CONFIRMED};
    const words = writeProblem(e);
    throw words == null ? stopped() : plain(words, 'CARD');
  }
}

// Reads the card back: 'same' (it holds exactly what was written), 'other' (it does not), 'stopped' (the
// user stopped it), or {unread: words}.
export async function checkCard(written, isStopped) {
  const {readWalletBackupFromNfc} = require('../../utils/walletBackup/walletBackupNfc');
  try {
    const ordinal = await readWalletBackupFromNfc({
      // Before the phone waits for the card: a Cancel can come earlier than the NFC call it stops.
      onStatus: status => {
        if (/^Hold/.test(status) && isStopped()) throw new Error('Card check cancelled.');
      },
    });
    return ordinal.toBuffer().equals(written) ? 'same' : 'other';
  } catch (e) {
    if (isNfcCancel(e)) return 'stopped';
    if (/does not contain/i.test(e?.message ?? '')) return 'other';
    return {unread: cardWords(nfcReadError(e))};
  }
}

// The 24 words of the open profile from its unlocked seeds, or null when it was not made from 24 words.
export function phraseOf(seeds) {
  const {isValid24WordBip39Mnemonic} = require('../../utils/walletBackup/walletBackup');
  const phrase = seeds?.[ELECTRUM];
  return isValid24WordBip39Mnemonic(phrase) ? phrase : null;
}

// The card holds one seed. True when the profile has a private seed that a restore from the card would not
// give back (the rule of the cloud backup).
export const cardLosesPrivateSeed = seeds => require('../../utils/cloudBackup/cloudBackup').backupLosesPrivateKey(seeds);
