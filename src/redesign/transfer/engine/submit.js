// The send: exactly the reviewed object, once. One review gives at most one broadcast, and only one send
// runs in the app at a time, also when its screen is gone. The result is one of RESULT.
import BigNumber from 'bignumber.js';
import NetInfo from '@react-native-community/netinfo';
import store from '../../../store';
import {expireCoinData} from '../../../actions/actionCreators';
import {send} from '../../../utils/api/routers/send';
import {sendConvertOrCrossChain} from '../../../utils/api/routers/sendConvertOrCrossChain';
import {API_GET_BALANCES, API_GET_FIATPRICE, API_GET_TRANSACTIONS, DLIGHT_PRIVATE, ERC20} from '../../../utils/constants/intervalConstants';
import {followSend} from './balances';
import {channelKind, isEthereumChannel, isVerusChannel} from './core';
import {dropConversion, keepConversion} from './conversions';
import {addConvertedCoin} from './convertedCoin';
import {chosenFeeKind, feeFellBehind, loadFeeQuote} from './fees';
import {approvalProblem, COPY, isProposalRefusal, problem, PROBLEM, sendProblem} from './problems';
import {changesBetween, NOTICE, preparedOf, prepareReview} from './review';
import {assertSession, sessionIsOpen} from './session';
import {maybeSentBefore, unclearEntry} from './unclear';

export const RESULT = Object.freeze({
  SENT: 'sent', // {txid}
  // The payment was not sent. {problem, again}. again: true when this review is used up, prepare a new one.
  // problem.kind PROBLEM.APPROVAL_SENT: an approval of the token did go out, and cost a fee.
  REFUSED: 'refused',
  // It may have been sent. {txid, problem}. Never offer to send it again: point to the history.
  UNCLEAR: 'unclear',
  // Something is not what the review showed. Nothing was sent. {review, changes}: show it and ask again.
  CHANGED: 'changed',
  CANCELLED: 'cancelled', // the user closed Face ID or the password: keep the review
  NOT_CONFIRMED: 'not-confirmed', // {reason} of logic/confirmUser.js: keep the review
  NEEDS_ANSWER: 'needs-answer', // {asks}: notices that the user must accept first
  BUSY: 'busy', // a send runs already: this tap did nothing
});

// What runs now, for the words of the button and to block Back.
export const STEP = Object.freeze({CHECKING: 'checking', CONFIRMING: 'confirming', SENDING: 'sending'});

// A review older than this is prepared again and compared, before the user confirms and before the send.
const FRESH_MS = 20000;
// A send with no answer at all. The parts below have limits of their own; this is the last one. A token
// that goes over the bridge first waits for its approval in a block; a private send makes its proof.
const SEND_LIMIT_MS = 3 * 60 * 1000;
const SLOW_SEND_LIMIT_MS = 15 * 60 * 1000;

// ---------- the state of the one send, for every screen ----------

const IDLE = Object.freeze({step: null, review: null, result: null});
let current = IDLE;
let running = false;
const listeners = new Set();
const publish = next => {
  current = Object.freeze({...current, ...next});
  listeners.forEach(l => l());
};
// {step, review, result}. step: null when nothing runs. result: the last one, until clearSubmission().
// It belongs to the session that sent it: after a lock, a logout or a switch nobody sees it.
export const getSubmission = (getState = store.getState) =>
  current.review == null || sessionIsOpen(getState(), {...current.review.session, sessionScoped: true}) ? current : IDLE;
export const subscribeSubmission = listener => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};
export const clearSubmission = () => {
  if (!running) publish(IDLE);
};

// ---------- the parts ----------

const isOffline = async () => {
  const connection = await Promise.race([NetInfo.fetch().catch(() => null), new Promise(resolve => setTimeout(() => resolve(null), 1500))]);
  return connection?.isConnected === false;
};

const refused = (value, again = false) => ({status: RESULT.REFUSED, problem: value, again});

// The rates of now, for a fee that the user picked by its speed. behind: the fee of the review is too low
// for that speed now. No answer: the fee of the review stays, it is a right one.
const feeOfNow = async (entry, getState) => {
  const {request} = entry;
  const kind = chosenFeeKind(request);
  if (!kind || request.feeChoice?.id === 'custom' || !request.feeQuote) return {behind: false};
  try {
    const quote = await loadFeeQuote({kind, source: request.source, minGasPriceGwei: getState().settings.generalWalletSettings?.minGasPriceGwei});
    return {quote, behind: feeFellBehind(request.feeQuote, request.feeChoice ?? undefined, quote)};
  } catch (e) {
    return {behind: false};
  }
};

