// The estimates of a conversion: every basket that can do it, the best one, the market price, and a
// smaller amount that loses less. One object for one source and one target on one network. It asks the
// node, and answers for an older amount are dropped. No React: hooks.js has useQuotes.
import BigNumber from 'bignumber.js';
import {estimateConversion} from '../../../utils/api/channels/vrpc/requests/estimateConversion';
import {amountDecimals} from './amounts';
import {isEthereumChannel, withLimit} from './core';
import {firstRoute, MAX_ESTIMATED_ROUTES, pickEstimateRoutes, routeName} from './routes';
import {problem, PROBLEM} from './problems';
import {rankRoutes, sampleAmount, slippageLevel, slippageOf, slippageText, SLIPPAGE, smallerAmount} from './price';

const TYPING_MS = 280;
const SUGGESTION_MS = 300;
const ESTIMATE_TIMEOUT_MS = 15000;

export const QUOTE = Object.freeze({
  IDLE: 'idle', // no amount yet
  LOADING: 'loading',
  READY: 'ready',
  FAILED: 'failed', // no estimate: the page can go on, the review tries again
  LAUNCH: 'launch', // before the launch: the price is set then, nobody knows it now
});

// {output, rough}, or null. output: exact text of the node. rough: from the last price of the node, for
// an Ethereum coin whose estimate got no answer; it does not know the slippage.
export const estimateRoute = async ({estimateSource, source, target, route, amount}) => {
  const rough = () => {
    const price = new BigNumber(route.price ?? NaN);
    return isEthereumChannel(source.channel) && price.isFinite() && price.isGreaterThan(0) ? {output: price.multipliedBy(amount).decimalPlaces(8, BigNumber.ROUND_DOWN).toFixed(), rough: true} : null;
  };
  if (!estimateSource?.currencyId) return rough();
  try {
    const response = await withLimit(
      estimateConversion(estimateSource.systemId, estimateSource.currencyId, target.currencyId, new BigNumber(amount), route.via ?? undefined, route.preconvert || undefined),
      ESTIMATE_TIMEOUT_MS,
    );
    const result = response?.result;
    const output = new BigNumber(result?.estimatedcurrencyout ?? NaN);
    const other = result?.outputcurrencyid != null && result.outputcurrencyid !== target.currencyId;
    if (response?.error || other || !output.isFinite() || output.isNegative()) return rough();
    return {output: output.toFixed(), rough: false};
  } catch (e) {
    return rough();
  }
};

