// The public identifier of a wallet (A5 "You already have this wallet", and the second line of the
// account rows): its primary Verus address, derived from the recovery phrase or key. Only the
// address leaves this file; the keys made on the way are dropped.
import {CoinDirectory} from '../../utils/CoinData/CoinDirectory';
import {ELECTRUM} from '../../utils/constants/intervalConstants';
import {DERIVATION_VERSIONS, deriveKeyPair} from '../../utils/keys';
import {KEY_DERIVATION_VERSION} from '../../../env/index';

const COINS = ['VRSC', 'VRSCTEST'];

// Every address the secret can have as a Verus account (each key derivation version, main and test
// chain), the current version first. Empty when the secret gives no key.
export async function publicIdsForSecret(secret) {
  if (typeof secret !== 'string' || secret.length === 0) return [];
  const versions = [
    KEY_DERIVATION_VERSION,
    ...Object.keys(DERIVATION_VERSIONS)
      .map(Number)
      .filter(v => v !== KEY_DERIVATION_VERSION),
  ];
  const ids = [];
  for (const version of versions) {
    for (const coin of COINS) {
      try {
        const coinObj = CoinDirectory.findCoinObj(coin);
        const pair = await deriveKeyPair(secret, coinObj, ELECTRUM, version);
        const address = pair?.addresses?.[0];
        if (typeof address === 'string' && !ids.includes(address)) ids.push(address);
      } catch (e) {
        // This version or chain does not apply to the secret.
      }
    }
  }
  return ids;
}
