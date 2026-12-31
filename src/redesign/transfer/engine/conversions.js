// The conversions, and the transfers to another network, of the open profile: what Review showed (kept before the network
// gets the payment) and what the chain says later. One record per transaction:
//   {at, receipt, coin}
//   at       when the phone made the record, in ms
//   receipt  the parts of the review that the transaction sheet shows (DoneHost.js sentTransaction), or null
//   coin     {currencyId, systemId, address, sent}: a coin that arrives at an own address and is not in the wallet yet
//            (convertedCoin.js). sent: the network has the payment
// No key and no signed transaction. The records are a help, never a check: a failed read or write stops nothing.
import {changeConversionsForUser, loadConversionsForUser} from '../../../utils/asyncStore/conversionsStorage';
import {channelSystem, isVerusChannel} from './core';

// More than this is read from the chain again when the user looks at it.
const KEEP = 200;

const NONE = Object.freeze({});
let open = {accountHash: null, records: NONE};
const listeners = new Set();
export const subscribeConversions = listener => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};
// {[txid]: record} of a profile; empty until openConversions has read them.
export const getConversions = accountHash => (accountHash != null && open.accountHash === accountHash ? open.records : NONE);
const publish = (accountHash, records) => {
  open = {accountHash, records};
  listeners.forEach(l => l());
};

const newest = records => {
  const all = Object.entries(records);
  return all.length <= KEEP ? records : Object.fromEntries(all.sort(([, a], [, b]) => b.at - a.at).slice(0, KEEP));
};

// Never rejects. change: records => records (the same object: nothing changed).
export const changeConversions = async (accountHash, change) => {
  if (open.accountHash === accountHash) {
    const next = change(open.records);
    if (next !== open.records) publish(accountHash, next);
  }
  await changeConversionsForUser(accountHash, before => {
    const after = change(before);
    return after === before ? before : newest(after);
  }).catch(() => {});
};

export const openConversions = async accountHash => {
  if (accountHash == null || open.accountHash === accountHash) return;
  const records = await loadConversionsForUser(accountHash).catch(() => NONE);
  if (open.accountHash !== accountHash) publish(accountHash, records);
};

export const hasCoin = (state, currencyId, coinId = currencyId) => (state.coins?.activeCoinsForUser ?? []).some(coin => coin.id === coinId || coin.currency_id === currencyId);

// What the review showed, for the sheet of the history. session and notices stay out.
const receiptOf = ({kind, mode, pay, receive, from, to, network, route, fees, arrives}) => ({kind, mode, pay, receive, from, to, network, route, fees, arrives});
const isKept = ({kind, mode, network, from}) => isVerusChannel(from.channel) && kind !== 'burn' && (mode === 'convert' || network.crossChain);

// A conversion to an own address on this chain, of a coin that is not in the wallet.
export const shouldAddCoin = ({review, state}) => {
  const {receive, to, network, from} = review;
  if (review.kind !== 'convert' || !receive || !to.own || network.crossChain || !isVerusChannel(from.channel)) return false;
  return !hasCoin(state, receive.currencyId, receive.coinId);
};

// Before the broadcast, and once more when the network has it (sent).
export const keepConversion = async (review, txid, {sent = false, state}) => {
  if (!txid || !isKept(review)) return;
  const coin = shouldAddCoin({review, state}) ? {currencyId: review.receive.currencyId, systemId: channelSystem(review.from.channel), address: review.to.address, sent} : null;
  await changeConversions(review.session.accountHash, all => {
    const before = all[txid];
    return {...all, [txid]: before?.receipt ? {...before, coin: before.coin && {...before.coin, sent: before.coin.sent || sent}} : {at: Date.now(), ...before, receipt: receiptOf(review), coin}};
  });
};
// It was not sent.
export const dropConversion = (review, txid) =>
  changeConversions(review.session.accountHash, all => {
    if (!all[txid]) return all;
    const {[txid]: gone, ...others} = all;
    return others;
  });
export const coinCameIn = (accountHash, txids) =>
  changeConversions(accountHash, all => {
    const known = txids.filter(txid => all[txid]?.coin);
    return known.length ? {...all, ...Object.fromEntries(known.map(txid => [txid, {...all[txid], coin: null}]))} : all;
  });
