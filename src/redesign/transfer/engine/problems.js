// Every problem of a send or a conversion, as {kind, message, field?, masked?, short?, ...}. The screen picks its place
// and its button by `kind`; `message` is the sentence for the user. A raw text of a library or a node
// never passes: it can hold an address, and nobody can act on it.
import {isConnectionErrorMessage, CONNECTION_FAILED_MESSAGE, OFFLINE_NOTHING_SENT_MESSAGE, BROADCAST_STATUS_UNKNOWN_MESSAGE} from '../../../utils/network/connectionErrors';
import {BLOCKED_ADDRESS_MESSAGE} from '../../../utils/addressBlocklist';
import {isAlreadyKnownRefusal, isSpentInputsRefusal, MAYBE_WAITS_FOR_CONFIRMATION_MESSAGE, SPENT_INPUTS_NOT_SENT_MESSAGE, WAITS_FOR_CONFIRMATION_MESSAGE} from '../../../utils/transactions/unconfirmedSpend';
import {isElectrumTransactionRejection} from '../../../utils/transactions/broadcastErrors';
import {approvalSentMessage} from '../../../utils/web3/tokenApproval';
import {FUND_RAW_TRANSACTION_GUIDE_URL, isManyUtxoFundRawTransactionError} from '../../../utils/vrpc/fundRawTransactionError';
import {currencyDisplay} from './core';

export const PROBLEM = Object.freeze({
  OFFLINE: 'offline', // the phone has no connection
  CONNECTION: 'connection', // no answer from the network: try again
  BLOCKED: 'blocked', // the recipient is on the blocklist: final
  RECIPIENT: 'recipient', // the address or VerusID cannot get this payment
  AMOUNT: 'amount',
  FUNDS: 'funds', // not enough of the coin that is sent
  FEE_FUNDS: 'fee-funds', // not enough of the coin that pays the fee
  FEE: 'fee', // the network fee could not be loaded or used
  ROUTE: 'route', // this conversion or network cannot be used
  CURRENCY: 'currency', // a typed currency name does not exist (field, name)
  MANY_INPUTS: 'many-inputs', // too many incoming payments: Verus Desktop (guideUrl)
  UNCONFIRMED: 'unconfirmed', // the payment before this one is not confirmed yet
  EARLIER_SENT: 'earlier-sent', // an unclear payment of before turned out to be sent (txids)
  CHANGED: 'changed', // something changed since the review: prepare it again
  // The approval of a token went to Ethereum, the coins did not {approval, txids, cause}. approval:
  // 'confirmed', 'sent', 'failed' or 'unclear' (web3/tokenApproval.js), of the last one that went out. cause: the kind of why.
  APPROVAL_SENT: 'approval-sent',
  REJECTED: 'rejected', // the network refused the transaction
  SESSION: 'session', // the wallet was locked or another profile opened
  PREPARE: 'prepare', // anything else before the send
  SEND: 'send', // anything else at the send: nothing was sent
});

export const problem = (kind, message, more = {}) => Object.freeze({kind, message, ...more});

export const COPY = Object.freeze({
  offline: OFFLINE_NOTHING_SENT_MESSAGE,
  connection: CONNECTION_FAILED_MESSAGE,
  blocked: BLOCKED_ADDRESS_MESSAGE,
  unclear: BROADCAST_STATUS_UNKNOWN_MESSAGE,
  unconfirmed: SPENT_INPUTS_NOT_SENT_MESSAGE,
  rejected: 'The network rejected this transaction. Nothing was sent.',
  waits: 'Your last transaction is not confirmed yet, so this amount can’t be sent now. Try again in a few minutes.',
  waitsToConvert: 'Your last transaction is not confirmed yet, so this amount can’t be converted now. Try again in a few minutes.',
  session: 'The wallet was locked or another profile was opened. Nothing was sent.',
  prepare: 'Valu Wallet could not prepare this transaction. Check the details and try again.',
  send: 'The transaction was not sent. Review it again.',
  notMade: 'Valu Wallet could not make this transaction. Nothing was sent.',
  changed: 'The transaction changed. Check it again.',
  manyInputs: 'This address has too many incoming transactions for the wallet to send from. Import its key into Verus Desktop and send from there.',
});

