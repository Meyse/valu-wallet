// Review: the transaction is prepared for exactly what the form says, checked against it, and put in a
// frozen object with everything the page shows. Only that object can be sent (submit.js). The prepared
// bytes and parameters are not in it: they stay in this module, so a screen cannot change them.
import BigNumber from 'bignumber.js';
import {DEST_ETH, DEST_ID, DEST_PKH, fromBase58Check, TransferDestination} from 'verus-typescript-primitives';
import store from '../../../store';
import {selectAddressBlocklist} from '../../../selectors/settings';
import {preflightConvertOrCrossChain} from '../../../utils/api/routers/preflightConvertOrCrossChain';
import {preflightSend} from '../../../utils/api/routers/preflightSend';
import {I_ADDRESS_VERSION, MID_VERIFICATION, NO_VERIFICATION} from '../../../utils/constants/constants';
import {DLIGHT_PRIVATE} from '../../../utils/constants/intervalConstants';
import {ETH_CONTRACT_ADDRESS} from '../../../utils/constants/web3Constants';
import {coinsToSats, satsToCoins} from '../../../utils/math';
import {isIdWallet, isPrivateWallet} from '../../money/moneyLogic';
import {ADDRESS_TYPE, isPrivateAddress} from './addressType';
import {amountDecimals, estimateText, shownEstimate} from './amounts';
import {isOwnAddress, privateSyncPercent} from './assets';
import {channelSystem, currencyDisplay, currencyIdOf, deepFreeze, isEthereumChannel, isPrivateChannel, isVerusChannel, MODE, moneyOf, networkOf, sourceAddressOf, withLimit} from './core';
import {chosenFeeKind, conversionFee, DEFAULT_CHOICE, FEE_KIND, FEE_TIERS, feeArrival, feeOfChoice, feeWarning, loadFeeQuote} from './fees';
import {arrivesAtLaunch, chainHeight, launchFacts} from './launch';
import {COPY, fail, prepareProblem, problem, PROBLEM} from './problems';
import {priceSummary} from './price';
import {estimateRoute} from './quotes';
import {assertNotBlocked, checkMemo, lookUpRecipient, memoApplies, RECIPIENT} from './recipient';
import {routeName} from './routes';
import {assertSession, openSession} from './session';
import {maybeSentBefore} from './unclear';

const PREFLIGHT_TIMEOUT_MS = 90000;
// A fall of the estimate, in percent, that the review points out.
const PRICE_NOTICE = 2;

export const REVIEW_KIND = Object.freeze({SEND: 'send', CONVERT: 'convert', PRECONVERT: 'preconvert', BURN: 'burn'});

// What a notice is about. ASK: the user must answer before the last button works (submit.js checks it).
export const NOTICE = Object.freeze({
  OTHER_NETWORK: 'other-network', // the scanned request names another network
  OWN_ADDRESS: 'own-address',
  PUBLIC: 'public', // from the private address to a public one
  NO_CANCEL: 'no-cancel', // before a launch
  FEES_HIGHER: 'fees-higher',
  NO_ESTIMATE: 'no-estimate',
  PRICE_CHANGED: 'price-changed',
  CENTRALIZED: 'centralized',
  FEE: 'fee',
  BURN: 'burn',
  UNVERIFIED_ID: 'unverified-id', // ASK
  MAYBE_SENT: 'maybe-sent', // ASK: the same payment had an unclear result before
});
const notice = (kind, message, level = 'warning', ask = false) => ({kind, message, level, ask});

// ---------- what only this module and submit.js know ----------

const prepared = new WeakMap();
export const preparedOf = review => prepared.get(review) ?? null;

// ---------- the parts ----------

const sameText = (a, b) => String(a) === String(b);
const sameAddress = (a, b, ethereum) => a != null && b != null && (ethereum ? String(a).toLowerCase() === String(b).toLowerCase() : a === b);

const destinationOf = (address, ethereum) => {
  if (ethereum) return new TransferDestination({type: DEST_ETH, destinationBytes: Buffer.from(address.slice(2), 'hex')});
  const {hash, version} = fromBase58Check(address);
  return new TransferDestination({type: version === I_ADDRESS_VERSION ? DEST_ID : DEST_PKH, destinationBytes: hash});
};