// source, target: a network of loadTargets (target.networks[i]). estimateSource: from loadTargets.
// rate: the price of the paid coin in the display currency, or null (the size of the market sample).
export const createQuotes = ({source, target, estimateSource, rate = null, estimate = estimateRoute}) => {
  const {routes} = target;
  const decimals = amountDecimals({coin: source.coin, isConversion: true});
  const byKey = Object.fromEntries(routes.map(r => [r.key, r]));
  const ask = (route, amount) => estimate({estimateSource, source, target, route, amount});
  const listeners = new Set();
  const market = new Map(); // route key: price, or null while it loads or when it failed
  let amount = null;
  let picked = null;
  let pages = 1;
  let results = {};
  let pending = new Set();
  let suggestion = null; // {for: `${route}|${amount}`, amount, percentText}
  let run = 0; // one for each amount
  let typing = null;
  let suggesting = null;
  let closed = false;
  let state = null;

  const launch = routes.length > 0 && routes.every(r => r.preconvert);

  const selected = () => {
    if (picked && (picked in results || !Object.keys(results).length)) return byKey[picked];
    return rankRoutes(routes, results).find(r => r.best)?.route ?? byKey[picked] ?? firstRoute(target);
  };

  const build = () => {
    const route = selected();
    const answered = Object.keys(results).length;
    const found = route ? results[route.key] : null;
    const marketPrice = (route && market.get(route.key)) ?? null;
    const status = launch ? QUOTE.LAUNCH : amount == null ? QUOTE.IDLE : found ? QUOTE.READY : answered ? QUOTE.FAILED : QUOTE.LOADING;
    const percent = found && !found.rough ? slippageOf({amount, output: found.output, marketPrice}) : null;
    const remaining = Math.max(0, routes.length - answered);
    return Object.freeze({
      status,
      amount,
      route,
      routeName: routeName(route),
      picked: picked != null,
      output: found?.output ?? null,
      rough: found?.rough ?? false,
      problem: status === QUOTE.FAILED ? problem(PROBLEM.ROUTE, 'Estimate unavailable.') : null,
      marketPrice,
      percent: percent?.toFixed() ?? null,
      percentText: slippageText(percent),
      level: slippageLevel(percent),
      // "Price and route". best: 'Best price', or 'Best so far' while baskets are not checked.
      rows: rankRoutes(routes, results).map(r => ({...r, key: r.route.key, name: routeName(r.route), selected: r.route.key === route?.key})),
      total: routes.length,
      checked: answered,
      nextCount: status === QUOTE.IDLE || launch ? 0 : Math.min(MAX_ESTIMATED_ROUTES, remaining),
      checkingMore: answered > 0 && pending.size > 0,
      bestLabel: remaining > 0 ? 'Best so far' : 'Best price',
      suggestion: suggestion && suggestion.for === `${route?.key}|${amount}` ? {amount: suggestion.amount, percentText: suggestion.percentText} : null,
    });
  };
  const emit = () => {
    if (closed) return;
    state = build();
    listeners.forEach(l => l());
  };

  // The price of a very small trade on the route, once for each route.
  const loadMarket = async route => {
    if (!route || route.preconvert || market.has(route.key)) return;
    market.set(route.key, null);
    const sample = sampleAmount(rate, decimals);
    const found = await ask(route, sample);
    if (closed) return;
    const price = found && !found.rough ? new BigNumber(found.output).dividedBy(sample) : null;
    if (price?.isGreaterThan(0)) market.set(route.key, price.toFixed());
    else market.delete(route.key);
    settled();
  };

  const suggest = () => {
    clearTimeout(suggesting);
    const {route, percent, level, marketPrice} = state;
    if (level !== SLIPPAGE.WARNING && level !== SLIPPAGE.DANGER) return;
    const key = `${route.key}|${amount}`;
    if (suggestion?.for === key) return;
    const candidate = smallerAmount(amount, percent, decimals);
    if (!candidate) return;
    suggesting = setTimeout(async () => {
      suggestion = {for: key, amount: null, percentText: null};
      const found = await ask(route, candidate);
      if (closed || suggestion?.for !== key) return;
      const measured = found && !found.rough ? slippageOf({amount: candidate, output: found.output, marketPrice}) : null;
      // The measured loss, never the one that the formula aimed for.
      suggestion = measured?.isLessThan(percent) ? {for: key, amount: candidate, percentText: slippageText(measured)} : {for: key, amount: null, percentText: null};
      emit();
    }, SUGGESTION_MS);
  };

  const settled = () => {
    emit();
    suggest();
  };

  const load = async () => {
    const missing = pickEstimateRoutes(routes, picked, pages * MAX_ESTIMATED_ROUTES).filter(r => !(r.key in results) && !pending.has(r.key));
    if (!missing.length) return;
    const mine = run;
    const asked = amount;
    missing.forEach(r => pending.add(r.key));
    emit();
    const answers = await Promise.all(missing.map(r => ask(r, asked)));
    if (closed || mine !== run) return;
    missing.forEach((r, i) => {
      results[r.key] = answers[i];
      pending.delete(r.key);
    });
    settled();
    loadMarket(selected());
  };

  state = build();

  return {
    subscribe: listener => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    getState: () => state,
    // The exact coin amount of the entry (amounts.js), or null / '' without a valid one.
    setAmount: next => {
      const value = next ? new BigNumber(next) : null;
      const text = value?.isFinite() && value.isGreaterThan(0) ? value.toFixed() : null;
      if (text === amount || closed) return;
      amount = text;
      run += 1;
      results = {};
      pending = new Set();
      pages = 1;
      clearTimeout(typing);
      clearTimeout(suggesting);
      emit();
      if (amount != null && !launch) typing = setTimeout(load, TYPING_MS);
    },
    // A route of `rows`; null goes back to the best one.
    pickRoute: key => {
      picked = key != null && byKey[key] ? key : null;
      settled();
      loadMarket(selected());
    },
    checkMore: () => {
      if (closed || launch || amount == null || pending.size || state.nextCount === 0) return;
      pages += 1;
      load();
    },
    // After a failed estimate.
    retry: () => {
      if (closed || launch || amount == null || pending.size) return;
      results = Object.fromEntries(Object.entries(results).filter(([, r]) => r));
      load();
    },
    close: () => {
      closed = true;
      clearTimeout(typing);
      clearTimeout(suggesting);
      listeners.clear();
    },
  };
};
