// What the user can send or convert: every coin with its addresses ("cards" in the wallet's data), the
// amount on each, and why one cannot be used now. Read from the redux state; no request.
import BigNumber from 'bignumber.js';
import {CONVERSION_DISABLED} from '../../../../env/index';
import {withoutHiddenAssets} from '../../../utils/CoinData/hiddenAssets';
import {WALLET_APP_SEND} from '../../../utils/constants/apps';
import {API_GET_BALANCES, API_SEND, DLIGHT_PRIVATE} from '../../../utils/constants/intervalConstants';
import {extractLedgerData} from '../../../utils/ledger/extractLedgerData';
import {extractDisplaySubWallets} from '../../../utils/subwallet/extractSubWallets';
import {isIdWallet, isPrivateWallet} from '../../money/moneyLogic';
import {assetPresentation} from '../../logic/assetPresentation';
import {channelAddress, channelSystem, isConversionChannel, isPrivateChannel, isVerusChannel, channelKind, MODE, moneyOf, networkOf, SEND_CHANNELS, sourceAddressOf} from './core';
import {ADDRESS_TYPE, addressTypeOf, isPrivateRecipient, ownAddressType, shortAddress} from './addressType';

// Why a source cannot be used now.
export const SOURCE_STATE = Object.freeze({
  READY: 'ready',
  EMPTY: 'empty', // no confirmed balance
  LOADING: 'loading', // the balance is not known yet
  SYNCING: 'syncing', // the private address reads the chain (syncPercent)
});

// How far the light wallet is, 0 to 100, while it syncs. null when it is ready or does not say.
export const privateSyncPercent = info => {
  const percent = info?.percent == null ? NaN : Number(info.percent);
  return Number.isFinite(percent) && percent >= 0 && percent < 100 ? percent : null;
};

// Only confirmed funds can be spent, on every channel.
const confirmedOf = entry => {
  if (entry == null) return null;
  const value = new BigNumber(BigNumber.isBigNumber(entry) ? entry : entry.confirmed ?? NaN);
  return value.isFinite() ? value : null;
};

const titleOf = (coin, card, address) => {
  if (isPrivateWallet(card)) return 'Private';
  if (isIdWallet(card)) return card.name;
  return address ? shortAddress(address) : assetPresentation(coin).name;
};

// Only the private address pays a private address. Every other one can pay any address of its network.
export const canPay = (channel, address) => !isPrivateRecipient(address) || isPrivateChannel(channel);

// One source: {coin, card, channel, address, kind, title, chain, balance, state, syncPercent}.
// kind: 'private' | 'verusid' | 'address'. balance: exact text, the confirmed amount.
const sourceOf = (state, account, coin, card, balances) => {
  const channel = card.api_channels?.[API_SEND];
  if (!channel || !SEND_CHANNELS.has(channelKind(channel)) || !card.compatible_apps?.includes(WALLET_APP_SEND)) return null;
  const address = sourceAddressOf(account, coin, channel);
  const balance = confirmedOf(balances?.[coin.id]?.[card.id]);
  const syncPercent = isPrivateChannel(channel) ? privateSyncPercent(state.ledger?.info?.[DLIGHT_PRIVATE]?.[coin.id]) : null;
  return {
    coin,
    card,
    channel,
    address,
    kind: isPrivateWallet(card) ? 'private' : isIdWallet(card) ? 'verusid' : 'address',
    title: titleOf(coin, card, address),
    chain: networkOf({coin, channel}),
    balance: balance ? balance.toFixed() : '0',
    syncPercent,
    state: balance == null ? SOURCE_STATE.LOADING : !balance.isGreaterThan(0) ? SOURCE_STATE.EMPTY : syncPercent != null ? SOURCE_STATE.SYNCING : SOURCE_STATE.READY,
  };
};

export const isReady = source => source?.state === SOURCE_STATE.READY;

const byBalance = (a, b) => new BigNumber(b.balance).comparedTo(a.balance);