// The prepared transaction must be the one that was asked for. A difference is a fault, never a detail.
const mustMatch = (ok, message = COPY.prepare) => {
  if (!ok) fail(PROBLEM.PREPARE, message);
};

const resolveRecipient = async ({request, state, account, blocklist, preconvert}) => {
  const {source, route} = request;
  // Before a launch the coins, and a refund, go back to the address that pays.
  if (preconvert) return {address: source.address, name: null, text: source.address};
  const found = await lookUpRecipient(request.recipient, {source, route, blocklist, account});
  if (found.state === RECIPIENT.EMPTY) fail(PROBLEM.RECIPIENT, 'Enter a recipient.');
  if (found.state !== RECIPIENT.VALID) fail(found.problem.kind, found.problem.message);
  assertNotBlocked(found.address, blocklist);
  return found;
};

// A send on the coin's own network, without a conversion.
const prepareSimple = async ({request, state, account, to, memo}) => {
  const {source, amount} = request;
  const {coin, channel} = source;
  const feeKind = chosenFeeKind(request);
  const choice = request.feeChoice ?? DEFAULT_CHOICE;
  let quote = null;
  let fee = null;
  if (feeKind) {
    // A custom BTC rate works without the rates of now.
    quote = request.feeQuote ?? (await loadFeeQuote({kind: feeKind, source, minGasPriceGwei: state.settings.generalWalletSettings?.minGasPriceGwei}).catch(e => {
      if (feeKind === FEE_KIND.BTC && choice.id === 'custom') return null;
      throw e;
    }));
    fee = feeOfChoice(quote, choice);
    if (!fee) fail(PROBLEM.FEE, 'The network fee is unavailable. Retry to prepare this transaction.', {retry: true});
  }
  const level = state.settings.coinSettings?.[coin.id]?.verificationLvl;
  const params = {
    defaultFee: feeKind === FEE_KIND.BTC ? fee : coin.fee,
    ...(feeKind === FEE_KIND.ETH ? {networkFee: fee} : {}),
    verifyMerkle: level == null || level > MID_VERIFICATION,
    verifyTxid: level == null || level > NO_VERIFICATION,
    // The light wallet needs a text, also an empty one.
    ...(isPrivateChannel(channel) ? {memo} : {}),
  };
  const response = await withLimit(preflightSend(coin, account, to.address, new BigNumber(amount), channel, params), PREFLIGHT_TIMEOUT_MS);
  if (!response || response.err) throw Object.assign(new Error(response?.result), {connectionFailed: response?.connectionFailed});
  const result = response.result;
  const ethereum = isEthereumChannel(channel);
  mustMatch(sameAddress(result.resolvedToAddress ?? result.toAddress, to.address, ethereum));
  mustMatch(sameAddress(result.fromAddress, source.address, ethereum));

  // The channel says which coin pays: on Ethereum always ETH, also for a token.
  const feeCoinId = ethereum ? (coin.testnet ? 'GETH' : 'ETH') : isVerusChannel(channel) ? channelSystem(channel) : coin.id;
  const feeCurrency = currencyDisplay(feeCoinId);
  return {
    simple: true,
    params,
    result,
    amount: new BigNumber(result.value),
    fees: [{
      kind: 'network',
      amount: result.likelyFee ?? result.fee,
      maximum: result.fee,
      currencyId: ethereum ? ETH_CONTRACT_ADDRESS : isVerusChannel(channel) ? channelSystem(channel) : currencyIdOf(coin),
      coinId: feeCurrency.coinId,
      ticker: feeCurrency.ticker,
    }],
    fee: feeKind && {
      kind: feeKind,
      choice,
      title: choice.id === 'custom' ? 'Custom' : quote?.tiers ? FEE_TIERS.find(t => t.id === choice.id).title : null,
      canChoose: feeKind === FEE_KIND.BTC || Boolean(quote?.tiers),
      arrival: feeArrival(quote, choice, feeKind),
      warning: feeWarning(quote, choice, feeKind),
      quote,
    },
    size: feeKind === FEE_KIND.BTC ? {bytes: result.estimatedByteSize} : feeKind === FEE_KIND.ETH ? {gas: String(result.estimatedGas), gasLimit: String(result.params.gasLimit)} : null,
    estimate: null,
    unverified: null,
    converter: null,
  };
};

