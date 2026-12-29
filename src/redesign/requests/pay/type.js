// The words and the answer of the pay type (types/pay.js, which loads this file when an invoice opens).
import store from '../../../store';
import {withTimeLimit} from '../../credentials/credentialRequests';
import {expireCoinData} from '../../../actions/actionCreators';
import {API_GET_BALANCES, API_GET_FIATPRICE, API_GET_TRANSACTIONS} from '../../../utils/constants/intervalConstants';
import {amountText} from '../amounts';
import {askedText, assertInvoiceOpen, assertNotBlocked, chainHeight, chainHeightNow, viewOf} from './invoice';
import {notSent, transactionsIn} from '../signedBatch';
import {changeOf, reviewAgain, sendPayment} from './payment';
import {PayPage, PayWithPage} from './PayPage';
import {arrivalOf, costRows, lastPaidAt, loadPayment, optionOf, paidBefore, payeeOf, prepare, quoteOf, shortfall, wanted} from './review';

const refreshCoin = id => {
  try {
    for (const what of [API_GET_FIATPRICE, API_GET_TRANSACTIONS, API_GET_BALANCES]) store.dispatch(expireCoinData(id, what));
  } catch (e) {
    // The payment is out: Home reads the balance again later.
  }
};

export default {
  read: ({detail}) => viewOf(detail.data),
  load: loadPayment,

  topic: ({view}) => (view.burn ? 'Burn' : 'Payment'),
  summary: ({view, requester}) => {
    const who = requester.signature === 'valid' ? `${requester.name} asks you` : 'This link asks you';
    return view.burn ? `${who} to burn an amount.` : `${who} to pay this invoice.`;
  },
  step: ({view, loaded}) => ({
    icon: 'rowCoin',
    label: view.burn ? 'Burn' : 'Pay',
    value: view.sats ? (loaded ? `${amountText(view.sats)} ${loaded.ticker}` : askedText(view) ?? 'An invoice') : 'You choose the amount',
    sub: 'You confirm it on its own page',
  }),
  Page: PayPage,
  DetailPage: PayWithPage,
  button: a => {
    const quote = quoteOf(a);
    return {label: 'Continue', disabled: !quote || !!quote.error, loading: !quote && !!wanted(a)};
  },
  confirm: a => {
    const {view, request} = a;
    const quote = quoteOf(a);
    const cost = costRows(a, quote);
    const verb = view.burn ? 'Burn' : 'Pay';
    const less = shortfall(a, quote.facts);
    const again = paidBefore(request);
    const payee = payeeOf(a, quote);
    return {
      title: `${verb} ${cost.paid}?`,
      body: again ? `You paid this request before, on ${again}. This pays it again.` : undefined,
      facts: [payee ? {label: 'Paid to', value: payee, sub: quote.to.address !== payee ? quote.to.address : null} : null, ...cost.conversion.slice(1, 2), view.tag ? {label: 'Payment tag', value: view.tag.name ?? view.tag.address} : null, cost.fee, cost.total].filter(Boolean),
      note: view.burn ? 'The amount is gone for good. You cannot undo it.' : less ? 'They get less than the invoice asks for. You cannot undo a payment.' : 'You cannot undo a payment.',
      button: `${verb} ${cost.paid}`,
      warning: view.burn || !!less || !!again,
    };
  },

  answer: async a => {
    const {request, view, detail, loaded, assertActive, assertInTime, broadcast, resumed, sessionScope} = a;
    let fresh = null;
    let words = null;
    const option = resumed ? null : optionOf(a);
    if (!resumed) {
      // At the tap: the invoice is still open, and the payment made now is the one the user confirmed.
      const shown = quoteOf(a);
      assertInvoiceOpen(view, await withTimeLimit(chainHeight(view.root)));
      assertActive();
      try {
        fresh = await withTimeLimit(prepare({view, detail, want: wanted(a)}));
      } catch (e) {
        throw Object.assign(e, {reload: true});
      }
      assertActive();
      const change = changeOf(shown.facts, fresh.facts) ?? (shortfall(a, fresh.facts) && !shortfall(a, shown.facts) ? 'The price changed. Check the payment again.' : null);
      if (change) throw reviewAgain(change);
      assertNotBlocked([fresh.to.address], store.getState());
      words = {paid: costRows(a, shown).paid, to: payeeOf(a, shown), arrives: arrivalOf(option), burn: view.burn};
    }
    // Right before the handover: the invoice, and the sign-in next to it, whose reply must still go out. Also for a
    // payment of an earlier look: its mark does not prove that it left the phone. It is looked up first, and one that
    // the network has goes on; the other stays open until it can never confirm.
    const assertOpen = async () => {
      assertInvoiceOpen(view, await withTimeLimit(chainHeightNow(view.root)));
      assertInTime();
    };
    const sent = await broadcast(({kept = null, keep}) => {
      // Another sheet of an invoice that can be paid again paid it while this one was open. Read here: the
      // step is reserved now, so no other sheet can pay between this and the send.
      if (!kept && lastPaidAt(request) !== loaded.lastPaid) throw notSent('You paid this request a moment ago. Look at it again.', {reload: true});
      return sendPayment({option, transaction: fresh?.transaction, words, account: sessionScope.accountHash, assertActive, assertOpen, kept, keep});
    });
    if (option) refreshCoin(option.coin.id);
    return {details: [], value: sent};
  },
  unfinished: ({words}) => ({
    title: words.burn ? 'Burn not confirmed' : 'Payment not confirmed',
    text: `The network did not say if ${words.paid} went out. Try again: Valu Wallet looks for that payment first, and never pays a second time.`,
  }),

  transactions: value => transactionsIn(value),

  result: ({value, requester}) => {
    const {paid, to, arrives, burn} = value.words;
    const from = requester?.signature === 'valid' ? ' The request was from:' : '';
    return burn
      ? {title: 'Burn sent', icon: 'send48', body: `You burned ${paid}. The network confirms it in ${arrives}.${from}`}
      : {title: 'Payment sent', icon: 'send48', body: `You paid ${paid}${to ? ` to ${to}` : ''}. It arrives in ${arrives}.${from}`};
  },
  doneLine: ({value: {words}}) => `${words.burn ? `You burned ${words.paid}. The network confirms it` : `You paid ${words.paid}${words.to ? ` to ${words.to}` : ''}. It arrives`} in ${words.arrives}`,
  homeLine: ({view}) => `Asks you to ${view.burn ? 'burn' : 'pay'} ${askedText(view) ?? 'an invoice'}`,
  activityLine: ({value}) => (value.words.burn ? `You burned ${value.words.paid}` : `You paid ${value.words.paid}${value.words.to ? ` to ${value.words.to}` : ''}`),
};
