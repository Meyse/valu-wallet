// A token that goes over the bridge is first approved for the bridge contract, in one or two transactions
// of their own. They move no coins, but they cost a network fee, also when the transfer does not follow.
export const TOKEN_APPROVAL = Object.freeze({
  UNCLEAR: 'unclear', // the answer to its broadcast was lost
  SENT: 'sent', // with the network, not seen in a block
  FAILED: 'failed', // in a block, but the token contract refused it
  CONFIRMED: 'confirmed', // in a block
});
// The two transactions. Some tokens (USDT) first need their old approval set back to zero.
export const APPROVAL_STEP = Object.freeze({RESET: 'clear-token-approval', APPROVE: 'approve-token'});

// Follows the approvals of one send. onChange gets {status, reset, txids}, or null when none can have cost a fee.
// status: of the new approval, null when it did not go out. reset: of the reset before it, null without one.
export const createApprovalTracker = onChange => {
  const steps = new Map();
  return (step, txid, status) => {
    if (status == null) steps.delete(step);
    else steps.set(step, {txid, status});
    const statusOf = name => steps.get(name)?.status ?? null;
    onChange?.(steps.size === 0 ? null : {status: statusOf(APPROVAL_STEP.APPROVE), reset: statusOf(APPROVAL_STEP.RESET), txids: [...steps.values()].map(s => s.txid)});
  };
};

const {UNCLEAR, SENT, FAILED, CONFIRMED} = TOKEN_APPROVAL;
const ONE = {
  [UNCLEAR]: ticker => `The token approval may have been sent and can cost a network fee. The ${ticker} was not sent.`,
  [SENT]: ticker => `The token approval was sent and can cost a network fee. The ${ticker} was not sent.`,
  [FAILED]: ticker => `The token approval failed and cost a network fee. The ${ticker} was not sent.`,
  [CONFIRMED]: ticker => `The token approval went through and cost a network fee, but the ${ticker} was not sent.`,
};
const ONLY_RESET = {
  [UNCLEAR]: ticker => `The reset of the old token approval may have been sent and can cost a network fee. The ${ticker} was not sent.`,
  [SENT]: ticker => `The reset of the old token approval was sent and can cost a network fee. The ${ticker} was not sent.`,
  [FAILED]: ticker => `The reset of the old token approval failed and cost a network fee. The ${ticker} was not sent.`,
  [CONFIRMED]: ticker => `The old token approval was reset and cost a network fee. The new approval and the ${ticker} were not sent.`,
};
// The new approval goes out only after the reset is in a block.
const BOTH = {
  [UNCLEAR]: ticker => `The old token approval was reset, and the new one may have been sent. Both can cost a network fee. The ${ticker} was not sent.`,
  [SENT]: ticker => `The old token approval was reset, and the new one was sent. Both can cost a network fee. The ${ticker} was not sent.`,
  [FAILED]: ticker => `The old token approval was reset, but the new one failed. Both cost a network fee. The ${ticker} was not sent.`,
  [CONFIRMED]: ticker => `Two token approvals went through and cost network fees, but the ${ticker} was not sent.`,
};

// What the user reads when an approval went out and the transfer did not. approval: {status, reset} of the tracker.
export const approvalSentMessage = ({status, reset}, ticker) => (!reset ? ONE[status] : !status ? ONLY_RESET[reset] : BOTH[status])(ticker);
