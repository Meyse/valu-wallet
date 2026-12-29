// What the user can pay an invoice with: one option for each currency, address and conversion route of
// the open profile that the invoice takes and that holds enough. The rules are the ones of the old list
// (FundSourceSelect/FundSourceSelectList.js), with one correction of Verus Mobile: a basket that is the
// asked or the paid currency itself is no route.
import BigNumber from 'bignumber.js';
import {API_SEND, IS_PBAAS, VRPC} from '../../../utils/constants/intervalConstants';
import {getAddressBalances, getInvoiceSourceOptions} from '../../../utils/api/channels/vrpc/callCreators';
import {isNetworkFailure} from '../../credentials/credentialRequests';
import {problemError} from '../problems';
import {amountText, coinsOf, satsOf} from '../amounts';
import {resultOf, rootCoinOf} from './invoice';

// The least network fee of a payment, in satoshis of the network's own currency (preflight.js and
// createBurnChangePriceTransaction.js have the real ones). An address with less cannot pay at all.
const LEAST_FEE = {own: 10000, token: 20000, converts: 35000, burn: 30000};

const channelOf = wallet => {
  const [kind, address, network] = String(wallet?.api_channels?.[API_SEND] ?? '').split('.');
  return kind === VRPC && address && network ? {address, network} : null;
};

// The routes that the invoice takes, whatever the balances are. converters: {network: [converter]}.
export function routesOf({view, definition, coins, subWallets, converters}) {
  // An invoice that neither converts nor ends may be paid from any network: the payment is sent on.
  const sendsOn = !view.burn && !view.converts && view.expiryHeight == null && view.systems.includes(view.root);
  const routes = [];
  for (const coin of coins) {
    for (const wallet of subWallets[coin.id] || []) {
      const channel = channelOf(wallet);
      if (!channel) continue;
      const {address, network} = channel;
      const here = view.systems.includes(network) && (!view.burn || network === definition.systemid);
      if (!here && !sendsOn) continue;
      const base = {coin, wallet, address, network, channelId: wallet.api_channels[API_SEND], exportTo: here ? null : view.root, sats: view.sats, via: null, viaName: null, converts: false};
      if (coin.currency_id === view.currencyId) {
        routes.push({...base, key: `${coin.id}|${wallet.id}`});
        continue;
      }
      if (!view.converts || !Array.isArray(converters?.[network])) continue;
      for (const converter of converters[network]) {
        const amount = converter?.sourceamounts?.[coin.currency_id];
        const basket = converter?.lastnotarization?.currencyid;
        if (amount == null || !basket || converter[basket]?.systemid !== network) continue;
        const detour = basket !== coin.currency_id && basket !== view.currencyId;
        routes.push({
          ...base,
          key: `${coin.id}|${wallet.id}|${basket}`,
          converts: true,
          // Up to the next satoshi: never less than the invoice needs.
          sats: view.sats == null ? null : new BigNumber(amount).multipliedBy(100000000).integerValue(BigNumber.ROUND_CEIL).toFixed(0),
          via: detour ? basket : null,
          viaName: detour ? converter.fullyqualifiedname : null,
        });
      }
    }
  }
  return routes;
}

const leastFee = r => (r.converts ? LEAST_FEE.converts : r.exportTo ? LEAST_FEE.token : r.burn ? LEAST_FEE.burn : r.coin.currency_id === r.network ? LEAST_FEE.own : LEAST_FEE.token);

// balances: {network|address: {currency id: coins}}. short: null, 'amount' or 'fee'.
export function withBalance(route, balances, burn = false) {
  const own = balances[`${route.network}|${route.address}`] ?? {};
  const balance = satsOf(own[route.coin.currency_id] ?? 0);
  const fee = leastFee({...route, burn});
  const feeInAmount = route.coin.currency_id === route.network;
  const need = new BigNumber(route.sats ?? 1).plus(feeInAmount ? fee : 0);
  const short = balance.isLessThan(need) ? 'amount' : !feeInAmount && satsOf(own[route.network] ?? 0).isLessThan(fee) ? 'fee' : null;
  return {...route, balance: balance.toFixed(0), short};
}

const funds = (title, text) => problemError({kind: 'funds', final: false, retry: true, title, text});

// Why nothing can pay, in plain words.
export function noFunds({view, ticker, options}) {
  const what = view.burn ? 'burn' : 'pay';
  const asked = view.sats ? `${amountText(view.sats)} ${ticker}` : ticker;
  const asks = `This invoice asks you to ${what} ${asked}`;
  const lacksFee = options.find(o => o.short === 'fee');
  if (lacksFee) {
    const own = rootCoinOf(view.testnet).system_id === lacksFee.network ? rootCoinOf(view.testnet).display_ticker : 'the currency of its network';
    return funds('No funds for the network fee', `You have enough ${lacksFee.coin.display_ticker}, but a payment also needs a little ${own} for the network fee. Add some, then try again.`);
  }
  const best = options.filter(o => !o.converts && new BigNumber(o.balance).isGreaterThan(0)).sort((a, b) => new BigNumber(b.balance).comparedTo(a.balance))[0];
  if (best) return funds('Balance too low', `${asks} and a network fee. You have ${amountText(best.balance)} ${best.coin.display_ticker}. Add funds, then try again.`);
  return funds('No funds for this invoice', `${asks}. This profile has nothing that can ${what} it. Add funds, then try again.`);
}

const byBest = (a, b) => Number(a.converts) - Number(b.converts) || Number(!!a.exportTo) - Number(!!b.exportTo) || a.order - b.order || new BigNumber(a.sats ?? 0).comparedTo(b.sats ?? 0) || new BigNumber(b.balance).comparedTo(a.balance);

// The options that can pay, the best first: {options, routesFailed}. routesFailed: the conversion routes
// could not be looked up. Throws a problem when nothing can pay.
export async function payOptions({view, definition, ticker, state}) {
  const coins = state.coins?.activeCoinsForUser ?? [];
  const subWallets = state.coinMenus?.allSubWallets ?? {};
  const pbaas = coins.filter(c => c.tags?.includes(IS_PBAAS));
  let converters = {};
  let routesError = null;
  if (view.converts) {
    try {
      const found = await getInvoiceSourceOptions(view.currencyId, view.sats == null ? 0 : coinsOf(view.sats).toNumber(), view.systems, pbaas.map(c => c.currency_id), view.slippage);
      converters = Object.fromEntries(found.entries());
    } catch (e) {
      routesError = e;
    }
  }
  const routes = routesOf({view, definition, coins: pbaas, subWallets, converters});
  const places = [...new Set(routes.map(r => `${r.network}|${r.address}`))];
  const failed = [];
  const balances = Object.fromEntries(
    await Promise.all(
      places.map(async place => {
        const [network, address] = place.split('|');
        try {
          return [place, resultOf(await getAddressBalances(network, [address])).currencybalance ?? {}];
        } catch (e) {
          failed.push(e);
          return [place, {}];
        }
      }),
    ),
  );
  const all = routes.map((r, order) => ({...withBalance(r, balances, view.burn), order}));
  const options = all.filter(o => !o.short).sort(byBest);
  if (!options.length) {
    // Not known is not "no funds".
    const unknown = routesError ?? failed[0];
    if (unknown) throw isNetworkFailure(unknown) ? unknown : Object.assign(new Error('Network Error'), {code: 'ERR_NETWORK'});
    throw noFunds({view, ticker, options: all});
  }
  return {options, routesFailed: !!routesError};
}
