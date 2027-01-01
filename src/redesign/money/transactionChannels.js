import {API_GET_TRANSACTIONS} from '../../utils/constants/intervalConstants';

// The channels of the coin's transaction update that are open and not busy. Same checks as the
// wallet's own refresh (WalletUpdates.js eligibleChannels) without the old coin-screen focus rule:
// that rule follows the old UI's active coin, which the redesign does not set.
export function transactionChannels(state, coinId) {
  const update = state.updates.coinUpdateTracker?.[coinId]?.[API_GET_TRANSACTIONS];
  if (!update?.needs_update) return [];
  return [...new Set(update.channels ?? [])].filter(channelId => {
    const parent = channelId.split('.')[0];
    return !update.busy?.[channelId] && state[`channelStore_${parent}`]?.openCoinChannels?.[coinId];
  });
}