// Fees of a Verus transfer, from the bytes that are signed.
const verusFees = result => {
  const named = (kind, map) =>
    Object.entries(map ?? {})
      .filter(([, sats]) => new BigNumber(sats).isGreaterThan(0))
      .map(([id, sats]) => {
        const currency = currencyDisplay(id, result.names?.get?.(id));
        const amount = satsToCoins(new BigNumber(sats)).toFixed();
        return {kind, amount, maximum: amount, currencyId: id, coinId: currency.coinId, ticker: currency.ticker};
      });
  return result.feeDetails ? [...named('bridge', result.feeDetails.bridge), ...named('network', result.feeDetails.network)] : named('network', result.validation?.fees);
};

// Ethereum to Verus: one amount of ETH in two parts. The fee of the bridge goes with the transfer, the gas
// is a maximum. An ETH transfer carries the amount in the same value.
const bridgeFees = (result, coin) => {
  // In wei: the most that the signed transactions can cost, to the last digit.
  const total = new BigNumber(result.maxfeewei).shiftedBy(-18);
  const sent = result.approvalparams == null ? satsToCoins(new BigNumber(result.output.satoshis)) : new BigNumber(0);
  const bridge = new BigNumber(String(result.transferparams[1].value)).shiftedBy(-18).minus(sent);
  const gas = total.minus(bridge);
  const eth = currencyDisplay(coin.testnet ? 'GETH' : 'ETH');
  const item = (kind, value, maximum = false) => ({kind, amount: value.toFixed(), maximum: value.toFixed(), upTo: maximum, currencyId: ETH_CONTRACT_ADDRESS, coinId: eth.coinId, ticker: eth.ticker});
  return bridge.isGreaterThan(0) && gas.isGreaterThan(0) ? [item('bridge', bridge), item('network', gas, true)] : [item('network', total, true)];
};

// A conversion, a send to another network, a conversion before a launch, or a burn.
const prepareTransfer = async ({request, account, to}) => {
  const {source, target, route, amount} = request;
  const {coin, channel} = source;
  const ethereum = isEthereumChannel(channel);
  const toEthereum = route.addressType === ADDRESS_TYPE.ETHEREUM;
  const sats = coinsToSats(new BigNumber(amount));
  mustMatch(sats.isInteger());
  let unverified = null;
  const output = {
    currency: currencyIdOf(coin),
    satoshis: sats.toFixed(0),
    address: destinationOf(to.address, toEthereum),
    ...(target.isConversion ? {convertto: target.currencyId} : {}),
    ...(route.exportTo ? {exportto: route.exportTo} : {}),
    ...(route.via ? {via: route.via} : {}),
    ...(route.mapToId && ethereum ? {mapto: route.mapToId} : {}),
    ...(target.isConversion && route.preconvert ? {preconvert: true} : {}),
    ...(request.burn ? {burn: true} : {}),
  };
  const response = await withLimit(
    preflightConvertOrCrossChain(coin, account, channel, {...output}, {onUnverifiedDestination: info => (unverified = info)}),
    PREFLIGHT_TIMEOUT_MS,
  );
  if (!response || response.err) throw Object.assign(new Error(response?.result), {notFoundCurrency: response?.notFoundCurrency, connectionFailed: response?.connectionFailed});
  const result = response.result;
  const made = result.output;
  mustMatch(sameAddress(result.source, source.address, ethereum));
  mustMatch(sameAddress(made.address.getAddressString(), to.address, toEthereum));
  mustMatch(['currency', 'convertto', 'exportto', 'via', 'mapto', 'preconvert', 'burn'].every(key => sameText(made[key] || '', output[key] || '')));
  // Only the asked coin leaves, and only the amount that is shown.
  const sent = Object.entries(result.validation.sent).filter(([, v]) => !new BigNumber(v).isZero());
  mustMatch(sent.length === 1 && sent[0][0] === output.currency && new BigNumber(sent[0][1]).isEqualTo(made.satoshis));
  return {
    simple: false,
    params: null,
    result,
    amount: satsToCoins(new BigNumber(made.satoshis)),
    fees: ethereum ? bridgeFees(result, coin) : verusFees(result),
    fee: null,
    size: null,
    estimate: result.estimate ?? null,
    unverified,
    converter: result.converterdef ?? null,
  };
};

