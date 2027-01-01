// Shared by the parts of the send and convert engine: channels, currency names, prices. No UI, no
// network. Nothing in this folder logs: addresses, amounts and transactions are sensitive.
import BigNumber from 'bignumber.js';
import {formatCurrency} from 'react-native-format-currency';
import {CoinDirectory} from '../../../utils/CoinData/CoinDirectory';
import {coinsList} from '../../../utils/CoinData/CoinsList';
import {validateLookupBinding} from '../../../utils/api/channels/verusid/requests/lookupBinding';
import {USD} from '../../../utils/constants/currencies';
import {DLIGHT_PRIVATE, ELECTRUM, ERC20, ETH, VRPC} from '../../../utils/constants/intervalConstants';
import {ETH_CONTRACT_ADDRESS} from '../../../utils/constants/web3Constants';
import {assetPresentation} from '../../logic/assetPresentation';
import {rateFor} from '../../logic/balances';

export const MODE = Object.freeze({SEND: 'send', CONVERT: 'convert'});

// A channel is "eth", "erc20", "electrum", "dlight_private" or "vrpc.<address>.<system>".
export const channelKind = channel => String(channel ?? '').split('.')[0];
export const channelAddress = channel => String(channel ?? '').split('.')[1] ?? null;
export const channelSystem = channel => String(channel ?? '').split('.')[2] ?? null;
export const isPrivateChannel = channel => channelKind(channel) === DLIGHT_PRIVATE;
export const isEthereumChannel = channel => [ETH, ERC20].includes(channelKind(channel));
export const isVerusChannel = channel => channelKind(channel) === VRPC;
// The channels that can convert and send to another network.
export const isConversionChannel = channel => isVerusChannel(channel) || isEthereumChannel(channel);
export const SEND_CHANNELS = new Set([VRPC, ETH, ERC20, ELECTRUM, DLIGHT_PRIVATE]);

// The address that the preflight and the signing code take for this channel, or null.
export const sourceAddressOf = (account, coin, channel) => {
  const key = isVerusChannel(channel) ? channel : channelKind(channel);
  return account?.keys?.[coin?.id]?.[key]?.addresses?.[0] ?? null;
};

export const currencyIdOf = coin => coin?.currency_id || coin?.id || null;

export const lookupCoin = id => {
  if (!id) return null;
  try {
    return CoinDirectory.findCoinObj(id);
  } catch (e) {
    // A contract address in another case.
    return /^0x/i.test(id)
      ? Object.values(CoinDirectory.coins || {}).find(coin => coin.currency_id?.toLowerCase() === id.toLowerCase()) ?? null
      : null;
  }
};

// The name that a node gives for a currency or a VerusID, or null when it is the name of another one: the address is made
// from the name.
export const checkedName = (systemId, id, name) => {
  try {
    validateLookupBinding(systemId, id, id, name, 'name');
    return name;
  } catch (e) {
    return null;
  }
};

// {coinId, name, ticker, logoId, badgeTicker} of a currency. One that the wallet does not know has the
// name that the network gives it: `currency.parent`, where the first part is its own name. A bridge
// keeps the full name ("Bridge" alone names no currency).
export const currencyDisplay = (currencyId, fallback = null) => {
  const coin = lookupCoin(currencyId);
  if (coin) return {coinId: coin.id, ...assetPresentation(coin)};
  const name = String(fallback || currencyId || 'Unknown currency');
  const first = name.split('.')[0];
  const ticker = /^bridge$/i.test(first) ? name : first || name;
  return {coinId: currencyId, name, ticker, logoId: currencyId, badgeTicker: null};
};

// The Verus chain that an Ethereum network bridges to, and its own chain name.
export const rootVerusCoin = testnet => (testnet ? coinsList.VRSCTEST : coinsList.VRSC);
export const networkOf = channelOrCoin => {
  const {coin, channel} = channelOrCoin;
  if (isEthereumChannel(channel)) return {id: '.eth', name: coin?.testnet ? 'Ethereum (testnet)' : 'Ethereum', logoId: 'ETH'};
  const id = channelSystem(channel) || coin?.system_id || coin?.id;
  const display = currencyDisplay(id, coin?.display_name);
  return {id, name: display.name, logoId: display.logoId};
};

export const isNativeEth = currencyId => String(currencyId).toLowerCase() === ETH_CONTRACT_ADDRESS;

// Fiat values, from the prices that the wallet already holds. Nothing is fetched here.
export const moneyOf = state => {
  const currency = state.settings?.generalWalletSettings?.displayCurrency || USD;
  const rates = state.ledger?.rates;
  const rate = coinId => {
    const value = coinId == null ? null : rateFor(rates, coinId, currency);
    const price = new BigNumber(value ?? NaN);
    return price.isFinite() && price.isGreaterThan(0) ? price : null;
  };
  const rateOfCurrency = currencyId => rate(lookupCoin(currencyId)?.id ?? currencyId);
  // "$228.52", "less than $0.01", or null when the price is not known.
  const format = value => {
    if (value == null) return null;
    const amount = new BigNumber(value);
    if (!amount.isFinite() || amount.isNegative()) return null;
    const text = v => formatCurrency({amount: v, code: currency})[0];
    if (amount.isGreaterThan(0) && amount.isLessThan(0.005)) return `less than ${text('0.01')}`;
    return text(amount.decimalPlaces(2, BigNumber.ROUND_HALF_UP).toFixed(2));
  };
  const valueOf = (amount, currencyId) => {
    const price = rateOfCurrency(currencyId);
    return price == null || amount == null ? null : new BigNumber(amount).multipliedBy(price);
  };
  return {
    currency,
    rate,
    rateOfCurrency,
    format,
    valueOf,
    textOf: (amount, currencyId) => format(valueOf(amount, currencyId)),
  };
};

export const deepFreeze = value => {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    Object.values(value).forEach(deepFreeze);
  }
  return value;
};

// Rejects after ms; the work itself goes on, and its late answer is dropped by the caller.
export const withLimit = (promise, ms, message = 'Network request timed out') => {
  let timer;
  return Promise.race([
    promise,
    new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error(message)), ms);
    }),
  ]).finally(() => clearTimeout(timer));
};