// null when the review still stands, else the result to give.
const recheck = async (review, entry, getState) => {
  const age = Date.now() - entry.checkedAt;
  // The same payment got an unclear result after this review was made: the user must see the question first.
  const unclearSince = !review.notices.some(n => n.kind === NOTICE.MAYBE_SENT) && (await maybeSentBefore(review, getState())).length > 0;
  // A clock that was set back says nothing about the age.
  if (age >= 0 && age < FRESH_MS && !unclearSince) return null;
  const fee = await feeOfNow(entry, getState);
  const next = await prepareReview(fee.behind ? {...entry.request, feeQuote: fee.quote} : entry.request, {getState});
  if (next.problem) return refused(next.problem);
  const changes = changesBetween(review, next.review);
  if (fee.behind && !changes.includes('fee')) changes.push('fee');
  if (changes.length) return {status: RESULT.CHANGED, review: next.review, changes};
  entry.checkedAt = Date.now();
  return null;
};

const txidOf = result => {
  const id = typeof result === 'string' ? result : result?.txid || result?.txId || result?.hash || result?.transactionHash || null;
  return typeof id === 'string' && id.length > 0 ? id : null;
};

// Transactions that this run of the app sent. verusd answers with the id of a transaction that it has
// already: the same payment built again before the next block. Then nothing new was sent.
const sentIds = new Set();

// Before its broadcast the light wallet can still say no. Any other error of it leaves the result open.
const PRIVATE_NOT_SENT = /insufficient|not enough|invalid (address|memo|amount)|amount is invalid|wallet does not exist|not synced/i;
const privateNotSent = text => isProposalRefusal(text) || PRIVATE_NOT_SENT.test(text);

const broadcast = async (review, entry, getState, unclear) => {
  const {request, account, params, result, session} = entry;
  const {coin, channel} = request.source;
  const kind = channelKind(channel);
  let handedOver = false;
  let kept = null;
  let stopped = false;
  let approval = null;
  const guard = {
    requestContext: {sessionScope: {...session, sessionScoped: true}},
    // The last check, right before the network gets it. No other code of this app runs in between.
    // Ethereum also asks before it signs (stage "sign"), and for each approval of a token: those move no
    // funds.
    // The payment is on the phone before the network can have it, and the check is after that wait.
    beforeSend: async ({step, stage, txid, receipt} = {}) => {
      const check = () => {
        if (stopped) throw Object.assign(new Error('Payment stopped before the broadcast.'), {ambiguousBroadcast: false});
        assertSession(getState(), session);
      };
      check();
      if (step !== 'transfer' || stage === 'sign') return;
      kept = txid ?? receipt?.txid;
      await Promise.all([unclear.write(kept), keepConversion(review, kept, {state: getState()})]);
      check();
      handedOver = true;
    },
    onTokenApproval: next => (approval = next),
  };
  const run = entry.simple
    ? send(coin, account, review.to.address, new BigNumber(result.value), channel, {...params, ...result, ...guard})
    : sendConvertOrCrossChain(coin, account, channel, {...result, ...guard});
  // After the time limit nobody waits for it: a late error must not be an unhandled one.
  run.catch(() => {});
  const context = {ticker: review.pay.ticker};
  // The coins did not go out. An approval that did has cost a fee: "nothing was sent" would be wrong.
  const notSentResult = async error => {
    if (kept) await dropConversion(review, kept);
    const cause = sendProblem(error, context);
    return refused(approval ? approvalProblem(approval, cause, context) : cause, true);
  };
  let timer;
  const limit = kind === DLIGHT_PRIVATE || (kind === ERC20 && !entry.simple) ? SLOW_SEND_LIMIT_MS : SEND_LIMIT_MS;
  try {
    const answer = await Promise.race([
      run,
      new Promise((_, reject) => {
        timer = setTimeout(() => {
          // Not with the network yet (an approval that waits for a block): it will not go out any more.
          stopped = !handedOver;
          reject(Object.assign(new Error('Network request timed out'), {ambiguousBroadcast: handedOver}));
        }, limit);
      }),
    ]);
    if (answer?.err || answer?.error) {
      const error = Object.assign(new Error(String(answer.result?.message ?? answer.result ?? answer.error?.message ?? '')), {ambiguousBroadcast: answer.ambiguousBroadcast});
      // Ethereum: after the handover only these two answers mean that nothing was sent.
      const said = /insufficient funds|rejected/i.test(error.message);
      if (answer.ambiguousBroadcast || (handedOver && isEthereumChannel(channel) && !said)) throw Object.assign(error, {ambiguousBroadcast: true});
      return notSentResult(error);
    }
    const txid = txidOf(answer?.result);
    // Every channel names the transaction that it sent. Without a name nobody knows what happened.
    if (!txid) throw Object.assign(new Error('No transaction ID.'), {ambiguousBroadcast: true});
    if (isVerusChannel(channel)) {
      if (sentIds.has(txid)) return refused(problem(PROBLEM.UNCONFIRMED, COPY.unconfirmed), true);
      sentIds.add(txid);
    }
    await keepConversion(review, txid, {sent: true, state: getState()});
    return {status: RESULT.SENT, txid};
  } catch (e) {
    const notSent = e?.code === 'SESSION_CHANGED' || e?.ambiguousBroadcast === false || e?.earlierBroadcastSent === true || !handedOver;
    if (e?.ambiguousBroadcast !== true && (notSent || (kind === DLIGHT_PRIVATE && privateNotSent(String(e?.message))))) {
      return notSentResult(e);
    }
    return {status: RESULT.UNCLEAR, txid: e?.txid ?? e?.localTxid ?? null, problem: problem('unclear', COPY.unclear)};
  } finally {
    clearTimeout(timer);
    // It has its result: nothing of it goes out any more.
    stopped = true;
  }
};

