import {Buffer} from 'buffer';
import {networks, Transaction, ECPair, smarttxs} from '@bitgo/utxo-lib';
import {REQUEST_TIMEOUT_MS} from '../../../../../../env/index';
import {requestPrivKey} from '../../../../auth/authBox';
import {VRPC} from '../../../../constants/intervalConstants';
import {broadcastStatusUnknownMessage} from '../../../../transactions/broadcastErrors';
import VrpcProvider from '../../../../vrpc/vrpcInterface';
import {
  broadcastSignedTransaction,
  deriveRawTransactionId,
  findSignedTransaction,
  getErrorMessage,
} from '../../../../vrpc/signedTransaction';
import {sendRawTransaction} from './sendRawTransaction';

// After an unclear broadcast response the signed transaction is looked up
// exactly once, following a short pause. Nothing is retried or stored.
export const VRPC_BROADCAST_LOOKUP_DELAY_MS = 3000;
export const VRPC_BROADCAST_LOOKUP_TIMEOUT_MS = 10000;

// Signs a funded transaction with the key of the coin and returns its hex. It sends nothing.
// requestContext: the session that asked for it (authBox.js); a key of a later session is refused.
export const signCurrencyTransfer = async (coinObj, hex, inputs, requestContext = null) => {
  let keyPair;
  try {
    const key = await requestPrivKey(coinObj.id, VRPC, requestContext);
    keyPair = ECPair.fromWIF(key, networks.verus);
  } catch (e) {
    if (e?.code === 'SESSION_CHANGED') throw e;
    throw new Error(
      'Cannot spend transaction because user priv keys failed to decrypt.',
    );
  }

  const scripts = inputs.map(input => Buffer.from(input.script, 'hex'));
  const builder = smarttxs.getFundedTxBuilder(hex, networks.verus, scripts);

  for (let i = 0; i < builder.inputs.length; i++) {
    builder.sign(i, keyPair, null, Transaction.SIGHASH_ALL, inputs[i].satoshis);
  }

  return builder.build().toHex();
};

// Any failure to find the exact signed bytes counts as "not found".
const isOnNetwork = async (receipt, delayMs) => {
  try {
    if (delayMs > 0) await new Promise(resolve => setTimeout(resolve, delayMs));

    return await findSignedTransaction(
      receipt,
      VrpcProvider.getEndpoint(receipt.systemId).getRawTransaction(
        receipt.txid,
        0,
      ),
      VRPC_BROADCAST_LOOKUP_TIMEOUT_MS,
    );
  } catch (_) {
    return false;
  }
};

const statusUnknownError = (receipt, message) =>
  Object.assign(new Error(message), {
    ambiguousBroadcast: true,
    localTxid: receipt.txid,
    txid: receipt.txid,
  });

/**
 * Signs a funded transaction and broadcasts it.
 *
 * A definite node rejection is returned as `{err: true, result: <node error>}`.
 * If the broadcast reply is lost or unclear, the signed transaction ID is
 * looked up once: when found the send is reported as successful, otherwise an
 * error with `ambiguousBroadcast: true` is thrown that tells the user to check
 * their transaction history. Nothing is stored, and a new send is never blocked.
 * @param {Object} coinObj The coin object of the currency being spent
 * @param {String} channelId The VRPC channel ID (vrpc.<address>.<systemId>)
 * @param {String} txHex The funded, unsigned transaction
 * @param {Object[]} inputs The UTXOs funding the transaction
 * @param {Object} options (Optional) `beforeSend` is called with the signed
 * transaction after signing and before broadcast, and can veto the payment by
 * throwing. `lookupDelayMs` overrides the pause before the single lookup.
 */
export const sendCurrencyTransfer = async (
  coinObj,
  channelId,
  txHex,
  inputs,
  {beforeSend, requestContext = null, lookupDelayMs = VRPC_BROADCAST_LOOKUP_DELAY_MS} = {},
) => {
  let receipt;

  try {
    const systemId = channelId.split('.')[2];
    const rawTx = await signCurrencyTransfer(coinObj, txHex, inputs, requestContext);

    receipt = {systemId, rawTx, txid: deriveRawTransactionId(rawTx)};

    if (beforeSend) await beforeSend({step: 'transfer', receipt});
  } catch (error) {
    if (error?.code === 'SESSION_CHANGED') throw error;

    return {
      err: true,
      result: error?.message || 'Payment failed before submission.',
    };
  }

  try {
    await broadcastSignedTransaction(
      receipt,
      sendRawTransaction(receipt.systemId, receipt.rawTx),
      REQUEST_TIMEOUT_MS,
    );
  } catch (error) {
    // The node refused these bytes, so the payment was not sent.
    if (error?.nodeRejected === true) {
      return {err: true, result: getErrorMessage(error)};
    }

    if (!(await isOnNetwork(receipt, lookupDelayMs))) {
      throw statusUnknownError(
        receipt,
        broadcastStatusUnknownMessage(receipt.txid, getErrorMessage(error)),
      );
    }
  }

  return {err: false, result: {txid: receipt.txid}};
};

export const send = (coinObj, activeUser, address, amount, params, channelId) =>
  sendCurrencyTransfer(coinObj, channelId, params.hex, params.inputs, {
    beforeSend: params.beforeSend,
    requestContext: params.requestContext,
  });
