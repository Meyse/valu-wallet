// The payment of an invoice: the transaction for what the page shows (the same preflight as the Send
// screens: preflightCurrencyTransfer), the check at the tap, and the one send. What goes out is what the
// confirm sheet showed: the transaction is made again at the tap, and any difference goes back to the page.
import BigNumber from 'bignumber.js';
import {networks, smarttxs, Transaction} from '@bitgo/utxo-lib';
import {preflightCurrencyTransfer, signCurrencyTransfer} from '../../../utils/api/channels/vrpc/callCreators';
import {broadcastPendingTransactions, createPendingBroadcast, createPendingBroadcastTransaction} from '../../../utils/spendableKey/durableBroadcast';
import {isManyUtxoFundRawTransactionError} from '../../../utils/vrpc/fundRawTransactionError';
import {MAYBE_WAITS_FOR_CONFIRMATION_MESSAGE, WAITS_FOR_CONFIRMATION_MESSAGE} from '../../../utils/transactions/unconfirmedSpend';
import {isNetworkFailure} from '../../credentials/credentialRequests';
import {PROBLEM} from '../problems';
import {addMaps, amountText, satsOf} from '../amounts';
import {sendBatch} from '../signedBatch';
import {destinationOf} from './invoice';

const plain = (message, more) => Object.assign(new Error(message), {plain: true, ...more});

// Why the network or the checks take no payment, never in the words of a library.
const refusalOf = (message, option) => {
  if (isNetworkFailure({message})) return plain(PROBLEM.offline.text);
  if (isManyUtxoFundRawTransactionError(message)) return plain('This address got too many small payments to pay from it here. Choose another way to pay.');
  // An unconfirmed transaction holds the coins: only waiting helps.
  if ([WAITS_FOR_CONFIRMATION_MESSAGE, MAYBE_WAITS_FOR_CONFIRMATION_MESSAGE].includes(message)) return plain(message);
  if (/insufficient funds/i.test(message)) return plain(`There is not enough on this address for the amount and the network fee. Pay with something else, or add funds.`);
  if (/verify presence of/i.test(message)) return plain('The VerusID that gets the payment is not on the network of the invoice.');
  return plain(`Valu Wallet could not prepare a payment with ${option.coin.display_ticker}. Try again, or pay with something else.`);
};

// The fee is the planned one (Verus Mobile, validateCurrencyTransferSpend): what the transfer itself says,
// and at most the parent fee of the preflight on top, in the network's own currency.
const PARENT_FEE = {small: 10000, token: 20000};
function assertFee({hex, network, currency, output, fees}) {
  const planned = {};
  for (const out of Transaction.fromHex(hex, networks.verus).outs) {
    for (const [id, v] of Object.entries(smarttxs.unpackOutput(out, network, false, true).fees)) planned[id] = new BigNumber(planned[id] ?? 0).plus(v.toString());
  }
  const parent = output.burn || output.convertto || output.exportto || currency === network ? PARENT_FEE.small : PARENT_FEE.token;
  for (const [id, fee] of Object.entries(fees)) {
    const most = new BigNumber(planned[id] ?? 0).plus(id === network ? parent : 0);
    if (new BigNumber(fee).isGreaterThan(most)) throw plain('The network asks a fee that is too high. Nothing was paid. Try again later.');
  }
}