// ---------- the review ----------

const CENTRALIZED_PROOF = 2;

const build = async ({request, state, session, account, to, memo, made}) => {
  const {source, target, route} = request;
  const {coin, channel, card} = source;
  const money = moneyOf(state);
  const conversion = target.isConversion;
  const preconvert = Boolean(conversion && route.preconvert);
  const kind = request.burn ? REVIEW_KIND.BURN : preconvert ? REVIEW_KIND.PRECONVERT : conversion ? REVIEW_KIND.CONVERT : REVIEW_KIND.SEND;
  const payCurrency = {currencyId: currencyIdOf(coin), ...currencyDisplay(coin.id, coin.display_name)};
  const amount = made.amount;
  const asked = new BigNumber(request.amount);
  const lowered = amount.isLessThan(asked);
  const fiatOf = (value, coinId) => money.textOf(value, coinId);

  // What arrives.
  let receive = null;
  let price = null;
  const notices = [];
  if (conversion) {
    const currency = {currencyId: target.currencyId, coinId: target.coinId, name: target.name, ticker: target.ticker, logoId: target.logoId, badgeTicker: target.badgeTicker};
    let output = null;
    let rough = false;
    if (!preconvert) {
      const own = new BigNumber(made.estimate?.estimatedcurrencyout ?? NaN);
      if (own.isFinite() && !own.isNegative()) output = own.toFixed();
      else {
        const found = await estimateRoute({estimateSource: request.estimateSource, source, target, route, amount: amount.toFixed()});
        output = found?.output ?? null;
        rough = found?.rough ?? false;
      }
      if (output == null) notices.push(notice(NOTICE.NO_ESTIMATE, 'Could not calculate an estimated result for this conversion.'));
    }
    receive = {...currency, amount: output, amountText: estimateText(output), estimated: true, rough, atLaunch: preconvert, fiatText: fiatOf(output, target.coinId)};
    if (output != null) {
      price = priceSummary({amount: amount.toFixed(), output, marketPrice: rough ? null : request.shown?.marketPrice, pay: {...payCurrency, currencyId: coin.id}, receive: currency, money});
      const before = new BigNumber(request.shown?.output ?? NaN);
      if (!lowered && before.isGreaterThan(0)) {
        const fall = before.minus(output).dividedBy(before).multipliedBy(100);
        if (fall.isGreaterThan(PRICE_NOTICE)) {
          notices.push(notice(NOTICE.PRICE_CHANGED, `The price changed. You now get about ${fall.decimalPlaces(1).toFixed()}% less. Check the new amount before you convert.`));
        }
      }
    }
  } else if (route.crossChain) {
    const ticker = route.receiveTicker || payCurrency.ticker;
    receive = {...payCurrency, ticker, amount: amount.toFixed(), amountText: amount.toFormat(), estimated: false, rough: false, atLaunch: false, fiatText: fiatOf(amount, coin.id)};
  }

  // Fees, and what leaves in all.
  const items = made.fees.map(f => ({upTo: false, ...f, takenFromAmount: false, fiatText: fiatOf(f.amount, f.coinId), maximumFiatText: fiatOf(f.maximum, f.coinId)}));
  const basket = conversion && !preconvert ? conversionFee(amount, route) : new BigNumber(0);
  if (basket.isGreaterThan(0)) {
    const text = basket.toFixed();
    items.unshift({kind: 'conversion', amount: text, maximum: text, upTo: false, currencyId: payCurrency.currencyId, coinId: coin.id, ticker: payCurrency.ticker, takenFromAmount: true, fiatText: fiatOf(text, coin.id), maximumFiatText: fiatOf(text, coin.id)});
  }
  const selfSend = made.simple && sameAddress(to.address, source.address, isEthereumChannel(channel));
  const totals = new Map([[payCurrency.currencyId, {currencyId: payCurrency.currencyId, coinId: coin.id, ticker: payCurrency.ticker, amount}]]);
  for (const f of items.filter(i => !i.takenFromAmount)) {
    const before = totals.get(f.currencyId);
    totals.set(f.currencyId, before ? {...before, amount: before.amount.plus(f.maximum)} : {currencyId: f.currencyId, coinId: f.coinId, ticker: f.ticker, amount: new BigNumber(f.maximum)});
  }
  const total = [...totals.values()].map(t => ({...t, amount: t.amount.toFixed(), fiatText: fiatOf(t.amount, t.coinId)}));
  // One missing price makes the sum unknown: a part of it never shows as the total.
  const values = total.map(t => money.valueOf(t.amount, t.coinId));
  const totalFiatText = values.every(Boolean) ? money.format(values.reduce((a, b) => a.plus(b), new BigNumber(0))) : null;
  const ownFees = items.filter(f => !f.takenFromAmount && f.currencyId === payCurrency.currencyId).reduce((sum, f) => sum.plus(f.maximum), new BigNumber(0));
  const feesHigher = (conversion || route.crossChain) && ownFees.isGreaterThan(amount);
  // Without what an unconfirmed payment holds: nobody knows here how much of it comes back.
  const balanceAfter = new BigNumber(source.balance).minus(selfSend ? 0 : amount).minus(ownFees);

  // Before a launch.
  let launch = null;
  if (preconvert) {
    const facts = launchFacts(route.launchDefinition, {height: await chainHeight(route.launchDefinition?.launchsystemid || channelSystem(channel)), secondsPerBlock: coin.seconds_per_block});
    if (facts?.launched) fail(PROBLEM.ROUTE, `${target.name} has launched. Choose it again to convert at the price of now.`);
    launch = facts && {countdown: facts.countdown, dateText: facts.dateText, minimums: facts.minimums, maximums: facts.maximums};
    notices.push(notice(NOTICE.NO_CANCEL, `This can’t be cancelled. If ${target.ticker} does not launch, the ${payCurrency.ticker} comes back minus fees.`));
  }

  const fromNetwork = networkOf({coin, channel});
  const toNetwork = {id: route.networkId, name: route.networkName, logoId: route.networkLogoId};
  const own = isOwnAddress(state, route, to.address);

  if (request.scanNotice) notices.push(notice(NOTICE.OTHER_NETWORK, request.scanNotice));
  if (selfSend) notices.push(notice(NOTICE.OWN_ADDRESS, 'This is your own address. Only the network fee leaves your wallet.', 'info'));
  if (isPrivateChannel(channel) && !isPrivateAddress(to.address)) notices.push(notice(NOTICE.PUBLIC, 'This address is transparent. The amount and the recipient will be public on the blockchain.'));
  if (made.converter?.proofprotocol === CENTRALIZED_PROOF) notices.push(notice(NOTICE.CENTRALIZED, `${made.converter.fullyqualifiedname} is a centralized currency. Its controller can mint new supply.`));
  if (made.fee?.warning) notices.push(notice(NOTICE.FEE, made.fee.warning));
  if (feesHigher) notices.push(notice(NOTICE.FEES_HIGHER, 'The fees are higher than the amount.'));
  if (request.burn) notices.push(notice(NOTICE.BURN, 'The amount is permanently removed from circulation. The burn output address does not receive it. This cannot be reversed.', 'danger'));
  if (made.unverified) {
    const {name, network} = made.unverified;
    notices.push(notice(NOTICE.UNVERIFIED_ID, `The wallet cannot check that ${name}@ exists on ${network}. If it does not, the funds may not be spendable. Add ${network} to your coins so the wallet can check.`, 'danger', true));
  }

  const review = {
    kind,
    mode: conversion ? MODE.CONVERT : MODE.SEND,
    session: {accountHash: session.accountHash, sessionEpoch: session.sessionEpoch},
    preparedAt: Date.now(),
    pay: {
      ...payCurrency,
      amount: amount.toFixed(),
      amountText: amount.toFormat(),
      fiatText: fiatOf(amount, coin.id),
      // The amount that was asked, when the fee came out of it ("Lowered for fees").
      enteredText: lowered ? asked.toFormat() : null,
    },
    receive,
    // No route on Verus or its bridge takes a least amount: the network sets the price of the block.
    minimumReceived: null,
    from: {
      address: source.address,
      channel,
      kind: isPrivateWallet(card) ? 'private' : isIdWallet(card) ? 'verusid' : 'address',
      title: source.title,
    },
    to: {address: to.address, name: to.name, own, self: selfSend || preconvert, refunds: preconvert},
    network: {from: fromNetwork, to: toNetwork, crossChain: route.crossChain},
    route: conversion ? {key: route.key, via: route.via, name: routeName(route)} : null,
    price,
    fees: items,
    // Set when the user can choose the fee: {kind, choice, title, canChoose, quote}. size: for feeCost.
    fee: made.fee && {kind: made.fee.kind, choice: made.fee.choice, title: made.fee.title, canChoose: made.fee.canChoose, quote: made.fee.quote},
    size: made.size,
    total,
    totalFiatText,
    balanceAfter: {amount: BigNumber.maximum(0, balanceAfter).toFixed(), ticker: payCurrency.ticker},
    arrives: preconvert ? arrivesAtLaunch(launch) : made.fee ? made.fee.arrival : route.crossChain ? '1-3 hours' : conversion ? '2-10 minutes' : request.burn ? null : '1-5 minutes',
    launch,
    memo: memo || null,
    // The note of a scanned request that cannot travel with the payment.
    note: request.note && !memo ? request.note : null,
    notices,
  };
  const maybeSent = await maybeSentBefore(review, state);
  if (maybeSent.length) {
    const again = conversion
      ? `A conversion of ${payCurrency.ticker} may have been sent already. Check your transaction history before you convert again.`
      : 'A payment to this address may have been sent already. Check your transaction history before you send again.';
    notices.unshift(notice(NOTICE.MAYBE_SENT, again, 'danger', true));
  }
  return {review: deepFreeze(review), maybeSent};
};

