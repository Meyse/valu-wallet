// Amounts of a request page, from satoshis (strings or BigNumber): exact, never rounded. "12.50", "150",
// "0.0001", "1,234.56789".
import BigNumber from 'bignumber.js';

const SATS = 100000000;

export const coinsOf = sats => new BigNumber(sats).dividedBy(SATS);
export const satsOf = coins => new BigNumber(coins).multipliedBy(SATS).integerValue(BigNumber.ROUND_DOWN);

export function amountText(sats) {
  const coins = coinsOf(sats);
  return coins.toFormat(coins.decimalPlaces() === 1 ? 2 : coins.decimalPlaces());
}

// {currency id: sats} as "12.50 VRSC + 0.0002 TOKEN"; zero amounts are left out.
export function sumText(map, nameOf) {
  const parts = Object.entries(map).filter(([, sats]) => new BigNumber(sats).isGreaterThan(0));
  return parts.map(([id, sats]) => `${amountText(sats)} ${nameOf(id)}`).join(' + ') || '0';
}

export function addMaps(...maps) {
  const out = {};
  for (const map of maps) for (const [id, sats] of Object.entries(map || {})) out[id] = new BigNumber(out[id] ?? 0).plus(sats).toFixed(0);
  return out;
}
