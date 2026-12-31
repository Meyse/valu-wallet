// Balances, prices and transactions of the Money screens. Same redux data and refresh calls as the
// new Home (HomeScreen.js) and the old coin Overview: no new wallet logic.
import {useCallback, useMemo} from 'react';
import {useFocusEffect} from '@react-navigation/native';
import BigNumber from 'bignumber.js';
import {useDispatch, useSelector, useStore} from 'react-redux';
import {formatCurrency} from 'react-native-format-currency';
import {useObjectSelector} from '../../hooks/useObjectSelector';
import {conditionallyUpdateWallets} from '../../actions/actionDispatchers';
import {updateWalletData} from '../../actions/actions/wallet/dispatchers/WalletUpdates';
import {
  API_GET_ADDRESSES,
  API_GET_BALANCES,
  API_GET_FIATPRICE,
  API_GET_INFO,
  API_GET_TRANSACTIONS,
  IS_PBAAS,
  IS_PBAAS_ROOT,
} from '../../utils/constants/intervalConstants';
import {USD} from '../../utils/constants/currencies';
import {extractLedgerData} from '../../utils/ledger/extractLedgerData';
import {coinsList} from '../../utils/CoinData/CoinsList';
import {CoinDirectory} from '../../utils/CoinData/CoinDirectory';
import {rateFor, summarizeBalances} from '../logic/balances';
import {assetPresentation} from '../logic/assetPresentation';
import {coinTransactions, historyState, isBridgedFromEthereum, moneyTotal, pendingOf, placesOf} from './moneyLogic';

const POLL_MS = 15000;

const VETH_IDS = new Set(
  Object.values(coinsList)
    .filter(c => c.proto === 'vrsc' && c.display_ticker === 'vETH')
    .map(c => c.currency_id ?? c.id),
);

// The chain whose block explorer shows the coin's transactions: the system of a PBaaS currency
// that is not a chain itself (old Overview), else null (the coin's own).
export function explorerSystemId(coin) {
  try {
    if (coin.system_id && coin.tags?.includes(IS_PBAAS) && !coin.tags.includes(IS_PBAAS_ROOT)) {
      return CoinDirectory.findSystemCoinObj(coin.id).id;
    }
  } catch (e) {}
  return null;
}

const refresh = (store, dispatch, coinIds, updateIds) => {
  const list = updateIds.flatMap(updateId => coinIds.map(chainTicker => ({chainTicker, updateId})));
  conditionallyUpdateWallets(store.getState(), dispatch, list).catch(() => {});
};

export function useCurrency() {
  const currency = useSelector(state => state.settings.generalWalletSettings.displayCurrency || USD);
  const [, , symbol] = formatCurrency({amount: '0.00', code: currency});
  return {currency, symbol: symbol || currency};
}

// Money tab and Money details: every coin of the account with its amount and fiat value, and the
// Total Balance (sum of the priced assets; $0.00 when none has a price).
export function useMoneyOverview() {
  const dispatch = useDispatch();
  const store = useStore();
  const coins = useObjectSelector(state => state.coins.activeCoinsForUser);
  const balances = useObjectSelector(state => extractLedgerData(state, 'balances', API_GET_BALANCES));
  const subWallets = useObjectSelector(state => state.coinMenus.allSubWallets);
  const rates = useObjectSelector(state => state.ledger.rates);
  const showBalance = useSelector(state => state.coins.showBalance);
  const {currency, symbol} = useCurrency();

  useFocusEffect(
    useCallback(() => {
      refresh(store, dispatch, (coins ?? []).map(c => c.id), [API_GET_FIATPRICE, API_GET_BALANCES, API_GET_INFO]);
    }, [coins, dispatch, store]),
  );

  return useMemo(() => {
    const {assets} = summarizeBalances({coins, subWallets, balances, rate: id => rateFor(rates, id, currency)});
    const rows = assets.map(a => ({...a, key: a.coin.id, ...assetPresentation(a.coin)}));
    // Hidden balances: the configured order, so the order does not tell which assets hold funds.
    if (!showBalance) rows.sort((a, b) => a.order - b.order);
    return {assets: rows, total: moneyTotal(assets), symbol, showBalance};
  }, [coins, subWallets, balances, rates, currency, symbol, showBalance]);
}

// The channels of the coin's transaction update that are open and not busy. Same checks as the
// wallet's own refresh (WalletUpdates.js eligibleChannels) without the old coin-screen focus rule:
// that rule follows the old UI's active coin, which the redesign does not set.
function transactionChannels(state, coinId) {
  const update = state.updates.coinUpdateTracker?.[coinId]?.[API_GET_TRANSACTIONS];
  if (!update?.needs_update) return [];
  return [...new Set(update.channels ?? [])].filter(channelId => {
    const parent = channelId.split('.')[0];
    return !update.busy?.[channelId] && state[`channelStore_${parent}`]?.openCoinChannels?.[coinId];
  });
}

