// A token that goes over the bridge is first approved for the bridge contract, in one or two transactions
// of their own. They move no coins, but they cost a network fee, also when the transfer does not follow.
export const TOKEN_APPROVAL = Object.freeze({
  UNCLEAR: 'unclear', // the answer to its broadcast was lost
  SENT: 'sent', // with the network, not seen in a block
  FAILED: 'failed', // in a block, but the token contract refused it
  CONFIRMED: 'confirmed', // in a block
});
const CERTAINTY = Object.values(TOKEN_APPROVAL);

// Follows the approvals of one send. onChange gets {status, txids}, with the surest status, or null when
// none can have cost a fee.
export const createApprovalTracker = onChange => {
  const approvals = new Map();
  return (txid, status) => {
    if (status == null) approvals.delete(txid);
    else approvals.set(txid, status);
    const surest = Math.max(-1, ...[...approvals.values()].map(s => CERTAINTY.indexOf(s)));
    onChange?.(surest < 0 ? null : {status: CERTAINTY[surest], txids: [...approvals.keys()]});
  };
};

// What the user reads when an approval went out and the transfer did not.
export const approvalSentMessage = (status, ticker) =>
  ({
    [TOKEN_APPROVAL.UNCLEAR]: `The token approval may have been sent and can cost a network fee. The ${ticker} was not sent.`,
    [TOKEN_APPROVAL.SENT]: `The token approval was sent and can cost a network fee. The ${ticker} was not sent.`,
    [TOKEN_APPROVAL.FAILED]: `The token approval failed and cost a network fee. The ${ticker} was not sent.`,
    [TOKEN_APPROVAL.CONFIRMED]: `The token approval went through and cost a network fee, but the ${ticker} was not sent.`,
  })[status];
