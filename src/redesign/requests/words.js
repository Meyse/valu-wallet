// Shared sentences of the request sheets.
import {nextStepLine, signedAtText} from '../credentials/shareFields';

export {nextStepLine};

const two = n => String(n).padStart(2, '0');
const dayOf = d => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();

// An expiry (Unix seconds) as the user reads it: "Today, 10:12", "Tomorrow, 09:00", else the full date.
// about: the time is an estimate (a block height): "Tomorrow, about 22:52", "2 Jan 2027, about 10:12".
export function whenText(seconds, {now = new Date(), about = false} = {}) {
  const full = signedAtText(seconds);
  if (!full) return null;
  const d = new Date(seconds * 1000);
  const days = Math.round((dayOf(d) - dayOf(now)) / 86400000);
  const clock = `${two(d.getHours())}:${two(d.getMinutes())}`;
  const day = days === 0 ? 'Today' : days === 1 ? 'Tomorrow' : full.slice(0, full.lastIndexOf(','));
  return `${day}, ${about ? 'about ' : ''}${clock}`;
}

// A label inside a sentence of a screen reader: "Signature valid" -> "signature valid". A name or an abbreviation keeps
// its letters: "ID address", "SHA-256", "VerusID", "JSON data".
export const midSentence = text => (/^[A-Z][a-z]*(?![A-Za-z0-9-])/.test(text) ? text.charAt(0).toLowerCase() + text.slice(1) : text);

// "sign in and then pay", "sign in, pay and then change your ID".
export const inOrder = verbs => (verbs.length < 2 ? verbs.join('') : `${verbs.slice(0, -1).join(', ')} and then ${verbs[verbs.length - 1]}`);

// The answer is encrypted: what is in it, not the ID that signs it.
export const ENCRYPTED = 'The content is encrypted, your ID is not';
export const WITH_ID = 'Your ID goes with it';
export const NOTHING_SENT = 'This request gives no address for the answer, so nothing was sent.';

// Where the answer goes, as the value of a row.
export function sentToLine(destination, {encrypted = false} = {}) {
  const more = encrypted ? `. ${ENCRYPTED}` : '';
  if (destination?.kind === 'post') return `Sent to ${destination.host}${more}`;
  if (destination?.kind === 'redirect') return `Valu Wallet opens ${destination.host} with it${more}`;
  return 'Valu Wallet only signs. Nothing is sent.';
}