export class TransferError extends Error {
  constructor(value) {
    super(value.message);
    this.problem = value;
  }
}
export const fail = (kind, message, more) => {
  throw new TransferError(problem(kind, message, more));
};

// Sentences of the preflight and send code that are written for people: [pattern, kind].
const PLAIN = [
  [/^Insufficient funds\. You can send up to /, PROBLEM.FUNDS],
  [/^Insufficient confirmed funds\./, PROBLEM.FUNDS],
  [/^Unable to verify presence of /, PROBLEM.RECIPIENT],
  [/^Failed to get information about /, PROBLEM.RECIPIENT],
  [/^Invalid Ethereum address\.$/, PROBLEM.RECIPIENT],
  [/^Cannot send to ETH address across bridge /, PROBLEM.RECIPIENT],
  [/^Enter an amount greater than zero\.$/, PROBLEM.AMOUNT],
  [/^Could not prepare this amount\. Try a smaller amount\.$/, PROBLEM.AMOUNT],
  [/^Send at least .* The network refuses smaller payments\.$/, PROBLEM.AMOUNT],
  [/^Not enough \S+ to cover the maximum network fee\.$/, PROBLEM.FEE_FUNDS],
  [/^Preconversions, burns and minting are not supported across the Ethereum bridge\.$/, PROBLEM.ROUTE],
  [/^Ethereum bridge (conversions|transfers) /, PROBLEM.ROUTE],
  [/^Cannot make conversions while bridge is in pre-launch phase\.$/, PROBLEM.ROUTE],
  [/^Unsupported Ethereum bridge conversion\./, PROBLEM.ROUTE],
  [/^Cannot send to Verus network without a mapped currency/, PROBLEM.ROUTE],
  [/^Tagged invoices cannot be paid from an Ethereum bridge wallet\./, PROBLEM.ROUTE],
  [/^Only token currencies can be burned\.$|^Gateway currencies cannot be burned\.$|^Currency burns must be created on /, PROBLEM.ROUTE],
];
const TELLS_BALANCE = /You can send up to|You have a pending balance of/;
const NEEDS_FEE = /^Insufficient funds\. Ensure you have at least (\S+) (.+) on the (.+) network to fund the fee/;
const ETH_FEE = /^Wallet does not contain enough ETH to pay maximum fee of ([\d.]+)/;
const NOT_CONFIRMED = /^No (valid|confirmed) UTXO/i;
const FEE_TEXT = /^(Fee request timed out|Invalid gas price|Invalid network fee|Fee unavailable|Couldn.t (fetch max fee|get current gas)|Could not calculate gas price|Gas estimate exceeds|Transaction fee (rate )?exceeds|Invalid transaction fee rate|Estimated fee exceeds|Current gas price exceeds|Network fee does not match)/i;
const CHANGED_TEXT = /Review (this|the) (transaction|payment) again|changed\. Review/i;
// "16: bad-txns-failed-precheck", or the name of a rule.
const NODE_REJECTION = /^-?\d+:\s|\bbad-[a-z-]+\b/i;

