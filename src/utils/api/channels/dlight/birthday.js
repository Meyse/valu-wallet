// The birthday (first block to scan) of a shielded (dlight) wallet.
//
// Every account scans from the Sapling activation, as before, unless all of these are true:
// - the account was made in this app with a seed the app had just generated (the create path),
// - the coin is VRSC (VRSCTEST wallets scan from the Sapling activation, as before),
// - the native module reports recent-birthday support (iOS only for now), when the birthday was
//   chosen and again each time the wallet opens.
// Then the account stores the height the native module chose at creation (server tip minus a reorg
// margin, or the newest bundled Verus checkpoint when offline) and passes it on every open. The
// native side starts from a checked tree state at or below that height.
import {Tools} from 'react-native-verus';
import {
  PBAAS_SAPLING_ACTIVATION_HEIGHT,
  VRSC_SAPLING_ACTIVATION_HEIGHT,
} from '../../../constants/constants';

export const RECENT_BIRTHDAY_COINS = ['VRSC'];

// Just longer than the native tip request (8 s deadline, then the newest bundled checkpoint);
// past it the account stores no birthday and scans from the Sapling activation.
export const NEW_WALLET_BIRTHDAY_TIMEOUT_MS = 10000;

export const saplingActivationHeight = coinId =>
  coinId === 'VRSC' ? VRSC_SAPLING_ACTIVATION_HEIGHT : PBAAS_SAPLING_ACTIVATION_HEIGHT;

export const nativeSupportsRecentBirthday = (tools = Tools) => {
  try {
    return typeof tools?.recentBirthdaySupport === 'function' && tools.recentBirthdaySupport() >= 1;
  } catch (error) {
    return false;
  }
};

const isRecentHeight = (coinId, height) =>
  RECENT_BIRTHDAY_COINS.includes(coinId) &&
  Number.isSafeInteger(height) &&
  height > saplingActivationHeight(coinId);

// The birthday to pass to the native module when the wallet of `coinId` opens for `account`.
export const dlightBirthdayFor = (account, coinId, tools = Tools) => {
  const stored = account?.dlightBirthdays?.[coinId];
  if (isRecentHeight(coinId, stored) && nativeSupportsRecentBirthday(tools)) return stored;
  return saplingActivationHeight(coinId);
};

const withTimeout = (promise, ms) =>
  new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Timed out')), ms);
    promise.then(
      value => {
        clearTimeout(timer);
        resolve(value);
      },
      error => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });

// The birthdays to store with a new account. Call it only for a seed the app has just generated.
// `coins`: the coin objects of the account's shielded coins ({id, dlight_endpoints}).
// Returns {} (every coin scans from the Sapling activation) when the native module has no support,
// or for each coin whose height cannot be had.
export const chooseNewWalletBirthdays = async (
  coins,
  {tools = Tools, timeoutMs = NEW_WALLET_BIRTHDAY_TIMEOUT_MS} = {},
) => {
  const birthdays = {};
  if (!nativeSupportsRecentBirthday(tools)) return birthdays;

  for (const coin of coins || []) {
    if (!RECENT_BIRTHDAY_COINS.includes(coin?.id)) continue;
    const [host, port] = String(coin.dlight_endpoints?.[0] ?? '').split(':');
    if (!host || !port || isNaN(port)) continue;
    try {
      const result = await withTimeout(
        tools.getNewWalletBirthday(host, Number(port), coin.id),
        timeoutMs,
      );
      const height = Number(result?.height);
      if (isRecentHeight(coin.id, height)) birthdays[coin.id] = height;
    } catch (error) {
      console.warn(`No recent birthday for ${coin.id}, it scans from the Sapling activation`, error);
    }
  }
  return birthdays;
};
