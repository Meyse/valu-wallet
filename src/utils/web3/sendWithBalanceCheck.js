import {ethers} from 'ethers';

// Signs one transaction and gives it to the network. The nonce and every other answer of the network are
// read before the signature, so the caller's checks are the last thing before the key is used and before
// the broadcast. beforeSend (optional) runs twice: {step, stage: 'sign'}, then {step, txid} right before
// the broadcast. When it throws, this transaction was not sent and its error goes to the caller as it is.
// onBroadcast (optional) runs with the transaction ID when nothing can stop the transaction any more.
const prepareTransaction = async (signer, request) => {
  const {from, ...transaction} = await signer.populateTransaction(await request);
  return ethers.Transaction.from(transaction);
};

const signTransaction = async (signer, transaction, {beforeSend, step}) => {
  if (beforeSend) await beforeSend({step, stage: 'sign'});
  const signed = await signer.signTransaction(transaction);
  if (beforeSend) await beforeSend({step, txid: ethers.keccak256(signed)});
  return signed;
};

// The approval of a token: it moves no funds, so the balance says nothing about it.
export const signAndBroadcast = async (signer, request, {beforeSend, step, onBroadcast}) => {
  const signed = await signTransaction(signer, await prepareTransaction(signer, request), {beforeSend, step});
  if (onBroadcast) onBroadcast(ethers.keccak256(signed));
  return signer.provider.broadcastTransaction(signed);
};

// A token contract takes the fee of a transfer that fails for want of tokens.
export const assertBalance = (balance, least) => {
  if (BigInt(balance) < BigInt(least)) throw new Error('Insufficient funds for this transfer.');
};

// A payment. request: the transaction, or a promise of it. An error with ambiguousBroadcast true: it may
// have been sent. Any other error: it was not. least (optional): with a lower balance nothing is signed.
export const sendWithBalanceCheck = async (signer, request, getBalance, beforeSend, least = null) => {
  const transaction = await prepareTransaction(signer, request);
  // Capture a fresh balance before submitting anything to the network.
  const balanceBefore = await getBalance();
  if (least != null) assertBalance(balanceBefore, least);
  const signed = await signTransaction(signer, transaction, {beforeSend, step: 'transfer'});

  try {
    return await signer.provider.broadcastTransaction(signed);
  } catch (e) {
    if (e.code === 'INSUFFICIENT_FUNDS' || e.code === 'ACTION_REJECTED') {
      throw e;
    }

    let balanceMessage = 'Your balance could not be checked.';
    try {
      const balanceAfter = await getBalance();
      balanceMessage = balanceAfter !== balanceBefore
        ? 'Your balance changed, so funds may have been sent.'
        : 'Your balance has not changed yet, but the payment may still be pending.';
    } catch (_) {
      // A failed lookup does not make it safe to submit another payment.
    }

    const error = new Error(
      `The send response could not be confirmed. ${balanceMessage} Do not send again until you have checked your transaction history.`,
    );
    error.ambiguousBroadcast = true;
    throw error;
  }
};