// The form, as the review needs it. A copy, so that a later change of the form changes nothing here.
//   source       of assets.js
//   target,route of routes.js (a send: ownNetworkSend or a network of loadNetworks)
//   amount       exact coin amount, text (amounts.js checkAmount().amount)
//   recipient    the text of the field; not used before a launch
//   memo, note, scanNotice   optional
//   feeChoice, feeQuote      optional, when the user can choose the fee
//   estimateSource, shown    conversions: of loadTargets, and {output, marketPrice} of the page
//   burn         true: burn the amount (advanced.js)
const copyRequest = r => ({
  source: r.source,
  target: r.target,
  route: r.route,
  amount: r.amount,
  recipient: r.recipient ?? '',
  memo: r.memo ?? '',
  note: r.note ?? null,
  scanNotice: r.scanNotice ?? null,
  feeChoice: r.feeChoice ?? null,
  feeQuote: r.feeQuote ?? null,
  estimateSource: r.estimateSource ?? null,
  shown: r.shown ? {...r.shown} : null,
  burn: r.burn === true,
});

// Prepares and checks the transaction. Resolves {review} or {problem}; never throws, sends nothing.
export const prepareReview = async (form, {getState = store.getState} = {}) => {
  const request = copyRequest(form);
  const context = {
    ticker: request.source?.coin?.display_ticker,
    ethTicker: currencyDisplay(request.source?.coin?.testnet ? 'GETH' : 'ETH').ticker,
  };
  try {
    const state = getState();
    const session = openSession(state);
    assertSession(state, session);
    const account = state.authentication.activeAccount;
    const {source, target, route} = request;
    if (!source?.coin || !source.channel || !target || !route) fail(PROBLEM.PREPARE, COPY.prepare);
    // The source must be an address of the open profile.
    if (!source.address || sourceAddressOf(account, source.coin, source.channel) !== source.address) fail(PROBLEM.SESSION, COPY.session);
    if (isPrivateChannel(source.channel) && privateSyncPercent(state.ledger?.info?.[DLIGHT_PRIVATE]?.[source.coin.id]) != null) {
      fail(PROBLEM.PREPARE, 'Your private address still syncs. Try again when it is ready.');
    }
    const amount = new BigNumber(request.amount || NaN);
    const decimals = amountDecimals({coin: source.coin, isConversion: target.isConversion, isCrossChain: route.crossChain});
    if (!amount.isFinite() || !amount.isGreaterThan(0) || amount.decimalPlaces() > decimals) fail(PROBLEM.AMOUNT, 'Enter a valid amount.');
    if (amount.isGreaterThan(source.balance)) fail(PROBLEM.FUNDS, 'The amount exceeds this address’s spendable balance.');

    const blocklist = selectAddressBlocklist(state);
    const preconvert = Boolean(target.isConversion && route.preconvert);
    const to = await resolveRecipient({request, state, account, blocklist, preconvert});
    const memo = memoApplies(source.channel, to.address) ? request.memo || request.note || '' : '';
    const memoCheck = checkMemo(memo);
    if (!memoCheck.valid) fail(PROBLEM.PREPARE, memoCheck.message);
    if (request.memo && !memo) fail(PROBLEM.RECIPIENT, 'A memo goes only to a private address. Remove the memo or choose a private address.');

    const simple = !target.isConversion && !route.exportTo && !request.burn;
    // A plain transfer stays on its network: a route that says something else is not what gets signed.
    if (simple && route.crossChain) fail(PROBLEM.ROUTE, 'This transfer to another network is not possible. Check the fields and try again.');
    const made = await (simple ? prepareSimple : prepareTransfer)({request, state, account, to, memo});
    // The amount can only become smaller (the fee came out of it), and never zero.
    mustMatch(made.amount.isGreaterThan(0) && made.amount.isLessThanOrEqualTo(amount));
    const {review, maybeSent} = await build({request, state, session, account, to, memo, made});
    // Locked or switched while it was prepared.
    assertSession(getState(), session);
    prepared.set(review, {
      request: {...request, feeQuote: made.fee?.quote ?? request.feeQuote},
      session,
      account,
      simple: made.simple,
      params: made.params,
      result: made.result,
      maybeSent,
      checkedAt: Date.now(),
      used: false,
    });
    return {review};
  } catch (e) {
    return {problem: prepareProblem(e, context)};
  }
};

