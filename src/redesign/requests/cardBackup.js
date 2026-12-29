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
const cardWords = ({title, body}) => `${title}. ${body}`.replace(/\bchip\b/g, 'card');

// started: the write to the card had begun. null: the user stopped it before that.
export function writeProblem(error, started) {
  if (started) {
    return 'The write stopped half way, so this card holds no good backup. Hold the card still and try again. If it fails again, use another card.';
  }
  const known = chipWriteError(error);
  if (!known) return null;
  if (known.noNfc) return 'This phone cannot use NFC.';
  if (/timed out/i.test(error?.message ?? '')) return 'No card found. Hold the card against your phone, then try again.';
  return cardWords(known);
}

// Writes the backup. Resolves to the encrypted bytes on the card. Throws an error with plain words.
export async function writeCard({mnemonic, password, onStage, assertActive}) {
  let started = false;
  try {
    return await writeChipBackup({
      mnemonic,
      password,
      onStage: stage => {
        if (stage === 'writing') started = true;
        onStage(stage);
      },
      cancelled: () => {
        try {
          assertActive();
          return false;
        } catch (e) {
          return true;
        }
      },
    });
  } catch (e) {
    assertActive();
    const words = writeProblem(e, started);
    throw words == null ? stopped() : plain(words, 'CARD');
  }
}

// Reads the card back: 'same' (it holds exactly what was written), 'other' (it does not), 'stopped' (the
// user stopped it), or {unread: words}.
export async function checkCard(written) {
  const {readWalletBackupFromNfc} = require('../../utils/walletBackup/walletBackupNfc');
  try {
    const ordinal = await readWalletBackupFromNfc();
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
