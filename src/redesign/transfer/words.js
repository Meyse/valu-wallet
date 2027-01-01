// Words and names that more than one page of Send and Convert shows.
import BigNumber from 'bignumber.js';
import {Platform} from 'react-native';
import {breakableId, ZWSP} from '../credentials/breakableId';
import {amountText, shortAddress} from './engine';
import {HIDDEN} from './ui';

// A VerusID in large text (iOS): it wraps before its last part, and a last part that is too long for a line keeps at
// least its last letters with the "@".
export const wrapName = name => (Platform.OS === 'ios' ? breakableId(name).replace(new RegExp(`([^.${ZWSP}]{9})([^.${ZWSP}]{3}@)$`), `$1${ZWSP}$2`) : name);

// The sign in front of an estimate. Android: no line break after it. With one, Android now and then finds that a number
// that is too long for its line fits on it, does not shrink it, and its last digits are cut.
export const ABOUT = Platform.OS === 'android' ? '≈\u00A0' : '≈ ';

// The plain address of a coin is "Main address"; a VerusID and the private one have their own names.
export const sourceTitle = source => (source?.kind === 'address' ? 'Main address' : source?.title ?? '');
export const sourceSub = (source, sources = []) =>
  [
    source.state === 'syncing' ? `Syncing ${Math.floor(source.syncPercent)}%` : source.kind === 'address' && source.address ? shortAddress(source.address) : null,
    new Set(sources.map(s => s.chain?.id)).size > 1 ? `on ${source.chain.name}` : null,
  ]
    .filter(Boolean)
    .join(' ');
const isEthereum = own => /^0x/i.test(own.address);
// "Main address", or the address itself when more of that kind have no name.
export const ownTitle = (own, all = []) => (!own ? null : own.name ?? (all.filter(o => !o.name && isEthereum(o) === isEthereum(own)).length > 1 ? shortAddress(own.address) : 'Main address'));

// The user's own name for an address or a VerusID, from the address book: labelOf(address, name), or null.
export const bookLabel = book => (...values) => {
  const wanted = values.filter(Boolean).map(v => String(v).toLowerCase());
  return (book ?? []).find(e => wanted.includes(String(e.address ?? '').trim().toLowerCase()))?.label ?? null;
};

export const coinText = (amount, ticker, hidden = false) => `${hidden ? HIDDEN : amountText(amount)} ${ticker}`;
// A fee has up to 18 decimals. Eight show, rounded up: it never costs more than the text says.
export const feeAmount = amount => amountText(new BigNumber(amount).decimalPlaces(8, BigNumber.ROUND_UP));
// "0.0001 VRSC, less than $0.01". A fee that can cost more than it probably will (Ethereum) has both, each on a line:
// "about 0.0002 ETH, $0.54", "at most 0.0004 ETH, $1.08". The higher one is signed.
const priced = (words, amount, ticker, fiatText) => [`${words}${feeAmount(amount)} ${ticker}`, fiatText].filter(Boolean).join(', ');
export const feeText = fee =>
  fee.maximum != null && !new BigNumber(fee.maximum).isEqualTo(fee.amount)
    ? `${priced('about ', fee.amount, fee.ticker, fee.fiatText)}\n${priced('at most ', fee.maximum, fee.ticker, fee.maximumFiatText)}`
    : priced(fee.upTo ? 'up to ' : '', fee.amount, fee.ticker, fee.fiatText);
export const networkTime = network => (network.sameNetwork ? (network.isConversion ? '2-10 min' : '1-5 min') : '1-3 hours');

const CHANGED = {amount: 'amount', from: 'address that pays', to: 'recipient', network: 'network', route: 'route', fee: 'fee', receive: 'amount you receive'};
// What changed while Review was open: nothing was sent, the new values show.
export const changedText = (changes, verb) => {
  const names = changes.map(c => CHANGED[c]).filter(Boolean);
  if (!names.length) return `Read the notice below before you ${verb}.`;
  const list = names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
  return `The ${list} changed. Nothing was sent. Check the new ${names.length === 1 ? 'value' : 'values'} before you ${verb}.`;
};

// A problem as the screen says it: with balances hidden, without how much there is.
export const problemText = (problem, hidden = false) => (hidden && problem.masked) || problem.message;

// The same where there is little room: large text, or a short phone.
export const briefText = (problem, brief) => (brief && problem?.short) || problem?.message;

// Another session of this app still ends its send. This page cannot see that one.
export const BUSY_TEXT = 'An earlier payment is still being sent, so this one was not sent. Try again in a few minutes.';
// The words of a payment, for a conversion.
export const forKind = (text, converts) => (converts ? text.replace('another send', 'another conversion').replace('before you send again', 'before you convert again') : text);
// The session ended while its payment was on the way to the network: its result shows nowhere.
export const LOST_TEXT = 'The wallet was locked or another profile was opened while this payment was being sent. It may have been sent. Check your transaction history before you send again.';
// Next to an approval that went out, "Nothing was sent" is not true.
export const withoutNothingSent = text => text.replace(/\s*Nothing was sent\./g, '');

export const NOT_CONFIRMED = {
  session: 'The wallet was locked or another profile was opened. Nothing was sent.',
  busy: 'Another confirmation is open. Nothing was sent.',
  lockout: 'Too many wrong tries. Unlock your phone with its passcode, then try again. Nothing was sent.',
  missing: 'This phone can no longer open this profile with its lock. Nothing was sent.',
  'no-lock': 'This phone has no screen lock any more. Turn it on, then try again. Nothing was sent.',
  error: 'Could not check that it is you. Nothing was sent. Try again.',
};