// What the user must look at again when the same payment is prepared once more: names of the parts.
// An Ethereum fee is a maximum that goes with the signed transaction, so a newer market price does not
// change it. The price of a basket moves with almost every block, so an estimate asks again only when it is more than
// ESTIMATE_NOTICE under the one that the user sees, with the digits of the page (always that one, so small steps add up), or when it is gone.
const ESTIMATE_NOTICE = 0.005;
export const changesBetween = (shown, now) => {
  const changes = [];
  if (shown.pay.amount !== now.pay.amount || shown.pay.currencyId !== now.pay.currencyId) changes.push('amount');
  if (shown.from.address !== now.from.address || shown.from.channel !== now.from.channel) changes.push('from');
  if (shown.to.address !== now.to.address) changes.push('to');
  if (shown.network.to.id !== now.network.to.id || shown.network.from.id !== now.network.from.id) changes.push('network');
  if (shown.route?.key !== now.route?.key) changes.push('route');
  const fees = r => JSON.stringify(r.fees.map(f => [f.kind, f.currencyId, f.maximum]));
  if (!isEthereumChannel(shown.from.channel) && fees(shown) !== fees(now)) changes.push('fee');
  if (shown.receive && !shown.receive.atLaunch) {
    const before = shownEstimate(shown.receive.amount);
    const after = now.receive?.amount ?? null;
    const fell = before != null && (after == null || new BigNumber(after).isLessThan(before.multipliedBy(1 - ESTIMATE_NOTICE)));
    if (fell) changes.push('receive');
  }
  if (now.notices.some(n => n.ask && !shown.notices.some(s => s.kind === n.kind))) changes.push('notice');
  return changes;
};

export const changedProblem = problem(PROBLEM.CHANGED, COPY.changed);