// The problem of an error or a text from before the broadcast. ticker: the coin that is sent.
export const prepareProblem = (error, {ticker = 'funds', ethTicker = 'ETH'} = {}) => {
  if (error?.problem) return error.problem;
  const text = String(error?.message ?? error ?? '').trim();
  if (error?.code === 'SESSION_CHANGED') return problem(PROBLEM.SESSION, COPY.session);
  if (error?.notFoundCurrency != null) {
    const name = String(error.notFoundCurrency).trim();
    return problem(PROBLEM.CURRENCY, `Currency “${name}” was not found.`, {name});
  }
  if (error?.connectionFailed === true || isConnectionErrorMessage(text)) return problem(PROBLEM.CONNECTION, COPY.connection);
  if ([WAITS_FOR_CONFIRMATION_MESSAGE, MAYBE_WAITS_FOR_CONFIRMATION_MESSAGE].includes(text)) return problem(PROBLEM.UNCONFIRMED, text);
  if (text === COPY.blocked) return problem(PROBLEM.BLOCKED, text);
  if (isManyUtxoFundRawTransactionError(text)) return problem(PROBLEM.MANY_INPUTS, COPY.manyInputs, {guideUrl: FUND_RAW_TRANSACTION_GUIDE_URL});
  const needsFee = text.match(NEEDS_FEE);
  if (needsFee) {
    const [, amount, coin, network] = needsFee;
    return problem(PROBLEM.FEE_FUNDS, `You need at least ${amount} ${currencyDisplay(coin).ticker} on the ${currencyDisplay(network).name} network to pay the fee.`);
  }
  const ethFee = text.match(ETH_FEE);
  if (ethFee) return problem(PROBLEM.FEE_FUNDS, `Not enough ${ethTicker} for the network fee. It can cost up to ${ethFee[1]} ${ethTicker}.`);
  const plain = PLAIN.find(([pattern]) => pattern.test(text));
  // masked: the same without the balance, for a screen that hides it.
  if (TELLS_BALANCE.test(text)) return problem(PROBLEM.FUNDS, text, {masked: `Not enough confirmed ${ticker} for this amount. Funds that are not confirmed yet can be sent later.`});
  if (plain) return problem(plain[1], text);
  if (NOT_CONFIRMED.test(text)) return problem(PROBLEM.FUNDS, `Your ${ticker} is not confirmed yet. Wait a few minutes, then try again.`);
  if (/insufficient funds|No spendable funds|Spend value is too large|best fit utxo|exceeds balance/i.test(text)) return problem(PROBLEM.FUNDS, `Not enough ${ticker} for this amount and the network fee.`);
  if (FEE_TEXT.test(text)) return problem(PROBLEM.FEE, 'The network fee is unavailable. Retry to prepare this transaction.');
  if (/is not a valid destination|has no matching Script|Incompatible (destination )?address type/i.test(text)) return problem(PROBLEM.RECIPIENT, 'Enter an address supported by this network.');
  return problem(PROBLEM.PREPARE, COPY.prepare);
};

// The light wallet of Android makes a proposal before it makes and sends the transaction. Only that step gives these texts
// (RustBackend.proposeTransfer). iOS says "Failed to spend" for every error, also for one after the broadcast.
const PROPOSAL_REFUSED = /^(Address is for the wrong network$|Error creating transaction (request|proposal): )/;
export const isProposalRefusal = text => PROPOSAL_REFUSED.test(text);

// The problem of a send that did not happen (an error result, or a throw before the broadcast).
export const sendProblem = (error, context) => {
  const text = String(error?.message ?? error ?? '').trim();
  if (error?.earlierBroadcastSent === true) return problem(PROBLEM.EARLIER_SENT, text, {txids: error.earlierTxids ?? []});
  if (isAlreadyKnownRefusal(text) || isSpentInputsRefusal(text)) return problem(PROBLEM.UNCONFIRMED, COPY.unconfirmed);
  if (NODE_REJECTION.test(text) || isElectrumTransactionRejection(text)) return problem(PROBLEM.REJECTED, COPY.rejected);
  if (CHANGED_TEXT.test(text) || FEE_TEXT.test(text)) return problem(PROBLEM.CHANGED, COPY.changed);
  if (isProposalRefusal(text)) return problem(PROBLEM.SEND, COPY.notMade);
  const found = prepareProblem(error, context);
  return found.kind === PROBLEM.PREPARE ? problem(PROBLEM.SEND, COPY.send) : found;
};

// approval: {status, reset, txids} of web3/tokenApproval.js. cause: the problem that stopped the transfer.
export const approvalProblem = (approval, cause, {ticker}) =>
  problem(PROBLEM.APPROVAL_SENT, approvalSentMessage(approval, ticker), {approval: approval.status ?? approval.reset, txids: approval.txids, cause: cause.kind});
