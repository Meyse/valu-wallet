// Sends the signed transactions of a step (a payment, a claim), each at most once, and never makes a
// second one while the fate of the first is open. The batch is written down before it goes out
// (`keep` of runRequest.js); utils/spendableKey/durableBroadcast.js looks a transaction up before it sends
// the same bytes again. This file only decides what an error means: nothing left the phone (NOT_SENT), or
// the result is open (any other error; the sheet then says so and offers Try again).
import {Transaction, networks} from '@bitgo/utxo-lib';
import {getAddressUtxos, getInfo, getTransaction} from '../../utils/api/channels/vrpc/callCreators';

export const LOOK_AGAIN_MS = 3000;
// Blocks after the last one of a transaction before its end counts as proof.
const SURE_BLOCKS = 10;

export const notSent = (message, more) => Object.assign(new Error(message), {code: 'NOT_SENT', ...more});

const gone = tx => tx.broadcastAttempted === true || tx.status === 'submitted';
// What a payment or a claim kept (registry.js, `transactions`): the ones that went out, and while the result
// is open the ones that were handed over. One that was only signed is on no network.
export const transactionsIn = value => {
  const list = value?.batch ? value.batch.transactions.filter(gone) : value?.receipts ?? (value?.txid ? [value] : []);
  return list.map(({txid, systemId}) => ({txid, systemId}));
};
const open = batch => batch.transactions.filter(tx => tx.status !== 'submitted');

// The node read the transaction and refused it (as Verus Mobile, isNodeTransactionRejection). "Already
// known" is no refusal.
export const nodeRefused = error => {
  const message = error?.message;
  if (typeof message !== 'string' || !message.trim() || /already|duplicate/i.test(message)) return false;
  return error.code === -22 || error.code === -26 || (error.code === -25 && /^missing inputs\.?$/i.test(message.trim()));
};

const unknownToNode = async tx => {
  const found = await getTransaction(tx.systemId, tx.txid, 0);
  return found?.error?.code === -5 && found.result == null;
};

// The transaction can never confirm: its last block has passed, no node knows it, and what it wanted to
// spend is still there.
async function diedUnseen(tx) {
  const {expiryHeight} = Transaction.fromHex(tx.rawTx, networks.verus);
  if (!expiryHeight) return false;
  const {result: info, error} = (await getInfo(tx.systemId)) ?? {};
  // `blocks`: what this node has read itself. One that is still catching up knows nothing about the end.
  const read = Number(info?.blocks);
  if (error || info?.chainid !== tx.systemId || !(read >= Number(info.longestchain)) || !(read > expiryHeight + SURE_BLOCKS) || !(await unknownToNode(tx))) return false;
  const addresses = [...new Set(tx.inputs.map(i => i.address))];
  if (!tx.inputs.length || addresses.some(a => !a)) return false;
  const utxos = await getAddressUtxos(tx.systemId, addresses);
  return !utxos?.error && tx.inputs.every(i => (utxos.result || []).some(u => u.txid === i.txid && u.outputIndex === i.outputIndex));
}

const never = async check => {
  try {
    return await check();
  } catch (e) {
    return false; // Not known is not "never".
  }
};

// attempt(batch): sends `batch`, or signs a new one when it is null; it returns the result or throws.
// latest(): the batch as it was last written down, or null.
// resumed: the batch is one of an earlier look.
// redoIsSafe: a second transaction could not cost the user anything (a claim: it only moves what is still
// on the key to this wallet).
// refused: the words (or a function for them) when the network did not take it.
export async function sendBatch({attempt, latest, resumed = false, redoIsSafe = false, refused, wait = ms => new Promise(r => setTimeout(r, ms))}) {
  const nothingWent = () => notSent(typeof refused === 'function' ? refused() : refused, {reload: true});
  // The rule after a transaction was handed over before: only proof that it can never confirm counts.
  const isOver = async error => {
    const left = open(latest());
    if (!left.length) return false;
    if (redoIsSafe && nodeRefused(error.rpcError)) return never(async () => (await Promise.all(left.map(unknownToNode))).every(Boolean));
    return never(async () => (await Promise.all(left.map(diedUnseen))).every(Boolean));
  };
  // Written down but never handed over (the app closed in between): nothing went out. It does not go out
  // later by itself either; the user looks at a new one.
  if (resumed && !latest().transactions.some(gone)) throw nothingWent();
  let first;
  try {
    return await attempt(resumed ? latest() : null);
  } catch (e) {
    first = e;
  }
  if (!latest()?.transactions.some(gone)) {
    if (first.code === 'SESSION_CHANGED' || first.plain || first.problem) throw Object.assign(first, {code: 'NOT_SENT'});
    throw nothingWent();
  }
  if (first.code === 'SESSION_CHANGED') throw first;
  if (resumed ? await isOver(first) : nodeRefused(first.rpcError) && (await never(async () => (await Promise.all(open(latest()).map(unknownToNode))).every(Boolean)))) throw nothingWent();
  // The reply was lost. Once more: it is looked up, and the same bytes go out when no node has them.
  await wait(LOOK_AGAIN_MS);
  try {
    return await attempt(latest());
  } catch (again) {
    if (again.code !== 'SESSION_CHANGED' && (await isOver(again))) throw nothingWent();
    throw again;
  }
}
