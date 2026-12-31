// What the chain says about a conversion or a transfer to another network. The transaction holds a reserve transfer: what
// is paid, for which coin, to whom. The network collects the transfers of some blocks in an export, and the import that
// spends the export pays the coins. The public servers do not answer getimports, so this file follows the spent outputs:
// transaction, export, import. Three transactions for one that is complete, in three calls for all that are asked together.
import BigNumber from 'bignumber.js';
import {
  GetCurrencyRequest,
  GetIdentityRequest,
  GetRawTransactionRequest,
  RESERVE_TRANSFER_BURN_CHANGE_PRICE,
  RESERVE_TRANSFER_BURN_CHANGE_WEIGHT,
  RESERVE_TRANSFER_CONVERT,
  RESERVE_TRANSFER_CROSS_SYSTEM,
  RESERVE_TRANSFER_PRECONVERT,
  RESERVE_TRANSFER_REFUND,
} from 'verus-typescript-primitives';
import VrpcProvider from '../../../utils/vrpc/vrpcInterface';
import {checkedName, lookupCoin, withLimit} from './core';

export const ARRIVAL = Object.freeze({
  WAITS: 'waits', // on its way: in no block yet, or its import did not come yet
  PAID: 'paid', // the import paid the coins, or a burn is in a block
  UNKNOWN: 'unknown', // in a block; the chain does not say here whether the coins arrived
});

const LIMIT_MS = 45000;
// So deep that no other block can take its place.
const SETTLED = 10;
// A conversion takes some minutes. Later, "on its way" is a guess: the server may not name the spent outputs.
const ON_TIME_S = 60 * 60;

const has = (transfer, flag) => (Number(transfer.flags) & flag.toNumber()) !== 0; // eslint-disable-line no-bitwise
const number = value => new BigNumber(value ?? NaN);
// The server gave the inputs with what they paid. Without them nobody can tell whose payment it is.
const isComplete = tx => (tx.vin ?? []).length > 0 && tx.vin.every(i => (i.addresses ?? i.address) != null && number(i.value).isFinite());
const addressesOf = output => [].concat(output.scriptPubKey?.addresses ?? []);

const kindOf = transfer => {
  if (has(transfer, RESERVE_TRANSFER_REFUND)) return 'other';
  if (has(transfer, RESERVE_TRANSFER_BURN_CHANGE_PRICE) || has(transfer, RESERVE_TRANSFER_BURN_CHANGE_WEIGHT)) return 'burn';
  if (has(transfer, RESERVE_TRANSFER_PRECONVERT)) return 'preconvert';
  if (has(transfer, RESERVE_TRANSFER_CONVERT)) return 'convert';
  return has(transfer, RESERVE_TRANSFER_CROSS_SYSTEM) ? 'send' : 'other';
};

// The one transfer of a transaction, as facts, or null when this wallet cannot tell it as one payment (several transfers,
// another kind, or an output that pays somebody else next to it: a wallet with more possibilities made it).
//   {kind 'convert'|'preconvert'|'send'|'burn', pay {currencyId, amount}, target, via, to, exportTo,
//    fees [{kind 'bridge'|'network', currencyId, amount}], output}
export const transferOf = (tx, systemId) => {
  const outputs = tx?.vout ?? [];
  const transfers = outputs.filter(o => o.scriptPubKey?.reservetransfer);
  if (transfers.length !== 1) return null;
  const [output] = transfers;
  const transfer = output.scriptPubKey.reservetransfer;
  const kind = kindOf(transfer);
  const values = Object.entries(transfer.currencyvalues ?? {}).filter(([, v]) => number(v).isGreaterThan(0));
  const payers = new Set((tx.vin ?? []).flatMap(i => i.addresses ?? i.address ?? []));
  const others = outputs.filter(o => o !== output);
  if (kind === 'other' || values.length !== 1 || !transfer.destination?.address || !payers.size) return null;
  if (!others.every(o => addressesOf(o).length > 0 && addressesOf(o).every(a => payers.has(a)))) return null;
  const [[currencyId, value]] = values;
  const amount = number(value);
  // A conversion here that goes on to Ethereum has no flag for it: its destination names the gateway, with a fee of its own.
  const {gateway} = transfer.destination;
  const exportTo = has(transfer, RESERVE_TRANSFER_CROSS_SYSTEM) ? transfer.exportto ?? transfer.destinationcurrencyid ?? null : gateway ?? null;

  // What left the wallet in the chain's own coin, next to the amount.
  const spent = tx.vin.reduce((sum, i) => sum.plus(number(i.value)), new BigNumber(0));
  const back = others.reduce((sum, o) => sum.plus(number(o.value)), new BigNumber(0));
  let network = spent.minus(back).minus(currencyId === systemId ? amount : 0);
  const fees = [];
  const add = (feeKind, id, fee) => fee.isGreaterThan(0) && fees.push({kind: feeKind, currencyId: id, amount: fee.toFixed()});
  const asked = number(transfer.fees).plus(gateway ? transfer.destination.fees ?? 0 : 0);
  if (asked.isFinite() && transfer.feecurrencyid && (exportTo || transfer.feecurrencyid !== systemId)) {
    add(exportTo ? 'bridge' : 'network', transfer.feecurrencyid, asked);
    if (transfer.feecurrencyid === systemId) network = network.minus(asked);
  }
  if (network.isFinite()) add('network', systemId, network);
  return {
    kind,
    pay: {currencyId, amount: amount.toFixed()},
    target: kind === 'convert' || kind === 'preconvert' ? transfer.destinationcurrencyid : null,
    via: transfer.via ?? null,
    to: transfer.destination.address,
    exportTo,
    fees,
    output: output.n,
  };
};

