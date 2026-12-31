// Amounts: exact decimals (BigNumber), never a float. The text of the keypad, a fiat entry, MAX, and the
// checks of the Amount page and of "You pay".
import BigNumber from 'bignumber.js';
import {coinsToSats} from '../../../utils/math';
import {transparentDustError} from '../../../utils/transactions/transparentDust';
import {currencyIdOf} from './core';
import {COPY, problem, PROBLEM} from './problems';

export const FIAT_DECIMALS = 2;
// Verus, the bridge and Bitcoin types count in units of 0.00000001.
const CHAIN_DECIMALS = 8;
export const MAX_ENTRY_LENGTH = 30;

const plain = value => String(value ?? '').replace(/,/g, '.');

// The places that a send of this coin can carry. Ethereum has the coin's own on its own network; a
// conversion or another network counts in 8 at most, and never more than the coin itself has.
export const amountDecimals = ({coin, isConversion = false, isCrossChain = false}) => {
  const ethereum = ['eth', 'erc20'].includes(coin?.proto);
  const own = coin?.decimals ?? (ethereum ? 18 : CHAIN_DECIMALS);
  return ethereum && !isConversion && !isCrossChain ? own : Math.min(own, CHAIN_DECIMALS);
};

// One key of the app keypad on the shown text. key: '0'-'9', 'decimal' or 'delete'. selection:
// {start, end}, default the end of the text. Returns {value, selection}.
export const editAmount = (value, key, {selection = null, maxDecimals = Infinity, maxLength = MAX_ENTRY_LENGTH} = {}) => {
  const text = String(value ?? '');
  const start = Math.max(0, Math.min(selection?.start ?? text.length, text.length));
  const end = Math.max(start, Math.min(selection?.end ?? start, text.length));
  const same = {value: text, selection: {start, end}};
  if (key === 'delete') {
    const from = start === end ? Math.max(0, start - 1) : start;
    return {value: text.slice(0, from) + text.slice(end), selection: {start: from, end: from}};
  }
  const inserted = key === 'decimal' ? '.' : String(key);
  if (key !== 'decimal' && !/^\d$/.test(inserted)) return same;
  const rest = text.slice(0, start) + text.slice(end);
  if (key === 'decimal' && rest.includes('.')) return same;
  let next = text.slice(0, start) + inserted + text.slice(end);
  let cursor = start + inserted.length;
  const trimmed = next.replace(/^0+(?=\d)/, '');
  cursor = Math.max(0, cursor - (next.length - trimmed.length));
  next = trimmed;
  if (next.startsWith('.')) {
    next = `0${next}`;
    cursor += 1;
  }
  const point = next.indexOf('.');
  if (next.length > maxLength || (point >= 0 && next.length - point - 1 > maxDecimals)) return same;
  return {value: next, selection: {start: cursor, end: cursor}};
};