// Coin detail: header numbers, the places with funds and the transaction list of one coin.
export function useCoinDetail(coinId) {
  const dispatch = useDispatch();
  const store = useStore();
  const coin = useObjectSelector(state => (state.coins.activeCoinsForUser ?? []).find(c => c.id === coinId) ?? null);
  const subWallets = useObjectSelector(state => state.coinMenus.allSubWallets?.[coinId] ?? []);
  const balances = useObjectSelector(state => extractLedgerData(state, 'balances', API_GET_BALANCES, coinId));
  const rate = useSelector(state => rateFor(state.ledger.rates, coinId, state.settings.generalWalletSettings.displayCurrency || USD));
  const showBalance = useSelector(state => state.coins.showBalance);
  const {symbol} = useCurrency();
  // Only the first public address of the main (non-Verus) wallet, for its place row.
  const mainAddress = useSelector(state => {
    const main = (state.coinMenus.allSubWallets?.[coinId] ?? []).find(w => w.id === 'MAIN_WALLET');
    const channel = main?.api_channels?.[API_GET_ADDRESSES];
    const addresses = channel != null ? state.authentication.activeAccount?.keys?.[coinId]?.[channel]?.addresses : null;
    return Array.isArray(addresses) && typeof addresses[0] === 'string' ? addresses[0] : null;
  });
  // One entry per sub-wallet that has a transaction channel: its list (null until it loads) and
  // whether its last request failed.
  const txLists = useObjectSelector(state =>
    (state.coinMenus.allSubWallets?.[coinId] ?? [])
      .map(w => w.api_channels?.[API_GET_TRANSACTIONS])
      .filter(channel => channel != null)
      .map(channel => state.ledger.transactions?.[channel]?.[coinId] ?? null),
  );
  const txErrors = useObjectSelector(state =>
    (state.coinMenus.allSubWallets?.[coinId] ?? [])
      .map(w => w.api_channels?.[API_GET_TRANSACTIONS])
      .filter(channel => channel != null)
      .map(channel => state.errors?.[API_GET_TRANSACTIONS]?.[channel]?.[coinId] != null),
  );

  // On focus and every 15 s while the screen shows: the wallet's refresh skips this screen (it
  // follows the old UI's active coin). Each call still waits for expired data (needs_update), an
  // open channel and no request in flight, so data refreshes at the wallet's own pace and a failed
  // channel is tried again on the next tick.
  useFocusEffect(
    useCallback(() => {
      const tick = () => {
        refresh(store, dispatch, [coinId], [API_GET_FIATPRICE, API_GET_BALANCES, API_GET_INFO]);
        const state = store.getState();
        const channels = transactionChannels(state, coinId);
        if (channels.length) updateWalletData(state, dispatch, channels, coinId, API_GET_TRANSACTIONS).catch(() => {});
      };
      tick();
      const timer = setInterval(tick, POLL_MS);
      return () => clearInterval(timer);
    }, [coinId, dispatch, store]),
  );

  return useMemo(() => {
    if (!coin) return null;
    const look = assetPresentation(coin);
    const places = placesOf({coin, subWallets, balances, mainAddress});
    const crypto = places.reduce((sum, p) => sum.plus(p.crypto), new BigNumber(0));
    const known = subWallets.length > 0 && places.every(p => p.known);
    const bridged = isBridgedFromEthereum(coin, VETH_IDS);
    const history = historyState(txLists, txErrors);
    // The place of each transaction list (same filter as txLists).
    const txPlaces = places.filter((_, i) => subWallets[i].api_channels?.[API_GET_TRANSACTIONS] != null);
    return {
      coin,
      ...look,
      crypto,
      known,
      fiat: rate != null ? crypto.multipliedBy(rate) : null,
      rate,
      symbol,
      showBalance,
      places,
      // Verus Mobile drops the pending mark on a bridged asset (SignedInAssetHeader.js).
      pending: bridged ? null : pendingOf(subWallets, balances),
      bridged,
      // 'rows' | 'empty' | 'loading' | 'error'
      history,
      transactions: history === 'rows' ? coinTransactions(txLists, undefined, txPlaces) : [],
      explorerSystemId: explorerSystemId(coin),
    };
  }, [coin, subWallets, balances, mainAddress, rate, symbol, showBalance, txLists, txErrors]);
}
