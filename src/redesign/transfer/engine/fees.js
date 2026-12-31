/* global BigInt */
// Fees. Three kinds: a fixed one (Verus, private, most Bitcoin types), one that the user chooses (ETH and
// tokens on Ethereum, BTC), and the bridge fee of a Verus coin that goes to Ethereum.
import BigNumber from 'bignumber.js';
import {ethers} from 'ethers';
import {getRecommendedBTCFees} from '../../../utils/api/channels/general/callCreators';
import {DEFAULT_MAX_FEE_RATE_PER_BYTE} from '../../../utils/api/channels/electrum/transactionFee';
import {estimateEthereumExportFee} from '../../../utils/api/channels/vrpc/requests/estimateEthereumExportFee';
import {ELECTRUM, ERC20} from '../../../utils/constants/intervalConstants';
import {getPlainSendFeeOptions, plainSendFeeAmounts} from '../../../utils/web3/plainSendFees';
import {getWeb3ProviderForNetwork} from '../../../utils/web3/provider';
import {ADDRESS_TYPE} from './addressType';
import {channelKind, channelSystem, currencyIdOf, isEthereumChannel, isVerusChannel, sourceAddressOf, withLimit} from './core';
import {fail, PROBLEM} from './problems';

export const FEE_KIND = Object.freeze({ETH: 'eth', BTC: 'btc'});
export const FEE_TIERS = Object.freeze([
  {id: 'slow', title: 'Slow', btcKey: 'slowest', btcTime: 'About 1 hour', ethTime: 'About 1 min'},
  {id: 'normal', title: 'Normal', btcKey: 'average', btcTime: 'About 30 min', ethTime: 'About 30 sec'},
  {id: 'fast', title: 'Fast', btcKey: 'fastest', btcTime: 'About 10 min', ethTime: 'About 15 sec'},
]);
export const DEFAULT_CHOICE = Object.freeze({id: 'normal'});
const FEE_COPY = {
  btc: 'Fee rates are unavailable. Retry or use a custom fee.',
  eth: 'The network fee is unavailable. Retry to prepare this transaction.',
};
const EXPORT_FEE_TIMEOUT_MS = 15000;
const QUOTE_TIMEOUT_MS = 30000;

// Which fee the user can choose for this payment: FEE_KIND, or null (the fee is fixed by the network).
export const chosenFeeKind = ({source, target, route}) => {
  if (!source || target?.isConversion || route?.crossChain) return null;
  if (isEthereumChannel(source.channel)) return FEE_KIND.ETH;
  return channelKind(source.channel) === ELECTRUM && ['BTC', 'TESTNET'].includes(source.coin.id) && source.coin.fee == null ? FEE_KIND.BTC : null;
};

const maxRate = coin => coin?.max_fee_rate_per_byte ?? DEFAULT_MAX_FEE_RATE_PER_BYTE;

// The rates of now: {kind, tiers, automatic, baseFeePerGas, floor}. tiers: slow, normal, fast, or null
// (Ethereum gave only one automatic fee: there is nothing to choose). Throws {problem} (retry).
export const loadFeeQuote = async ({kind, source, minGasPriceGwei}) => {
  try {
    if (kind === FEE_KIND.BTC) {
      const rates = await withLimit(getRecommendedBTCFees(Boolean(source.coin.testnet), maxRate(source.coin)), QUOTE_TIMEOUT_MS);
      if (!rates) throw new Error('no rates');
      return {kind, tiers: FEE_TIERS.map(tier => ({feePerByte: rates[tier.btcKey]})), automatic: null};
    }
    const provider = getWeb3ProviderForNetwork(source.coin.network).InfuraProvider;
    return {kind, ...(await withLimit(getPlainSendFeeOptions(provider, minGasPriceGwei, channelKind(source.channel) === ERC20), QUOTE_TIMEOUT_MS))};
  } catch (e) {
    return fail(PROBLEM.FEE, FEE_COPY[kind], {retry: true, canUseCustom: kind === FEE_KIND.BTC});
  }
};

