// beforeSend (optional): the caller's last check. It runs right before the send; when it throws, nothing
// was sent and its error goes to the caller as it is.
export const sendWithBalanceCheck = async (send, getBalance, beforeSend) => {
  // Capture a fresh balance before submitting anything to the network.
  const balanceBefore = await getBalance();
  if (beforeSend) await beforeSend({step: 'transfer'});

  try {
    return await send();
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
