// What the pay page shows and what the confirm sheet says, from the invoice, the options and what the
// user chose. No React and no network, except loadPayment and prepare.
import BigNumber from 'bignumber.js';
import {formatCurrency} from 'react-native-format-currency';
import store from '../../../store';
import {USD} from '../../../utils/constants/currencies';
import {getCurrency} from '../../../utils/api/channels/verusid/callCreators';
import {getVerusPayInvoicePaymentDestination} from '../../../utils/deeplink/verusPayBurnChangePrice';
import {fiatText} from '../../money/moneyLogic';
import {amountError, normalizeAmount} from '../../money/receiveLogic';
import {rateFor} from '../../logic/balances';
import {requestRef, sharedActivity} from '../../credentials/credentialRequests';
import {signedAtText} from '../../credentials/shareFields';
import {amountText, coinsOf, satsOf, sumText} from '../amounts';
import {whenText} from '../words';
import {assertNotBlocked, invoiceFacts, knownTicker, recipientOf, resultOf} from './invoice';
import {payOptions} from './sources';
import {quotePayment} from './payment';

const NAMES_MAX = 10; // as the old screen

const networkName = async (root, id) => {
  const known = knownTicker(id);
  if (known) return known;
  try {
    return resultOf(await getCurrency(root, id)).fullyqualifiedname;
  } catch (e) {
    return id;
  }
};

function fiatOf(view, ticker, state) {
  if (!view.sats) return null;
  const code = state.settings?.generalWalletSettings?.displayCurrency || USD;
  const coin = (state.coins?.activeCoinsForUser ?? []).find(c => c.currency_id === view.currencyId);
  const rate = coin ? rateFor(state.ledger?.rates, coin.id, code) : null;
  if (rate == null) return null;
  const [, , symbol] = formatCurrency({amount: '0.00', code});
  return `About ${fiatText(symbol || code, coinsOf(view.sats).multipliedBy(rate))}`;
}

export async function loadPayment({view, request}) {
  const state = store.getState();
  assertNotBlocked([view.to], state);
  const facts = await invoiceFacts(view);
  assertNotBlocked([facts.toName], state);
  const [found, networks] = await Promise.all([
    payOptions({view, definition: facts.definition, ticker: facts.ticker, state}),
    view.systems.length > 1 || view.systems[0] !== view.root ? Promise.all(view.systems.slice(0, NAMES_MAX).map(id => networkName(view.root, id))) : [],
  ]);
  return {
    ...facts,
    ...found,
    networks,
    moreNetworks: Math.max(0, view.systems.length - NAMES_MAX),
    fiat: fiatOf(view, facts.ticker, state),
    lastPaid: lastPaidAt(request),
    // {key of what the user chose: {facts, transaction, to} or {error}}: the prepared payments.
    quotes: new Map(),
  };
}

export const optionOf = ({loaded, choice}) => loaded.options.find(o => o.key === choice.source) ?? loaded.options[0];

export const amountProblem = ({view, choice}) => (view.sats ? null : amountError(choice.amount ?? ''));

// What to prepare a payment for, or null while something is missing. key names it.
export function wanted(a) {
  const {view, choice} = a;
  const option = optionOf(a);
  if (amountProblem(a)) return null;
  const sats = option.sats ?? satsOf(normalizeAmount(choice.amount)).toFixed(0);
  const asksRecipient = !view.to && !view.burn;
  const to = asksRecipient ? (choice.to ?? '').trim() : null;
  if (asksRecipient && !to) return null;
  return {option, sats, to, key: [option.key, sats, to ?? ''].join('|')};
}

export const quoteOf = a => {
  const want = a.loaded ? wanted(a) : null;
  return want ? a.loaded.quotes.get(want.key) ?? null : null;
};

// The payment for `want`, ready to sign: {facts, transaction, to}. Throws a plain error.
export async function prepare({view, detail, want}) {
  const state = store.getState();
  const {option} = want;
  let to = {address: view.to, name: null};
  if (view.burn) to = {address: getVerusPayInvoicePaymentDestination(detail.data, state.authentication.activeAccount, option.coin, option.wallet), name: null};
  else if (!view.to) {
    to = await recipientOf(want.to, view.root);
    assertNotBlocked([to.address, to.name], state);
  }
  const quote = await quotePayment({view, option, sats: want.sats, to: to.address, state});
  return {...quote, to};
}

// ---- Words --------------------------------------------------------------------------------------

export const tickerOf = ({loaded, view}, option, names = {}) => id =>
  id === option.coin.currency_id ? option.coin.display_ticker : id === view.currencyId ? loaded.ticker : names[id] ?? knownTicker(id) ?? id;

export const percentText = part => `${new BigNumber(part).multipliedBy(100).toFormat()} %`;

// The payee gets less than the invoice asks for, by more than it allows: {gets, asked}, or null.
export function shortfall({view}, facts) {
  if (!view.sats || facts.gets == null) return null;
  return new BigNumber(facts.gets).isLessThan(new BigNumber(view.sats).multipliedBy(1 - view.slippage)) ? {gets: facts.gets, asked: view.sats} : null;
}

export const payeeOf = ({loaded, view}, quote) => (view.burn ? null : quote?.to.name ?? (view.to ? loaded.toName : quote?.to.address ?? null));

// The rows of the page and of the confirm sheet about what leaves and what it costs.
export function costRows(a, quote) {
  const {loaded, view} = a;
  const option = optionOf(a);
  const {facts} = quote;
  const name = tickerOf(a, option, facts.names);
  const paid = `${amountText(facts.sats)} ${option.coin.display_ticker}`;
  return {
    paid,
    fee: {label: 'Network fee', value: sumText(facts.fees, name)},
    conversion: option.converts
      ? [
          {label: 'You pay', value: paid},
          {label: 'They get', value: facts.gets == null ? `${loaded.ticker}, the amount is not known` : `About ${amountText(facts.gets)} ${loaded.ticker}`},
          option.viaName ? {label: 'Converted through', value: option.viaName} : null,
          {label: 'Conversion fee', value: `${amountText(facts.conversionFee)} ${option.coin.display_ticker}, part of what you pay`},
          view.slippage ? {label: 'The invoice accepts', value: `Up to ${percentText(view.slippage)} less`} : null,
        ].filter(Boolean)
      : [],
    route: option.exportTo
      ? [{label: 'Paid from', value: name(option.network)}, {label: 'Sent on to', value: name(option.exportTo)}]
      : option.network !== view.root
        ? [{label: 'Network', value: name(option.network)}]
        : [],
    total: {label: option.converts ? 'Most it can cost' : 'Total', value: sumText(facts.total, name)},
  };
}

export const expiryText = loaded => (loaded.expires ? `About ${whenText(loaded.expires)}` : null);

// Minutes until the payee has it (ConvertOrCrossChainSendConfirm.js).
export const arrivalOf = option => (option.exportTo ? '20 to 90 minutes' : option.converts ? '2 to 10 minutes' : '1 to 5 minutes');

// The time (ms) this profile last paid the same invoice, from its Activity; null when it did not.
export function lastPaidAt(request) {
  try {
    // The bytes that the sheet has: a GenericRequest, or the older link without its key.
    const bytes = Array.isArray(request.details) ? request.toBuffer() : request.toBuffer(false);
    const ref = `share-${requestRef(bytes.toString('hex'))}-`;
    return sharedActivity().find(e => e.key.startsWith(ref))?.at ?? null;
  } catch (e) {
    return null;
  }
}
export const paidBefore = request => {
  const at = lastPaidAt(request);
  return at == null ? null : signedAtText(Math.floor(at / 1000));
};
