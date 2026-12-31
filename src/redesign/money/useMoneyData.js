// Balances, prices and transactions of the Money screens. Same redux data and refresh calls as the
// new Home (HomeScreen.js) and the old coin Overview: no new wallet logic.
import {useCallback, useEffect, useMemo, useRef, useSyncExternalStore} from 'react';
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
import {rateFor, summarizeBalances} from '../logic/balances';
import {assetPresentation, vrpcChain} from '../logic/assetPresentation';
import {ADDRESS_TYPE, completeConvertedCoins, followConversions, getConversions, openConversions, ownAddresses, subscribeConversions} from '../transfer/engine';
import {conversionRow} from './conversionRows';
import {bookLabel} from '../transfer/words';
import {coinTransactions, historyState, isBridgedFromEthereum, moneyTotal, pendingOf, placesOf} from './moneyLogic';
import {transactionChannels} from './transactionChannels';

const POLL_MS = 15000;
const ROWS_MS = 100;

const VETH_IDS = new Set(
  Object.values(coinsList)
    .filter(c => c.proto === 'vrsc' && c.display_ticker === 'vETH')
    .map(c => c.currency_id ?? c.id),
);

// The chain whose block explorer shows the coin's transactions: the chain of a PBaaS currency that is not a chain itself
// (of a coin that comes from Ethereum too, whose system is vETH), else null (the coin's own).
export function explorerSystemId(coin) {
  if (!coin.system_id || !coin.tags?.includes(IS_PBAAS) || coin.tags.includes(IS_PBAAS_ROOT)) return null;
  return vrpcChain(coin.system_id, coin.testnet)?.id ?? null;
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
      completeConvertedCoins({getState: store.getState, dispatch});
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

// What is known of the conversions of the open profile, and the names for their receivers. onRow(tx): this row is on the
// screen. follow(): reads the rows that were on the screen, only the ones that are not complete yet.
function useConversions() {
  const store = useStore();
  const accountHash = useSelector(state => state.authentication.activeAccount?.accountHash ?? null);
  const records = useSyncExternalStore(subscribeConversions, () => getConversions(accountHash));
  const own = useObjectSelector(state => ownAddresses(state, {addressType: ADDRESS_TYPE.VERUS}));
  const book = useSelector(state => state.addressBook?.addresses);
  const labelOf = useMemo(() => bookLabel(book), [book]);
  const seen = useRef(new Map());
  const timer = useRef(null);
  useEffect(() => {
    openConversions(accountHash);
    const rows = seen.current;
    return () => rows.clear();
  }, [accountHash]);
  useEffect(() => () => clearTimeout(timer.current), []);
  const follow = useCallback(() => {
    if (!seen.current.size) return;
    followConversions({rows: [...seen.current.values()], getState: store.getState}).then(() => completeConvertedCoins({getState: store.getState, dispatch: store.dispatch}));
  }, [store]);
  const onRow = useCallback(
    tx => {
      const systemId = tx.place?.channel?.split('.')[2];
      if (!tx.txid || !systemId || seen.current.has(tx.txid)) return;
      seen.current.set(tx.txid, {txid: tx.txid, systemId});
      // The rows of one screen go together.
      clearTimeout(timer.current);
      timer.current = setTimeout(follow, ROWS_MS);
    },
    [follow],
  );
  return {records, own, labelOf, onRow, follow};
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

  const conversions = useConversions();
  const {follow} = conversions;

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
        follow();
      };
      tick();
      const timer = setInterval(tick, POLL_MS);
      return () => clearInterval(timer);
    }, [coinId, dispatch, store, follow]),
  );

  const {records, own, labelOf, onRow} = conversions;
  return useMemo(() => {
    if (!coin) return null;
    const look = assetPresentation(coin);
    const places = placesOf({coin, subWallets, balances, mainAddress});
    const crypto = places.reduce((sum, p) => sum.plus(p.crypto), new BigNumber(0));
    const known = subWallets.length > 0 && places.every(p => p.known);
    const bridged = isBridgedFromEthereum(coin, VETH_IDS);
    const history = historyState(txLists, txErrors);
    // The place of each transaction list (same filter as txLists).
    const txPlaces = places.map((p, i) => ({...p, channel: subWallets[i].api_channels?.[API_GET_TRANSACTIONS]})).filter(p => p.channel != null);
    const rows = history === 'rows' ? coinTransactions(txLists, undefined, txPlaces) : [];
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
      transactions: rows.map(row => conversionRow(row, records[row.txid], {coin, own, labelOf, hidden: !showBalance})),
      // A row that is on the screen: its conversion is read from the chain.
      onRow,
      explorerSystemId: explorerSystemId(coin),
    };
  }, [coin, subWallets, balances, mainAddress, rate, symbol, showBalance, txLists, txErrors, records, own, labelOf, onRow]);
}