// The payment that the page shows: {facts, transaction}. facts is plain JSON. Throws a plain error.
export async function quotePayment({view, option, sats, to, state}) {
  const account = state.authentication.activeAccount;
  const output = {
    currency: option.coin.currency_id,
    satoshis: new BigNumber(sats).toFixed(0),
    address: destinationOf(to),
    ...(option.converts ? {convertto: view.currencyId} : null),
    ...(option.exportTo ? {exportto: option.exportTo} : null),
    ...(option.via ? {via: option.via} : null),
    ...(view.burn ? {burn: true} : null),
    ...(view.tag ? {vdxftag: view.tag.address} : null),
  };
  const response = await preflightCurrencyTransfer(option.coin, option.channelId, account, output);
  if (response.err) throw refusalOf(String(response.result ?? ''), option);
  const {hex, inputs, source, validation, submittedsats, output: made, names, estimate} = response.result;
  const fees = Object.fromEntries(Object.entries(validation.fees).filter(([, v]) => new BigNumber(v).isGreaterThan(0)).map(([id, v]) => [id, new BigNumber(v).toFixed(0)]));
  if (made.satoshis !== submittedsats) {
    // The preflight would take the fee out of the amount; the user did not ask for that.
    const most = new BigNumber(option.balance).minus(fees[option.coin.currency_id] ?? 0);
    throw plain(view.sats ? 'There is not enough on this address for the amount and the network fee. Pay with something else, or add funds.' : `With the network fee you can ${view.burn ? 'burn' : 'pay'} at most ${amountText(BigNumber.max(most, 0))} ${option.coin.display_ticker}.`);
  }
  assertFee({hex, network: option.network, currency: option.coin.currency_id, output, fees});
  // Only the shown amount leaves, in the shown currency (the preflight checked the bytes against it).
  const others = Object.entries(validation.sent).some(([id, v]) => id !== made.currency && !new BigNumber(v).isZero());
  if (others || !new BigNumber(validation.sent[made.currency] ?? 0).isEqualTo(sats)) throw refusalOf('', option);
  const nameOf = Object.fromEntries([...names.entries()]);
  // The part of the amount that the conversion takes (ConvertOrCrossChainSendConfirm.js).
  const conversionFee = option.converts ? new BigNumber(sats).multipliedBy(option.via ? 0.0005 : 0.00025).integerValue(BigNumber.ROUND_DOWN).toFixed(0) : null;
  return {
    transaction: {hex, inputs, source},
    facts: {
      key: option.key,
      sats: made.satoshis,
      to,
      fees,
      total: addMaps({[made.currency]: made.satoshis}, fees),
      names: nameOf,
      gets: option.converts && estimate?.estimatedcurrencyout != null ? satsOf(estimate.estimatedcurrencyout).toFixed(0) : null,
      conversionFee,
    },
  };
}

// A fall of the estimate below this part of what the page showed is a new price.
const PRICE_ROOM = 0.999;

// What the user must look at again, or null.
export function changeOf(shown, now) {
  if (now.sats !== shown.sats || now.to !== shown.to || now.key !== shown.key) return 'The payment changed. Check it again.';
  if (JSON.stringify(now.fees) !== JSON.stringify(shown.fees)) return 'The network fee changed. Check the payment again.';
  if (shown.gets != null && (now.gets == null || new BigNumber(now.gets).isLessThan(new BigNumber(shown.gets).multipliedBy(PRICE_ROOM)))) return 'The price changed. Check the payment again.';
  return null;
}

export const reviewAgain = message => plain(message, {reload: true});

// Sends the payment. kept: the batch of an earlier look (`keep` wrote it), or null. words: plain JSON for
// the result sheet, kept with it. Returns {txid, words}.
// assertOpen(): async, throws when the invoice has ended. It runs right before the first handover.
export function sendPayment({option, transaction, words, account, assertActive, assertOpen, kept, keep, wait}) {
  let box = kept;
  const write = async next => {
    await keep({batch: next, words});
    box = {batch: next, words};
  };
  const attempt = async batch => {
    let pending = batch;
    if (!pending) {
      const rawTx = await signCurrencyTransfer(option.coin, transaction.hex, transaction.inputs);
      const signed = createPendingBroadcastTransaction({
        transaction: {type: 'payment', systemId: option.network, inputs: transaction.inputs.map(i => ({txid: i.txid, outputIndex: i.outputIndex, address: transaction.source}))},
        rawTx,
      });
      pending = createPendingBroadcast({kind: 'invoice-payment', transactions: [signed], ownerAccountHash: account});
      assertActive();
    }
    const handedOver = pending.transactions[0].broadcastAttempted === true;
    const {results} = await broadcastPendingTransactions({
      pendingBroadcast: pending,
      persistPendingBroadcast: write,
      assertCurrent: assertActive,
      // Runs before the attempt is marked and again after that write, right before the handover; for a
      // saved payment only when the network does not know it. An invoice that ended is never paid: a
      // payment with an open result then stays open until the network has it or it can never confirm.
      beforeSend: async (tx, current) => {
        try {
          await assertOpen();
        } catch (e) {
          // Nothing left the phone in this run: its mark goes again. When it cannot, the result stays open.
          if (tx.broadcastAttempted && !handedOver) await write({...current, transactions: current.transactions.map(({broadcastAttempted, ...t}) => t)});
          throw e;
        }
      },
    });
    return {txid: results[0].txid, systemId: results[0].systemId ?? box.batch.transactions[0].systemId, words: box.words};
  };
  if (kept) words = kept.words;
  return sendBatch({attempt, latest: () => box?.batch ?? null, resumed: !!kept, refused: 'This payment did not go out. Nothing was paid. Check it and try again.', wait});
}

