// Payments that may have been sent: the same one asks first, also after the app was closed or killed. Each payment is on
// the phone before the network gets it, and leaves with a clear result. The list is read from the phone each time, so
// nothing can be asked before it is loaded.
// An entry: {id, payment, target, txid}. payment: which payment is the same (paymentKey). target: the coin that a
// conversion asks for, null for a payment; an entry of an earlier version has none and stands for all of them, because
// conversions go to the own address. txid: null from the private address,
// whose light wallet names a transaction only after the send. No key, no amount, no signed transaction.
import {changeUnclearPaymentsForUser, loadUnclearPaymentsForUser} from '../../../utils/asyncStore/unclearPaymentsStorage';
import {txidText} from '../../money/moneyLogic';

const paymentKey = r => [r.from.channel, r.pay.currencyId, String(r.to.address).toLowerCase()].join('|');
const targetOf = r => (r.mode === 'convert' ? r.receive?.currencyId ?? null : null);
const isSame = (entry, r) => entry.payment === paymentKey(r) && (entry.target === undefined || entry.target === targetOf(r));

// Payments that this run of the app is still sending: their result comes. After a restart none of them has one.
const onTheirWay = new Set();

// One payment on its way. write: before the broadcast; rejects when the phone cannot keep it, and then nothing may be
// sent. end: its result is there; only an unclear one stays.
// asked: the entries that the review asked about (maybeSentBefore). The user sent again on purpose, so a clear "sent" is
// the answer to them. After any other result they stay.
export const unclearEntry = (review, asked) => {
  const {accountHash} = review.session;
  let id = null;
  return {
    write: txid => {
      id = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
      onTheirWay.add(id);
      const entry = {id, payment: paymentKey(review), target: targetOf(review), txid: txid ?? null};
      return changeUnclearPaymentsForUser(accountHash, list => [...list, entry]);
    },
    // A failure leaves an entry that the history settles.
    end: async ({unclear, sent}) => {
      onTheirWay.delete(id);
      const done = new Set([...(unclear || id == null ? [] : [id]), ...(sent ? asked : [])]);
      if (done.size) await changeUnclearPaymentsForUser(accountHash, list => list.filter(entry => !done.has(entry.id))).catch(() => {});
    },
  };
};

// The transactions in a block, from every history that the wallet has loaded: a token transfer that failed is only in the
// history of ETH. One that still waits for its block can drop out, so it settles nothing.
const confirmedIds = state =>
  new Set(
    Object.values(state.ledger?.transactions ?? {})
      .flatMap(coins => Object.values(coins ?? {}))
      .flat(2)
      .filter(tx => tx?.confirmed === true)
      .map(tx => txidText(tx.txid)?.toLowerCase()),
  );

// The entries (their ids) of the same payment that had an unclear result before. An entry leaves here only when the
// history shows its transaction in a block. Rejects when the list does not load: then nobody can say that it is safe.
export const maybeSentBefore = async (review, state) => {
  const {accountHash} = review.session;
  const list = await loadUnclearPaymentsForUser(accountHash);
  if (!list.length) return [];
  const confirmed = confirmedIds(state);
  const settled = new Set(list.filter(entry => entry.txid && confirmed.has(entry.txid.toLowerCase())).map(entry => entry.id));
  if (settled.size) await changeUnclearPaymentsForUser(accountHash, now => now.filter(entry => !settled.has(entry.id))).catch(() => {});
  return list.filter(entry => !settled.has(entry.id) && !onTheirWay.has(entry.id) && isSame(entry, review)).map(entry => entry.id);
};