// Sends a review. confirm: () => Promise<{status, reason}>, from useConfirmUser() with the words of the
// button. accepted: the kinds of the `ask` notices that the user said yes to.
// Never throws. A second call while one runs gives BUSY and does nothing.
export const submitReview = async (review, {confirm, accepted = [], getState = store.getState, dispatch = store.dispatch} = {}) => {
  if (running) return {status: RESULT.BUSY};
  running = true;
  publish({step: STEP.CHECKING, review, result: null});
  let result;
  try {
    result = await run(review, {confirm, accepted, getState, dispatch});
  } catch (e) {
    // Only code before the broadcast can end here: `broadcast` answers for itself.
    result = refused(sendProblem(e));
  }
  running = false;
  publish({step: null, result});
  return result;
};

// Reads the balances and the history again. The network has answered: nothing here may change the result.
const afterwards = ({review, entry, result, getState, dispatch}) => {
  try {
    if (!sessionIsOpen(getState(), {...entry.session, sessionScoped: true})) return;
    const {coin} = entry.request.source;
    [API_GET_BALANCES, API_GET_TRANSACTIONS, API_GET_FIATPRICE].forEach(update => dispatch(expireCoinData(coin.id, update)));
    if ([RESULT.SENT, RESULT.UNCLEAR].includes(result.status)) followSend({review, coin, session: entry.session, getState, dispatch});
    // An approval cost ETH, and it can still wait for its block. The coins did not go out, so none arrives.
    if (result.problem?.kind === PROBLEM.APPROVAL_SENT) followSend({review: {...review, receive: null}, coin, session: entry.session, getState, dispatch});
    if (result.status === RESULT.SENT) addConvertedCoin({review, coin, session: entry.session, getState, dispatch});
  } catch (e) {
    // The next refresh of the wallet reads them.
  }
};

const run = async (review, {confirm, accepted, getState, dispatch}) => {
  const entry = preparedOf(review);
  // Not made by prepareReview, or used already: nothing of it can be sent.
  if (!entry || entry.used) return refused(problem(PROBLEM.CHANGED, COPY.changed), true);
  if (typeof confirm !== 'function') return refused(problem(PROBLEM.SEND, COPY.send));
  const asks = review.notices.filter(n => n.ask && !accepted.includes(n.kind));
  if (asks.length) return {status: RESULT.NEEDS_ANSWER, asks};
  const ended = () => (sessionIsOpen(getState(), {...entry.session, sessionScoped: true}) ? null : refused(problem(PROBLEM.SESSION, COPY.session), true));

  if (ended()) return ended();
  if (await isOffline()) return refused(problem(PROBLEM.OFFLINE, COPY.offline));
  const before = (__DEV__ ? require('./devOutcome').takeDevOutcome({before: true, review}) : null) ?? (await recheck(review, entry, getState));
  if (before) return before;

  publish({step: STEP.CONFIRMING});
  const answer = await confirm();
  if (answer?.status === 'cancelled') return {status: RESULT.CANCELLED};
  if (ended()) return ended();
  if (answer?.status !== 'confirmed') return {status: RESULT.NOT_CONFIRMED, reason: answer?.reason ?? 'error'};

  // The prompt can stay open for a long time.
  publish({step: STEP.SENDING});
  const after = await recheck(review, entry, getState);
  if (after) return after;
  if (ended()) return ended();
  if (await isOffline()) return refused(problem(PROBLEM.OFFLINE, COPY.offline));

  // From here on this review is used up, whatever the network says.
  if (entry.used) return refused(problem(PROBLEM.CHANGED, COPY.changed), true);
  entry.used = true;
  // Debug builds: a chosen ending in place of the broadcast (devOutcome.js). Never a second one next to it.
  const pretended = __DEV__ ? require('./devOutcome').takeDevOutcome({review}) : null;
  const unclear = unclearEntry(review, entry.maybeSent);
  if (pretended) {
    if (pretended.status === RESULT.UNCLEAR) await unclear.write(pretended.txid);
    await unclear.end({unclear: true});
    return pretended;
  }
  const result = await broadcast(review, entry, getState, unclear);
  await unclear.end({unclear: result.status === RESULT.UNCLEAR, sent: result.status === RESULT.SENT});
  afterwards({review, entry, result, getState, dispatch});
  return result;
};