// Text from the clipboard, as an entry: "1 000,5" gives "1000.5"; null when it is no plain amount, or
// when it can mean two amounts ("1,000").
export const pastedAmount = text => {
  const value = String(text ?? '').trim().replace(/[\s'’]/g, '');
  if (/^\d{1,3}(,\d{3})+$/.test(value)) return null;
  // One comma and no point is a decimal comma; commas before a point are thousands separators.
  const normal = value.includes('.') ? value.replace(/,(?=\d{3})/g, '') : value.replace(/,/g, '.');
  return /^\d{0,20}(\.\d*)?$/.test(normal) && /\d/.test(normal) ? normal : null;
};

// The coin amount of an entry, or NaN. A fiat entry is divided and cut down to the coin's places, never
// rounded up: it can never ask for more than was typed.
export const coinAmount = ({text, fiat = false, rate = null, decimals}) => {
  const entered = new BigNumber(plain(text) || 0);
  if (!entered.isFinite() || entered.isNegative()) return new BigNumber(NaN);
  if (!fiat) return entered.decimalPlaces(decimals, BigNumber.ROUND_DOWN);
  const price = new BigNumber(rate ?? NaN);
  if (!price.isGreaterThan(0)) return new BigNumber(NaN);
  const Exact = BigNumber.clone({DECIMAL_PLACES: decimals, ROUNDING_MODE: BigNumber.ROUND_DOWN});
  return new BigNumber(new Exact(entered.toFixed()).dividedBy(new Exact(price.toFixed())).toFixed());
};

// The bridge fee that this coin itself must pay, or null. exportFee: {currencyId, amount} (fees.js).
const ownExportFee = (coin, exportFee) => (exportFee && exportFee.currencyId === currencyIdOf(coin) ? new BigNumber(exportFee.amount) : null);

// MAX. The network fee stays out of it at the review (the amount is lowered there, "Lowered for fees").
// A bridge fee that the same coin pays is kept back here, because it is known and large.
// {amount, disabled}: disabled while the fee loads or when nothing is left.
export const maximumAmount = ({coin, balance, isConversion = false, isCrossChain = false, exportFee = null, exportFeeLoading = false}) => {
  const fee = ownExportFee(coin, exportFee);
  const places = amountDecimals({coin, isConversion, isCrossChain});
  const left = BigNumber.maximum(0, new BigNumber(balance || 0).minus(fee ?? 0)).decimalPlaces(places, BigNumber.ROUND_DOWN);
  return {amount: left.toFixed(), disabled: exportFeeLoading || !left.isGreaterThan(0), exact: fee != null};
};

// A fiat text has two decimals, so it stands for many coin amounts. When it was made from a coin amount,
// the entry has `kept`: {amount, text}, that exact amount and the text that stands for it. It counts for as
// long as the field shows that text; the first edit ends it.
const fiatEntry = (amount, text) => ({text, fiat: true, kept: {amount: new BigNumber(amount).toFixed(), text}});
const keptAmount = ({text, fiat, kept}) => (fiat && kept && kept.text === text ? new BigNumber(kept.amount) : null);

// What MAX writes in the field: {text, fiat, kept}. With a fee kept back the field goes to the coin,
// because a rounded fiat amount could spend that fee.
export const maximumEntry = ({maximum, fiat, rate}) =>
  fiat && rate != null && !maximum.exact
    ? fiatEntry(maximum.amount, new BigNumber(maximum.amount).multipliedBy(rate).decimalPlaces(FIAT_DECIMALS, BigNumber.ROUND_DOWN).toFixed(FIAT_DECIMALS))
    : {text: maximum.amount, fiat: false};

// The other unit of the same entry: {text, fiat, kept}. null without a price. kept: of the entry before.
export const switchUnit = ({text, fiat, rate, decimals, kept = null}) => {
  if (rate == null) return null;
  const amount = keptAmount({text, fiat, kept}) ?? coinAmount({text, fiat, rate, decimals});
  if (!amount.isFinite() || amount.isZero()) return {text: '', fiat: !fiat};
  if (fiat) return {text: amount.toFixed(), fiat: false};
  return fiatEntry(amount, amount.multipliedBy(rate).decimalPlaces(FIAT_DECIMALS, BigNumber.ROUND_HALF_UP).toFixed());
};

// The check of an entry. Money without a price waits: its digits are no coins, and an amount that was exact a moment ago
// has no value to compare it with. Returns:
//   amount   the exact coin amount as text ("" while there is none): this is what a review gets
//   sats     the same in units of 0.00000001, for the coins that count so
//   valid    the page can go on
//   problem  {kind, message}, or null. An empty or zero entry is not finished, so it has no problem.
// balance: what can be spent now. held: with what an unconfirmed transaction still holds (balances.js withSpendable).
// kept: of switchUnit or maximumEntry. While the field shows its text, its amount is the entry.
export const checkAmount = ({kept = null, ...entry}) => {
  if (entry.fiat && entry.rate == null && (kept?.text === entry.text || new BigNumber(plain(entry.text) || 0).isGreaterThan(0))) {
    const ticker = entry.coin?.display_ticker;
    return {amount: '', sats: null, valid: false, problem: problem(PROBLEM.AMOUNT, `The price of ${ticker} is not available now. Enter the amount in ${ticker}, or wait for the price.`)};
  }
  const exact = keptAmount({text: entry.text, fiat: entry.fiat, kept});
  if (!exact) return checkEntry(entry);
  // Another route can count in fewer places: cut, never rounded up.
  const decimals = amountDecimals(entry);
  return checkEntry({...entry, text: exact.decimalPlaces(decimals, BigNumber.ROUND_DOWN).toFixed(), fiat: false});
};

const checkEntry = ({coin, channel, text, fiat = false, rate = null, balance, held = null, isConversion = false, isCrossChain = false, exportFee = null, exportFeeLoading = false, ticker = coin?.display_ticker}) => {
  const decimals = amountDecimals({coin, isConversion, isCrossChain});
  const entered = new BigNumber(plain(text) || 0);
  const amount = coinAmount({text, fiat, rate, decimals});
  const known = amount.isFinite() && amount.isGreaterThan(0);
  const result = (issue, valid = false) => ({
    amount: known ? amount.toFixed() : '',
    sats: known ? coinsToSats(amount).decimalPlaces(0, BigNumber.ROUND_DOWN).toFixed() : null,
    valid,
    problem: issue,
  });
  const issue = message => result(problem(PROBLEM.AMOUNT, message));

  if (!plain(text)) return result(null);
  if (!entered.isFinite() || entered.isNegative()) return issue('Enter a valid amount.');
  const places = fiat ? FIAT_DECIMALS : decimals;
  if (entered.decimalPlaces() > places) return issue(`Use no more than ${places} decimal places.`);
  if (entered.isZero()) return result(null);
  // A fiat amount below the smallest unit of the coin.
  if (!known) return issue('Enter a valid amount.');
  if (!isConversion && !isCrossChain) {
    const dust = transparentDustError(coin, channel, amount);
    if (dust) return issue(dust);
  }
  if (amount.isGreaterThan(balance || 0) && held != null && amount.isLessThanOrEqualTo(held)) return result(problem(PROBLEM.UNCONFIRMED, isConversion ? COPY.waitsToConvert : COPY.waits, {short: 'Your last transaction is not confirmed yet.'}));
  if (amount.isGreaterThan(balance || 0)) return result(problem(PROBLEM.FUNDS, 'The amount exceeds this address’s spendable balance.', {short: `Not enough ${ticker}.`}));
  const fee = ownExportFee(coin, exportFee);
  if (fee && amount.plus(fee).isGreaterThan(balance || 0)) {
    return result(problem(PROBLEM.FEE_FUNDS, `Not enough ${ticker} for the bridge fee (about ${shortFee(fee)} ${ticker}).`));
  }
  return result(null, !exportFeeLoading);
};

const shortFee = fee => (fee.isLessThan(0.01) ? fee.decimalPlaces(8, BigNumber.ROUND_UP) : fee.decimalPlaces(2, BigNumber.ROUND_UP)).toFixed();

// "1,000.5": an exact amount for the screen, no trailing zeros.
export const amountText = value => new BigNumber(value ?? 0).toFormat();

// An estimated amount as it shows: four decimals from 1 up, eight below. More digits of an estimate say nothing.
export const shownEstimate = value => {
  const amount = new BigNumber(value ?? NaN);
  return amount.isFinite() ? amount.decimalPlaces(amount.isGreaterThanOrEqualTo(1) ? 4 : 8, BigNumber.ROUND_DOWN) : null;
};
export const estimateText = value => shownEstimate(value)?.toFormat() ?? null;
