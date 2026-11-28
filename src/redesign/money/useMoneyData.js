// Balances, prices and assets of the Money tab. Same redux data and refresh calls as the new Home
// (HomeScreen.js) and the old Home: no new wallet logic. The debug preview (demoMoney.js) can add
// sample prices and sample rows on top; 'live' leaves the data as it is.
import {useCallback, useMemo} from 'react';
import {useFocusEffect} from '@react-navigation/native';
import {useDispatch, useSelector, useStore} from 'react-redux';
import BigNumber from 'bignumber.js';
import {formatCurrency} from 'react-native-format-currency';
import {useObjectSelector} from '../../hooks/useObjectSelector';
import {conditionallyUpdateWallets} from '../../actions/actionDispatchers';
import {API_GET_BALANCES, API_GET_FIATPRICE, API_GET_INFO} from '../../utils/constants/intervalConstants';
import {USD} from '../../utils/constants/currencies';
import {extractLedgerData} from '../../utils/ledger/extractLedgerData';
import {rateFor, summarizeBalances} from '../logic/balances';
import {assetPresentation} from '../logic/assetPresentation';
import {coinsList} from '../../utils/CoinData/CoinsList';
import {DEMO_LONG_ASSETS, DEMO_PRICES} from './demoMoney';

const SAMPLE_PRICES = new Set(['prices', 'pending', 'empty', 'one', 'long']);

export function useMoneyData(preview = 'live') {
  const dispatch = useDispatch();
  const store = useStore();
  const coins = useObjectSelector(state => state.coins.activeCoinsForUser);
  const balances = useObjectSelector(state => extractLedgerData(state, 'balances', API_GET_BALANCES));
  const subWallets = useObjectSelector(state => state.coinMenus.allSubWallets);
  const rates = useObjectSelector(state => state.ledger.rates);
  const currency = useSelector(state => state.settings.generalWalletSettings.displayCurrency || USD);
  const showBalance = useSelector(state => state.coins.showBalance);

  // Refresh on focus, as Home: fiat price, balances and chain info for each coin.
  useFocusEffect(
    useCallback(() => {
      const list = [API_GET_FIATPRICE, API_GET_BALANCES, API_GET_INFO].flatMap(updateId =>
        (coins ?? []).map(coin => ({chainTicker: coin.id, updateId})),
      );
      conditionallyUpdateWallets(store.getState(), dispatch, list).catch(() => {});
    }, [coins, dispatch, store]),
  );

  return useMemo(() => {
    const sample = SAMPLE_PRICES.has(preview);
    const rate = id => rateFor(rates, id, currency) ?? (sample ? DEMO_PRICES[id] ?? null : null);
    let {assets, total} = summarizeBalances({coins, subWallets, balances, rate});
    const rows = assets.map(a => {
      const {name, ticker} = assetPresentation(a.coin);
      return {...a, key: a.coin.id, name, ticker, price: rate(a.coin.id)};
    });
    let shown = rows;
    // Paper O01: a new wallet. Only the first asset, with a zero balance.
    if (preview === 'empty') {
      const zero = new BigNumber(0);
      shown = rows.slice(0, 1).map(r => ({...r, crypto: zero, known: true, fiat: r.price != null ? zero : null}));
      total = zero;
    }
    if (preview === 'one') {
      shown = rows.slice(0, 1);
      total = shown.length && shown[0].known && shown[0].fiat != null ? shown[0].fiat : shown.length ? null : new BigNumber(0);
    }
    if (preview === 'long') {
      const extra = DEMO_LONG_ASSETS.map(d => {
        const crypto = new BigNumber(d.amount);
        // The catalogue coin gives the row its real logo and name, as a live row would have.
        const coin = Object.values(coinsList).find(c => c.display_ticker === d.catalogue);
        const look = coin ? {coin, ...assetPresentation(coin)} : {demo: d, name: d.name, ticker: d.name};
        return {key: d.id, ...look, crypto, known: true, price: d.price, fiat: crypto.multipliedBy(d.price)};
      });
      shown = [...rows, ...extra];
      if (total != null) total = extra.reduce((sum, d) => sum.plus(d.fiat), total);
    }
    // Hidden balances: the configured coin order, so the order does not tell which assets hold funds.
    if (!showBalance) shown = [...shown].sort((a, b) => (a.order ?? Infinity) - (b.order ?? Infinity));
    const [, , symbol] = formatCurrency({amount: '0.00', code: currency});
    return {assets: shown, total, currency, symbol: symbol || currency, showBalance, hasCoins: (coins ?? []).length > 0};
  }, [coins, subWallets, balances, rates, currency, showBalance, preview]);
}