// The coins to choose from, the largest value first (coins without a price by amount, after them):
//   [{coin, id, name, ticker, logoId, badgeTicker, total, fiat, fiatText, sources, ready}]
// sources: with funds, ready or still syncing. ready: the ones that can be used now.
// mode: MODE.CONVERT keeps the coins and addresses that can convert.
// identityAddress: only the addresses of this VerusID (its page opened the sheet).
// scan: {address, coinId}: only what can pay that request.
// all: also the coins without funds (for "why can I not send this").
// While balances are hidden, `hidden` is true and the order is the user's own: the order must not say
// which coins hold funds. The screen shows "***" for total and fiat.
export const transferAssets = (state, {mode = MODE.SEND, identityAddress = null, scan = null, all = false} = {}) => {
  const account = state.authentication?.activeAccount;
  if (!account || (mode === MODE.CONVERT && CONVERSION_DISABLED)) return {assets: [], hidden: state.coins?.showBalance === false};
  const cards = extractDisplaySubWallets(state);
  const balances = extractLedgerData(state, 'balances', API_GET_BALANCES);
  const money = moneyOf(state);
  const scanType = scan?.address ? addressTypeOf(scan.address) : null;
  const hidden = state.coins?.showBalance === false;

  const assets = withoutHiddenAssets(state.coins?.activeCoinsForUser ?? [])
    .filter(coin => {
      if (!scan) return true;
      if (scan.coinId) return coin.id === scan.coinId;
      return !scan.address || scanType === ADDRESS_TYPE.PRIVATE || ownAddressType(coin) === scanType;
    })
    .map((coin, order) => {
      const sources = (cards[coin.id] ?? [])
        .map(card => sourceOf(state, account, coin, card, balances))
        .filter(Boolean)
        .filter(s => mode !== MODE.CONVERT || isConversionChannel(s.channel))
        .filter(s => !identityAddress || (isVerusChannel(s.channel) && channelAddress(s.channel) === identityAddress))
        .filter(s => !scan?.address || canPay(s.channel, scan.address))
        .sort(byBalance);
      const funded = sources.filter(s => s.state === SOURCE_STATE.READY || s.state === SOURCE_STATE.SYNCING);
      const total = funded.reduce((sum, s) => sum.plus(s.balance), new BigNumber(0));
      const rate = money.rate(coin.id);
      const fiat = rate ? total.multipliedBy(rate) : null;
      return {
        id: coin.id,
        coin,
        ...assetPresentation(coin),
        order,
        total: total.toFixed(),
        fiat: fiat ? fiat.toFixed() : null,
        fiatText: money.format(fiat),
        sources: all ? sources : funded,
        ready: funded.filter(isReady),
      };
    })
    .filter(asset => all || asset.sources.length > 0);

  assets.sort((a, b) => {
    if (hidden) return a.order - b.order;
    if (a.fiat != null && b.fiat != null) return new BigNumber(b.fiat).comparedTo(a.fiat) || a.order - b.order;
    if ((a.fiat != null) !== (b.fiat != null)) return a.fiat != null ? -1 : 1;
    return new BigNumber(b.total).comparedTo(a.total) || a.order - b.order;
  });
  return {assets, hidden};
};

// The search of the list: name, ticker or id.
export const matchesAsset = (asset, query) => {
  const text = String(query ?? '').trim().toLowerCase();
  return !text || [asset.name, asset.ticker, asset.id].some(v => String(v ?? '').toLowerCase().includes(text));
};

// What an entry point can offer: {canSend, canConvert, reason}. For one coin, or for the whole wallet.
// reason (when it cannot send): 'empty' | 'loading' | 'syncing' | 'none'.
export const transferAvailability = (state, {coinId = null, identityAddress = null} = {}) => {
  const pick = mode => transferAssets(state, {mode, identityAddress, all: true}).assets.filter(a => coinId == null || a.id === coinId);
  const send = pick(MODE.SEND);
  const canSend = send.some(a => a.ready.length > 0);
  const states = send.flatMap(a => a.sources.map(s => s.state));
  return {
    canSend,
    canConvert: pick(MODE.CONVERT).some(a => a.ready.length > 0),
    reason: canSend
      ? null
      : states.includes(SOURCE_STATE.SYNCING)
        ? 'syncing'
        : states.includes(SOURCE_STATE.LOADING)
          ? 'loading'
          : states.length > 0
            ? 'empty'
            : 'none',
  };
};

// The source that a page starts with: the given address, else the ready one with the most.
export const defaultSource = (asset, cardId = null) => asset?.ready.find(s => s.card.id === cardId) ?? asset?.ready[0] ?? null;

// The same source with its balance of now, or null when it is gone (a switch of profile, a removed coin).
export const currentSource = (state, source) => {
  const asset = transferAssets(state, {all: true}).assets.find(a => a.id === source?.coin?.id);
  return asset?.sources.find(s => s.channel === source.channel && s.address === source.address) ?? null;
};

// The user's own addresses that a route can pay: "To: You" and "Send to self".
// [{address, name, title, coinId}]: name is the VerusID name, or null.
export const ownAddresses = (state, route) => {
  const account = state.authentication?.activeAccount;
  const found = new Map();
  if (route?.addressType === ADDRESS_TYPE.ETHEREUM) {
    for (const [coinId, keys] of Object.entries(account?.keys ?? {})) {
      for (const address of [...(keys?.eth?.addresses ?? []), ...(keys?.erc20?.addresses ?? [])]) {
        if (addressTypeOf(address) === ADDRESS_TYPE.ETHEREUM && !found.has(address.toLowerCase())) {
          found.set(address.toLowerCase(), {address, name: null, title: shortAddress(address), coinId});
        }
      }
    }
  } else if (route?.addressType === ADDRESS_TYPE.VERUS) {
    for (const [coinId, cards] of Object.entries(state.coinMenus?.allSubWallets ?? {})) {
      for (const card of cards ?? []) {
        const address = isVerusChannel(card.channel) && channelSystem(card.channel) ? channelAddress(card.channel) : null;
        if (!address || found.has(address)) continue;
        const name = isIdWallet(card) ? card.name : null;
        found.set(address, {address, name, title: name ?? shortAddress(address), coinId});
      }
    }
  }
  return [...found.values()];
};

export const isOwnAddress = (state, route, address) =>
  address != null &&
  ownAddresses(state, route).some(own => (route.addressType === ADDRESS_TYPE.ETHEREUM ? own.address.toLowerCase() === String(address).toLowerCase() : own.address === address));
