// A conversion, or a transfer to another network, in the history of a coin. The list of the network names only the change,
// so such a row looked like a payment to the user. The row says what it is, from the chain, or until that answers from what
// the phone kept at Confirm (transfer/engine/conversions.js). What neither knows is not said.
import BigNumber from 'bignumber.js';
import {ARRIVAL, conversionFee, currencyDisplay, networkFacts, ADDRESS_TYPE} from '../transfer/engine';
import {sentTransaction} from '../transfer/sentTransaction';
import {ownTitle} from '../transfer/words';
import {addressStart, txDateTime} from './moneyLogic';

const upperFirst = text => text[0].toUpperCase() + text.slice(1);
const isEthereum = address => /^0x/i.test(address);

// The facts of the chain in the shape of a review (engine/review.js), with what only the phone knows: the estimate, the
// amount that was typed, and the fees as Review named them.
const reviewOf = ({transfer, names, arrival, paid}, receipt, {coin, place, own}) => {
  const {kind, pay, target, via, to, exportTo, fees} = transfer;
  const show = id => ({currencyId: id, ...currencyDisplay(id, names[id])});
  const amount = value => ({amount: value, amountText: new BigNumber(value).toFormat()});
  const converts = kind === 'convert' || kind === 'preconvert';
  const paying = show(pay.currencyId);
  const estimate = receipt?.receive?.currencyId === target && arrival !== ARRIVAL.PAID ? receipt.receive.amountText : null;
  const mine = own.find(o => o.address === to);
  const route = {addressType: isEthereum(to) ? ADDRESS_TYPE.ETHEREUM : ADDRESS_TYPE.VERUS, exportTo, exportToName: names[exportTo]};
  const {networkId, networkName} = networkFacts({coin, channel: place.channel}, route);
  return {
    kind,
    mode: converts ? 'convert' : 'send',
    pay: {...paying, ...amount(pay.amount), enteredText: receipt?.pay.enteredText ?? null},
    receive: converts ? {...show(target), atLaunch: kind === 'preconvert' && !paid, amountText: paid?.amount ? amount(paid.amount).amountText : estimate} : null,
    from: receipt?.from ?? {address: place.address, kind: place.kind === 'transparent' ? 'address' : place.kind, title: place.title},
    to: {
      address: to,
      name: mine ? mine.name ?? (to === place.address ? null : ownTitle(mine, own)) : receipt?.to.address === to ? receipt.to.name : names[to] ?? null,
      own: mine != null,
      self: false,
    },
    network: {crossChain: exportTo != null, to: {id: networkId, name: networkName}},
    route: converts ? {via, name: via ? show(via).ticker : null} : null,
    fees: receipt?.fees ?? [
      ...(kind === 'convert' ? [{kind: 'conversion', ...paying, amount: conversionFee(pay.amount, {via}).toFixed(), takenFromAmount: true}] : []),
      ...fees.map(f => ({...show(f.currencyId), ...f})),
    ],
    arrives: arrival === ARRIVAL.WAITS && !exportTo ? receipt?.arrives ?? null : null,
    memo: null,
  };
};

const notes = {
  waits: 'The coins are on their way.',
  unknown: 'This transaction is in a block. The wallet could not check whether the coins arrived.',
  unread: 'A conversion, or a transfer to another network. Its details are not loaded yet.',
  several: 'This amount arrived together with another conversion, so the wallet cannot tell how much of it is from this one.',
};

// row: of coinTransactions. record: of getConversions, or undefined. coin: of this page. own: ownAddresses. labelOf: the
// name in the address book, or null. Any other row comes back as it is.
// sub: the line of the list under the title ("To DAI for Bob"). spoken: both as one sentence, for a screen reader.
export const conversionRow = (row, record, {coin, own, labelOf, hidden}) => {
  if (row.kind !== 'sent' || !(row.transfer || record)) return row;
  const chain = record?.chain ?? null;
  const receipt = record?.receipt ?? null;
  const arrival = row.pending ? ARRIVAL.WAITS : chain?.arrival ?? ARRIVAL.UNKNOWN;
  const status = {[ARRIVAL.WAITS]: 'pending', [ARRIVAL.PAID]: 'confirmed', [ARRIVAL.UNKNOWN]: 'block'}[arrival];
  const base = {...row, transfer: true, status, pending: status === 'pending'};
  const review = chain?.transfer ? reviewOf({...chain, arrival}, receipt, {coin, place: row.place, own}) : receipt;
  if (!review) return {...base, title: 'Conversion or transfer', to: [], note: chain ? notes.unknown : notes.unread};

  const {kind, pay, receive, to, network, route} = review;
  const label = labelOf(to.address, to.name);
  const who = to.own ? null : label ?? to.name ?? addressStart(to.address);
  const converts = review.mode === 'convert';
  const paid = arrival === ARRIVAL.PAID ? chain.paid : null;
  const sheet = sentTransaction({review, txid: row.txid, label, hidden});
  const via = route?.via ? ` via ${route.name}` : '';
  const gets = !converts || receive.atLaunch ? null : paid?.amount ? `${to.own ? '+' : ''}${receive.amountText} ${receive.ticker}${via}` : sheet.gets ?? `${receive.ticker}${via}`;
  const title = kind === 'burn' ? 'Burned' : converts ? 'Conversion' : 'Sent';
  const goal = converts ? receive.ticker : network.to.name;
  const goes = kind === 'burn' ? null : `to ${goal}${who ? ` for ${who}` : ''}`;
  const elsewhere = network.crossChain ? `In a block. This wallet cannot see when the coins arrive on ${network.to.name}.` : null;
  const note =
    status === 'confirmed' ? (paid && !paid.amount ? notes.several : null) : status === 'block' ? elsewhere ?? notes.unknown : converts && !receive.amountText && !receive.atLaunch ? notes.waits : sheet.note;
  const facts = [...sheet.facts, paid?.time ? {id: 'arrived', label: 'Arrived', value: txDateTime(paid.time)} : null].filter(Boolean);
  const shown = {...sheet, ...base, title, sub: goes && upperFirst(goes), spoken: goes ? `${title} ${goes}` : title, label: sheet.label, amountText: sheet.amountText, amount: row.amount, place: {...row.place, title: sheet.place.title}, from: [], to: sheet.to, facts, fees: sheet.fees, gets, note};
  if (pay.currencyId === (coin.currency_id ?? coin.id)) return shown;

  // Another coin was converted or sent: this coin paid only the network fee.
  const text = value => (hidden ? '***' : value);
  const first = [
    {id: 'paid', label: sheet.label, value: text(`${pay.amountText} ${pay.ticker}`)},
    gets ? {id: 'receive', label: to.own ? 'You receive' : 'Recipient gets', value: text(gets.replace(/\+/, ''))} : null,
  ].filter(Boolean);
  const reason = [`${converts ? 'Conversion' : kind === 'burn' ? 'Burn' : 'Transfer'} of ${pay.ticker}`, goes].filter(Boolean).join(' ');
  return {...shown, title: 'Network fee', sub: reason, spoken: `Network fee, ${reason}`, label: 'Network fee', amountText: null, gets: null, facts: [...first, ...facts], fees: sheet.fees.filter(f => !f.id.startsWith('fee-network'))};
};