const confirmed = tx => Number(tx?.confirmations) > 0;

// What the import paid for this transfer: {txid, amount, time}, or null when it paid nothing that fits. amount null: it
// paid more than one amount of this coin to this address, and nothing says which one is for this transfer.
export const paidBy = (tx, {to, target}, systemId) => {
  const amounts = (tx?.vout ?? [])
    .filter(o => addressesOf(o).includes(to) && !o.scriptPubKey.reservetransfer && !o.scriptPubKey.reservedeposit)
    .map(o => number(target === systemId ? o.value : o.scriptPubKey.reserveoutput?.currencyvalues?.[target]))
    .filter(v => v.isGreaterThan(0));
  if (!amounts.length) return null;
  return {txid: tx.txid, amount: amounts.every(a => a.isEqualTo(amounts[0])) ? amounts[0].toFixed() : null, time: tx.blocktime ?? null};
};

// The answers in the order of the requests: a result, or null.
const ask = async (systemId, requests) => {
  if (!requests.length) return [];
  const answers = await withLimit(VrpcProvider.getEndpoint(systemId).requestMany(requests), LIMIT_MS);
  return answers.map(a => (a?.error || a?.result == null ? null : a.result));
};
const readAll = async (systemId, ids, more = []) => {
  const unique = [...new Set(ids.filter(Boolean))];
  const answers = await ask(systemId, [...unique.map(id => new GetRawTransactionRequest(systemId, id, 1)), ...more]);
  return {found: new Map(unique.map((id, i) => [id, answers[i]?.txid === id ? answers[i] : null])), rest: answers.slice(unique.length)};
};

// {[txid]: {transfer, names, arrival, paid, settled, time}} for the transactions that the chain knows. transfer: transferOf.
// names: of currencies that the wallet does not have, and of a VerusID that gets the coins. settled: nothing of it changes
// any more, so nobody asks again; an answer without the inputs never is. unread: a later part got no answer. Throws when the network gives no answer at all.
// named: {[id]: name} known already. own: the addresses of the user.
export const readConversions = async ({systemId, txids, named = {}, own = []}) => {
  const {found} = await readAll(systemId, txids);
  const read = [...found].filter(([, tx]) => tx).map(([txid, tx]) => ({txid, tx, transfer: transferOf(tx, systemId)}));
  const follows = ({tx, transfer}) => (confirmed(tx) && transfer && transfer.kind !== 'burn' && !transfer.exportTo ? tx.vout.find(o => o.n === transfer.output).spentTxId : null);

  const parts = read.map(r => r.transfer).filter(Boolean);
  const currencies = [...new Set(parts.flatMap(t => [t.pay.currencyId, t.target, t.via, t.exportTo]))].filter(id => id && !named[id] && !lookupCoin(id));
  const identities = [...new Set(parts.map(t => t.to))].filter(to => to.startsWith('i') && !own.includes(to) && !named[to]);
  const second = await readAll(systemId, read.map(follows), [...currencies.map(id => new GetCurrencyRequest(systemId, id)), ...identities.map(id => new GetIdentityRequest(systemId, id))]).catch(() => ({found: new Map(), rest: []}));
  const names = {...named};
  currencies.forEach((id, i) => second.rest[i]?.currencyid === id && (names[id] = checkedName(systemId, id, second.rest[i].fullyqualifiedname)));
  identities.forEach((id, i) => {
    const answer = second.rest[currencies.length + i];
    if (answer?.identity?.identityaddress === id) names[id] = checkedName(systemId, id, answer.friendlyname);
  });

  // The output that says that the export is done is spent by its import.
  const importOf = tx => (tx?.vout ?? []).find(o => o.scriptPubKey?.finalizeexport)?.spentTxId;
  const third = await readAll(systemId, [...second.found.values()].map(importOf)).catch(() => ({found: new Map()}));

  return Object.fromEntries(
    read.map(entry => {
      const {txid, tx, transfer} = entry;
      const time = tx.blocktime ?? null;
      const used = [transfer?.pay.currencyId, transfer?.target, transfer?.via, transfer?.exportTo, transfer?.to].filter(id => id && names[id]);
      const result = (arrival, paid = null, settled = false) => [txid, {transfer, names: Object.fromEntries(used.map(id => [id, names[id]])), arrival, paid, settled, time}];
      const unread = () => {
        const [id, facts] = result(ARRIVAL.UNKNOWN);
        return [id, {...facts, unread: true}];
      };
      if (!confirmed(tx)) return result(ARRIVAL.WAITS);
      const complete = isComplete(tx);
      const deep = complete && Number(tx.confirmations) >= SETTLED;
      if (!transfer || transfer.exportTo) return result(ARRIVAL.UNKNOWN, null, deep);
      if (transfer.kind === 'burn') return result(ARRIVAL.PAID, null, deep);
      const waits = transfer.kind === 'preconvert' || Date.now() / 1000 - time < ON_TIME_S ? ARRIVAL.WAITS : ARRIVAL.UNKNOWN;
      const exportId = follows(entry);
      if (!exportId) return result(waits);
      const exported = second.found.get(exportId);
      if (!exported) return unread();
      const importId = importOf(exported);
      if (!importId) return result(waits);
      const imported = third.found.get(importId);
      if (!imported) return unread();
      if (!confirmed(imported)) return result(waits);
      const fits = imported.vout.some(o => o.scriptPubKey?.crosschainimport?.exporttxid === exportId);
      const paid = fits ? paidBy(imported, transfer, systemId) : null;
      return result(paid ? ARRIVAL.PAID : ARRIVAL.UNKNOWN, paid, complete && Number(imported.confirmations) >= SETTLED);
    }),
  );
};
