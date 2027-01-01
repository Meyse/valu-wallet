// The conversions, and the transfers to another network, of the open profile: what Review showed (kept before the network
// gets the payment) and what the chain says later. One record per transaction:
//   {at, receipt, chain, coin}
//   at       when the phone made the record, in ms
//   receipt  the parts of the review that the transaction sheet shows (DoneHost.js sentTransaction), or null
//   chain    what the chain says (conversionChain.js readConversions), or absent. The chain is right where the two differ
//   coin     {currencyId, systemId, address, sent}: a coin that arrives at an own address and is not in the wallet yet
//            (convertedCoin.js). sent: the network has the payment
// No key and no signed transaction. The records are a help, never a check: a failed read or write stops nothing.
import {changeConversionsForUser, loadConversionsForUser} from '../../../utils/asyncStore/conversionsStorage';
import {ADDRESS_TYPE} from './addressType';
import {ownAddresses} from './assets';
import {ARRIVAL, readConversions} from './conversionChain';
import {channelSystem, isVerusChannel} from './core';
import {openSession, sessionIsOpen} from './session';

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

// ---------- what the chain says ----------

const AGAIN_MS = 30000;
const TOGETHER = 5;
const readAt = new Map();
// A conversion on its way is read again while its page is open, an older one less and less often, a settled one never.
const isDue = (accountHash, txid, chain) => {
  if (chain?.settled) return false;
  const pause = chain?.time ? Math.max(AGAIN_MS, (Date.now() - chain.time * 1000) / 10) : AGAIN_MS;
  return !(Math.abs(Date.now() - (readAt.get(`${accountHash}|${txid}`) ?? 0)) < pause);
};

// The record with the news. A coin that came to an own address and that the wallet does not have joins it, once: also on
// a phone that did not make the conversion. The receipt of a conversion before a launch has no coin to add: that one
// joins when the launch has paid.
const withChain = (record, {unread, ...chain}, systemId, own, state) => {
  // An answer with less than what is known already.
  if (record?.chain && (unread || (record.chain.transfer && !chain.transfer))) return record;
  const next = {at: chain.time ? chain.time * 1000 : Date.now(), receipt: null, ...record, chain};
  if (chain.arrival !== ARRIVAL.PAID) return next;
  const {kind, target, to} = chain.transfer;
  const launched = kind === 'preconvert' && record?.chain?.arrival !== ARRIVAL.PAID;
  if (!launched && (record?.coin !== undefined || record?.receipt)) return next;
  const missing = (kind === 'convert' || launched) && own.includes(to) && !hasCoin(state, target);
  return {...next, coin: missing ? {currencyId: target, systemId, address: to, sent: Boolean(record?.receipt)} : null};
};

// Reads the rows that the user sees: [{txid, systemId}], some at a time: a server that takes no batch gets one request after
// the other, so the first rows are ready first and the other reads of the wallet come in between. Without a connection the records stay
// as they are. The rows belong to the session that asks: after a switch nothing of them is asked or kept. Never throws.
let reading = Promise.resolve();
export const followConversions = ({rows, getState}) => {
  const session = openSession(getState());
  const isOpen = () => sessionIsOpen(getState(), session);
  reading = reading
    .then(async () => {
      if (!isOpen()) return;
      const {accountHash} = session;
      await openConversions(accountHash);
      const chainOf = txid => getConversions(accountHash)[txid]?.chain;
      const due = rows.filter(({txid}) => isDue(accountHash, txid, chainOf(txid)));
      while (due.length && isOpen()) {
        const [{systemId}] = due;
        const txids = due.filter(r => r.systemId === systemId).slice(0, TOGETHER).map(r => r.txid);
        txids.forEach(txid => due.splice(due.findIndex(r => r.txid === txid), 1));
        txids.forEach(txid => readAt.set(`${accountHash}|${txid}`, Date.now()));
        const own = ownAddresses(getState(), {addressType: ADDRESS_TYPE.VERUS}).map(o => o.address);
        const named = Object.assign({}, ...Object.values(getConversions(accountHash)).map(record => record.chain?.names));
        const found = await readConversions({systemId, txids, named, own}).catch(() => null);
        if (!found) return;
        if (!isOpen()) return;
        const state = getState();
        await changeConversions(accountHash, all => {
          const news = Object.entries(found)
            .map(([txid, chain]) => [txid, withChain(all[txid], chain, systemId, own, state)])
            .filter(([txid, record]) => JSON.stringify(record) !== JSON.stringify(all[txid]));
          return news.length ? {...all, ...Object.fromEntries(news)} : all;
        });
      }
    })
    .catch(() => {});
  return reading;
};
