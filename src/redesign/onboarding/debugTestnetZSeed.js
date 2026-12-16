// Debug builds only: a new testnet (VRSCTEST) wallet also gets the shielded (Z) seed, so QA can
// test Z receive and send with the same new-wallet birthday path as a new mainnet wallet.
// Release builds never read this value (devTestnetZSeedEnabled checks __DEV__ first), so a
// testnet wallet there keeps no Z seed, as before.
import AsyncStorage from '@react-native-async-storage/async-storage';

const KEY = 'valu.debug.testnetZSeed';

export async function readDebugTestnetZSeed() {
  try {
    return (await AsyncStorage.getItem(KEY)) === 'on';
  } catch (e) {
    return false;
  }
}

export async function setDebugTestnetZSeed(on) {
  if (on) await AsyncStorage.setItem(KEY, 'on');
  else await AsyncStorage.removeItem(KEY);
}

export async function devTestnetZSeedEnabled(dev = typeof __DEV__ !== 'undefined' && __DEV__) {
  return dev ? readDebugTestnetZSeed() : false;
}