// The fee that a choice stands for, or null. choice: {id: 'slow' | 'normal' | 'fast'} or
// {id: 'custom', fee} (fee from checkCustomFee). BTC: {feePerByte}. ETH: {maxFeePerGas,
// maxPriorityFeePerGas, baseFeePerGas} in wei, as text.
export const feeOfChoice = (quote, choice = DEFAULT_CHOICE) => {
  if (choice.id === 'custom') return choice.fee ?? null;
  if (quote?.automatic) return {...quote.automatic, baseFeePerGas: quote.baseFeePerGas};
  const tier = quote?.tiers?.[FEE_TIERS.findIndex(t => t.id === choice.id)];
  if (!tier) return null;
  return quote.kind === FEE_KIND.ETH ? {...tier, baseFeePerGas: quote.baseFeePerGas} : {...tier};
};

export const gweiText = wei => (wei == null ? null : ethers.formatUnits(wei, 'gwei').replace(/\.0$/, ''));
const parseGwei = value => {
  const text = String(value ?? '').trim().replace(',', '.');
  if (!/^\d+(\.\d{1,9})?$/.test(text) || text.length > 40) return null;
  try {
    return ethers.parseUnits(text, 'gwei');
  } catch (e) {
    return null;
  }
};

// The custom fee page. entry: {rate} for BTC (sat/vB), {base, priority} for ETH (Gwei).
// {fee, message, baseMessage, priorityMessage}: fee is null until the entry is right. An empty field
// has no message.
export const checkCustomFee = ({quote, kind = quote?.kind, coin, entry}) => {
  if (kind === FEE_KIND.BTC) {
    const text = String(entry.rate ?? '').trim();
    if (!text) return {fee: null, message: null};
    if (/^\d+$/.test(text) && new BigNumber(text).isGreaterThan(maxRate(coin))) return {fee: null, message: 'Fee rate is too high.'};
    if (!/^\d+$/.test(text) || Number(text) < 1) return {fee: null, message: 'Enter a whole number of at least 1.'};
    return {fee: {feePerByte: Number(text)}, message: null};
  }
  const base = parseGwei(entry.base);
  const priority = parseGwei(entry.priority);
  const empty = value => !String(value ?? '').trim();
  if (base == null || priority == null || base <= BigInt(0)) {
    return {
      fee: null,
      message: null,
      baseMessage: !empty(entry.base) && (base == null || base <= BigInt(0)) ? 'Enter a number above 0.' : null,
      priorityMessage: !empty(entry.priority) && priority == null ? 'Enter a number of 0 or more.' : null,
    };
  }
  const maximum = base + priority;
  if (maximum < BigInt(quote?.floor ?? 0)) return {fee: null, message: `Use a total of at least ${gweiText(quote.floor)} Gwei.`};
  return {fee: {maxFeePerGas: maximum.toString(), maxPriorityFeePerGas: priority.toString(), baseFeePerGas: quote?.baseFeePerGas ?? null}, message: null};
};

const priceOf = (kind, fee) => BigInt(kind === FEE_KIND.BTC ? fee.feePerByte : fee.maxPriorityFeePerGas);

// "About 30 min" for the choice.
export const feeArrival = (quote, choice, kind = quote?.kind) => {
  const time = tier => tier[kind === FEE_KIND.BTC ? 'btcTime' : 'ethTime'];
  if (!quote?.tiers) return choice.id === 'custom' ? 'Can take a long time' : '1-5 minutes';
  if (choice.id !== 'custom') return time(FEE_TIERS.find(t => t.id === choice.id));
  for (let i = FEE_TIERS.length - 1; i >= 0; i -= 1) {
    if (priceOf(kind, choice.fee) >= priceOf(kind, quote.tiers[i])) return time(FEE_TIERS[i]);
  }
  return 'Can take a long time';
};

