// Paste of a recovery phrase or a private key on the import screens (Max, 2026-12-17).
// Same clipboard API as the rest of the app (SendWizardRecipient, AddressBook, ShowSecret).
import {Clipboard} from 'react-native';
import {copyToClipboard} from '../../../utils/clipboard/clipboard';

// The text on the clipboard, or '' when it cannot be read. iOS 16 and later asks "Allow Paste" first.
export async function readClipboard() {
  try {
    return (await Clipboard.getString()) ?? '';
  } catch (e) {
    return '';
  }
}

// A secret does not stay on the clipboard (DESIGN.md, Copy button): once a pasted phrase or key is
// taken, the clipboard is emptied. A best effort: nothing to report when it fails.
export function clearPastedSecret() {
  try {
    copyToClipboard('');
  } catch (e) {
    // Nothing to report.
  }
}
