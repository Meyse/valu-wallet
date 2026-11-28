// Money tab helpers (Paper p-8-0 "Money 1 - Overview and Receive (final)").
// Number formats of the asset rows, and the receive addresses of one asset. The addresses come
// from the same place as the old Receive screen (src/selectors/address.js): the account keys of
// the coin, under the address channel of the sub-wallet. Nothing here makes or changes a key.
import BigNumber from 'bignumber.js';
import {API_GET_ADDRESSES, DLIGHT_PRIVATE} from '../../utils/constants/intervalConstants';

// Unit price of one coin: "$0.2055" under 1, "$3,500.00" from 1 (Paper O00, O04).
export function formatUnitPrice(rate) {
  if (rate == null) return null;
  const value = new BigNumber(rate);
  if (!value.isFinite()) return null;
  return value.isLessThan(1)
    ? value.decimalPlaces(4, BigNumber.ROUND_HALF_UP).toFormat(4)
    : value.decimalPlaces(2, BigNumber.ROUND_HALF_UP).toFormat(2);
}

// Amount of an asset row: "415.00", "0.12", "0.0005" (Paper O00, O04). At least two decimals,
// at most eight, no trailing zeros after the second. Rounds down: never show more than the wallet has.
export function formatAmount(amount) {
  const value = new BigNumber(amount ?? 0).decimalPlaces(8, BigNumber.ROUND_DOWN);
  const decimals = Math.max(2, value.decimalPlaces() ?? 0);
  return value.toFormat(decimals);
}

// The three address types of the Receive control (Paper F02-F04), in this order.
export const RECEIVE_KINDS = ['transparent', 'private', 'verusid'];

export const kindOf = subWallet => {
  if (subWallet.id === 'PRIVATE_WALLET' || subWallet.channel === DLIGHT_PRIVATE) return 'private';
  // Same rule as the old Receive screen: a VerusID sub-wallet has a name that ends with @.
  if (typeof subWallet.name === 'string' && subWallet.name.endsWith('@')) return 'verusid';
  return 'transparent';
};

// Same lookup as selectAddresses (src/selectors/address.js) for one coin and sub-wallet.
export function addressOf(keys, coinId, subWallet) {
  const channel = subWallet?.api_channels?.[API_GET_ADDRESSES];
  const addresses = channel != null ? keys?.[coinId]?.[channel]?.addresses : null;
  return Array.isArray(addresses) && addresses.length > 0 ? addresses[0] : null;
}

// One entry per address type the coin has: {kind, subWallet, address, name}. subWallets is the
// list of the old Receive screen (extractDisplaySubWallets: sub-wallets that started). The first
// sub-wallet of a kind that has an address wins; for Transparent the main wallet wins. address is
// null when the keys hold none: the screen then shows "No address available", never a made-up one.
export function receiveOptions({keys, coinId, subWallets = []}) {
  const byKind = {};
  for (const subWallet of subWallets) {
    const kind = kindOf(subWallet);
    const current = byKind[kind];
    const address = addressOf(keys, coinId, subWallet);
    const better =
      !current ||
      (current.address == null && address != null) ||
      (kind === 'transparent' && subWallet.id === 'MAIN_WALLET' && current.subWallet.id !== 'MAIN_WALLET' && address != null);
    if (better) byKind[kind] = {kind, subWallet, address, name: kind === 'verusid' ? subWallet.name : null};
  }
  return RECEIVE_KINDS.filter(kind => byKind[kind]).map(kind => byKind[kind]);
}