// The warning of a custom fee, or null: it still works.
export const feeWarning = (quote, choice, kind = quote?.kind) => {
  if (choice.id !== 'custom' || !choice.fee || !quote?.tiers) return null;
  const fast = quote.tiers[2];
  const effective = fee => {
    if (kind === FEE_KIND.BTC) return BigInt(fee.feePerByte);
    if (quote.baseFeePerGas == null) return BigInt(0);
    const price = BigInt(quote.baseFeePerGas) + BigInt(fee.maxPriorityFeePerGas);
    const maximum = BigInt(fee.maxFeePerGas);
    return price < maximum ? price : maximum;
  };
  if (effective(fast) > BigInt(0) && effective(choice.fee) > effective(fast) * BigInt(2)) return 'This fee is much higher than Fast.';
  if (priceOf(kind, choice.fee) < priceOf(kind, quote.tiers[0])) return 'It can take a long time to confirm.';
  // Ethereum: a maximum below the base fee of now waits until the market falls.
  if (kind === FEE_KIND.ETH && quote.baseFeePerGas != null && BigInt(choice.fee.maxFeePerGas) < BigInt(quote.baseFeePerGas)) return 'It can take a long time to confirm.';
  return null;
};

// Is the fee of an older quote too low for the same speed now? Ethereum: its maximum no longer covers the
// base fee of now and the tip. Bitcoin: the rate of that speed is higher now.
export const feeFellBehind = (quote, choice = DEFAULT_CHOICE, now) => {
  const old = feeOfChoice(quote, choice);
  const next = feeOfChoice(now, choice);
  if (!old || !next) return false;
  if (now.kind === FEE_KIND.BTC) return next.feePerByte > old.feePerByte;
  return now.baseFeePerGas != null && BigInt(old.maxFeePerGas) < BigInt(now.baseFeePerGas) + BigInt(old.maxPriorityFeePerGas);
};

// What a fee costs for a payment of a known size: {likely, maximum} in coins, or null. size: review.size
// ({bytes} or {gas, gasLimit}) of a review of the same payment.
export const feeCost = (kind, fee, size, quote = null) => {
  if (!fee || !size) return null;
  if (kind === FEE_KIND.BTC) {
    if (size.bytes == null) return null;
    const cost = new BigNumber(fee.feePerByte).multipliedBy(size.bytes).shiftedBy(-8).toFixed();
    return {likely: cost, maximum: cost};
  }
  if (size.gas == null || size.gasLimit == null) return null;
  const {likelyFee, fee: maximum} = plainSendFeeAmounts(size.gas, size.gasLimit, fee, fee.baseFeePerGas ?? quote?.baseFeePerGas);
  return {likely: likelyFee, maximum};
};

// ---------- a Verus coin that goes to Ethereum ----------

// Does this route pay the bridge fee? It does not depend on the amount.
export const hasExportFee = ({source, route}) => Boolean(source && route) && isVerusChannel(source.channel) && Boolean(route.exportTo) && route.addressType === ADDRESS_TYPE.ETHEREUM;

// {currencyId, amount}: the bridge and network fee together, in the chain's own coin. Throws {problem}.
export const loadExportFee = async ({source, target, route, account}) => {
  try {
    return await withLimit(
      estimateEthereumExportFee(channelSystem(source.channel), source.address ?? sourceAddressOf(account, source.coin, source.channel), {
        currency: currencyIdOf(source.coin),
        ...(target?.isConversion ? {convertto: target.currencyId} : {}),
        exportto: route.exportTo,
        ...(route.via ? {via: route.via} : {}),
        ...(route.preconvert ? {preconvert: true} : {}),
      }),
      EXPORT_FEE_TIMEOUT_MS,
    );
  } catch (e) {
    return fail(PROBLEM.FEE, 'Fee unavailable.', {retry: true});
  }
};

// The part of the amount that a conversion takes: 0.025%, or 0.05% through a basket. It comes out of
// the amount and is not paid on top.
export const conversionFee = (amount, route) => new BigNumber(amount).multipliedBy(route.via ? 0.0005 : 0.00025).decimalPlaces(8, BigNumber.ROUND_DOWN);
