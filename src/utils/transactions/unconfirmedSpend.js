// VRPC funding spends confirmed outputs only, as upstream does. Until the next
// block, the address index still lists the outputs that an unconfirmed
// transaction spends, so a second transaction from the same address picks
// them again and the node refuses it.

import BigNumber from 'bignumber.js';
import {satsToCoins} from '../math';

export const SPENT_INPUTS_NOT_SENT_MESSAGE =
  'Your previous transaction is not confirmed yet. Nothing new was sent. ' +
  'Wait for the next block, then check your transaction history before you send again.';

// The node did not accept the transaction: an input is spent or unknown.
export const isSpentInputsRefusal = message =>
  /\b(txn-mempool-conflict|bad-txns-inputs-spent|missing inputs|bad-txns-inputs-missingorspent|bad-txns-inputs-missing)\b/i
    .test(String(message || ''));

// The node already has these exact bytes, so an earlier attempt reached it.
export const isAlreadyKnownRefusal = message =>
  /\b(transaction already in block chain|txn-already-in-mempool|txn-already-known)\b/i
    .test(String(message || ''));

// How much of a confirmed balance the unconfirmed transactions of an address already spend, in coins. pending: the
// result of getaddressmempool. An output that is itself unconfirmed was never in the confirmed balance.
export const spentByUnconfirmed = (pending, currencyId, systemId) => {
  const made = new Set(pending.map(entry => entry.txid));
  return pending
    .filter(entry => entry.spending && !made.has(entry.prevtxid))
    .reduce((sum, entry) => sum.plus((currencyId === systemId ? satsToCoins(new BigNumber(entry.satoshis)) : new BigNumber(entry.currencyvalues?.[currencyId] ?? 0)).abs()), new BigNumber(0));
};

// The confirmed balance is enough, but the node has no outputs to pay with.
export const WAITS_FOR_CONFIRMATION_MESSAGE =
  'Your last transaction is not confirmed yet. Wait until it is, usually a few minutes, then try again.';
export const MAYBE_WAITS_FOR_CONFIRMATION_MESSAGE =
  'The funds on this address can’t be spent right now. Your last transaction may not be confirmed yet. Wait a few minutes, then try again.';
