// The price of a conversion: how much worse it is than the market price of the same route, what that
// costs, and a smaller amount that costs less. Port of Verus Mobile (redesign, SendWizard/priceImpact.js).
// The market price is the output per unit of a very small trade. A conversion moves the price of a
// basket, so a large amount in a thin basket gets less per unit.
import BigNumber from 'bignumber.js';

export const SLIPPAGE = Object.freeze({NONE: 'none', QUIET: 'quiet', WARNING: 'warning', DANGER: 'danger'});
// Percent.
const QUIET = 0.1;
const WARNING = 1;
const DANGER = 5;
const SUGGESTION_TARGET = 3;

const finite = value => {
  const n = new BigNumber(value ?? NaN);
  return n.isFinite() ? n : null;
};

// Output per unit, or null.
export const unitPrice = (amount, output) => {
  const a = finite(amount);
  const o = finite(output);
  return !a || !o || !a.isGreaterThan(0) || o.isNegative() ? null : o.dividedBy(a);
};

// Percent below the market price, never negative (a rounded sample can be slightly worse). null: not known.
export const slippageOf = ({amount, output, marketPrice}) => {
  const price = unitPrice(amount, output);
  const market = finite(marketPrice);
  if (!price || !market?.isGreaterThan(0)) return null;
  return BigNumber.maximum(0, new BigNumber(1).minus(price.dividedBy(market)).multipliedBy(100));
};

export const slippageLevel = percent => {
  if (percent == null) return SLIPPAGE.NONE;
  if (percent.isGreaterThanOrEqualTo(DANGER)) return SLIPPAGE.DANGER;
  if (percent.isGreaterThanOrEqualTo(WARNING)) return SLIPPAGE.WARNING;
  return percent.isGreaterThanOrEqualTo(QUIET) ? SLIPPAGE.QUIET : SLIPPAGE.NONE;
};

export const slippageText = percent => (percent == null ? null : percent.isLessThan(QUIET) ? '<0.1%' : `${percent.decimalPlaces(1, BigNumber.ROUND_HALF_UP).toFixed(1)}%`);

// "0.2206": four decimals from 1 up, more below, so that a small price is not zero.
export const priceText = value => {
  const price = finite(value);
  if (!price) return null;
  return price.isGreaterThanOrEqualTo(1) ? price.decimalPlaces(4, BigNumber.ROUND_DOWN).toFormat() : price.precision(4, BigNumber.ROUND_DOWN).decimalPlaces(8, BigNumber.ROUND_DOWN).toFormat();
};

// Everything about the price of one conversion. money: core.js moneyOf(state). pay, receive: currencies
// {currencyId, ticker}. All fields are null when the market price is not known.
//   {unit, market, percent, percentText, level, lossText, lossFiat}
export const priceSummary = ({amount, output, marketPrice, pay, receive, money}) => {
  const unit = unitPrice(amount, output);
  const percent = slippageOf({amount, output, marketPrice});
  let lossText = null;
  let lossFiat = null;
  if (percent?.isGreaterThanOrEqualTo(QUIET)) {
    const loss = new BigNumber(amount).multipliedBy(percent).dividedBy(100);
    lossFiat = money?.valueOf(loss, pay.currencyId) ?? null;
    const missing = BigNumber.maximum(0, new BigNumber(amount).multipliedBy(marketPrice).minus(output));
    // Without a price of the paid coin the loss counts in the coin that arrives.
    lossText = money?.format(lossFiat) ?? (missing.isGreaterThan(0) ? `${priceText(missing)} ${receive.ticker}` : null);
  }
  return {
    unit: unit?.toFixed() ?? null,
    market: finite(marketPrice)?.toFixed() ?? null,
    percent: percent?.toFixed() ?? null,
    percentText: slippageText(percent),
    level: slippageLevel(percent),
    lossText,
    lossFiat: lossFiat?.toFixed() ?? null,
  };
};

// A smaller amount that should cost near the target, or null. The slippage grows about as
// amount / (amount + depth). A real quote must check the result before it shows (quotes.js).
export const smallerAmount = (amount, percent, decimals = 8) => {
  const entered = finite(amount);
  const current = finite(percent);
  if (!entered || !current || current.isLessThan(WARNING) || current.isGreaterThanOrEqualTo(100)) return null;
  const target = current.isGreaterThanOrEqualTo(DANGER) ? new BigNumber(SUGGESTION_TARGET) : current.dividedBy(2);
  const share = current.dividedBy(100);
  const goal = target.dividedBy(100);
  const depth = entered.multipliedBy(new BigNumber(1).minus(share)).dividedBy(share);
  const result = depth.multipliedBy(goal).dividedBy(new BigNumber(1).minus(goal)).precision(2, BigNumber.ROUND_DOWN).decimalPlaces(Math.min(8, decimals), BigNumber.ROUND_DOWN);
  return result.isGreaterThan(0) && result.isLessThan(entered) ? result.toFixed() : null;
};

// About one unit of the display currency: the sample of the market price must not move the basket.
export const sampleAmount = (rate, decimals = 8) => {
  const price = finite(rate);
  if (!price?.isGreaterThan(0)) return '1';
  const places = Math.min(8, decimals);
  return BigNumber.maximum(new BigNumber(10).pow(-places), new BigNumber(1).dividedBy(price).decimalPlaces(places, BigNumber.ROUND_UP)).toFixed();
};

// The checked routes, best first: [{route, output, best}]. output is null when its estimate failed.
export const rankRoutes = (routes, estimates) => {
  const rows = routes.filter(r => r.key in estimates).map(route => ({route, output: finite(estimates[route.key]?.output)}));
  const best = rows.reduce((top, row) => (row.output && (!top || row.output.isGreaterThan(top.output)) ? row : top), null);
  return rows
    .map(row => ({route: row.route, output: row.output?.toFixed() ?? null, best: row === best}))
    .sort((a, b) => (a.output == null) - (b.output == null) || (a.output == null ? 0 : new BigNumber(b.output).comparedTo(a.output)));
};
