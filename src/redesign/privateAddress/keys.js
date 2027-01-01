// The private (Z) seed of the open profile, for the step that adds a private address (step.js).
// It is made from the words of the profile itself, as the old app ("use the current seed") and the onboarding do
// (utils/profile/createProfileFromSeed.js): the seed is the same text, so a recovery from the 24 words brings the same
// address back (logic/recoverySecret.js). No other seed is ever made here.
// Seeds and keys stay inside this file: nothing returns, logs or keeps one.
import store from '../../store';
import {setAccounts, updateAccountKeys} from '../../actions/actionCreators';
import {captureSessionScope, scopeSessionAction, sessionScopeIsCurrent} from '../../actions/actions/updates/sessionRequests';
import {updateUsers} from '../../utils/asyncStore/authDataStorage';
import {requestPassword, requestSeeds} from '../../utils/auth/authBox';
import {DLIGHT_PRIVATE, ELECTRUM, IS_PBAAS} from '../../utils/constants/intervalConstants';
import {CoinDirectory} from '../../utils/CoinData/CoinDirectory';
import {spendingKeyHex} from '../../utils/crypto/spendingKeyHex';
import {deriveKeyPair} from '../../utils/keys';
import {decryptkey, encryptkey} from '../../utils/seedCrypt';
import {getMnemonicEntropyBuffer} from '../../utils/seedDetails/seedDetails';

const accountNow = () => store.getState().authentication.activeAccount;
export const sessionNow = () => captureSessionScope(store.getState());
export const assertSession = scope => {
  if (!sessionScopeIsCurrent(store.getState(), scope)) throw Object.assign(new Error('The profile changed.'), {code: 'SESSION_CHANGED'});
};

// A valid phrase of 24 words, stored exactly as the user types it back (a wallet key depends on each space).
const bringsBack = seed => {
  try {
    return getMnemonicEntropyBuffer(seed).length === 32;
  } catch (e) {
    return false;
  }
};

const keyOf = (seed, coin) => deriveKeyPair(seed, coin, DLIGHT_PRIVATE, accountNow().keyDerivationVersion ?? 0);
// The address that the encryption of this app takes for the profile (utils/crypto/encryptCredentials.js).
const addressOf = async (privKey, coin) => {
  const {Tools} = require('react-native-verus');
  const address = await Tools.deriveShieldedAddress(spendingKeyHex(privKey), '', coin.id);
  if (!address) throw new Error('No private address.');
  return address;
};

// {primary, saved, encrypted}. saved: the private seed of the profile, also one that was saved after the profile was
// opened and is not loaded (the old screen, or a load that failed).
async function readSeeds(scope) {
  const seeds = await requestSeeds();
  assertSession(scope);
  const {accountHash, seeds: loaded} = accountNow();
  const encrypted = loaded?.[DLIGHT_PRIVATE] ?? store.getState().authentication.accounts.find(a => a.accountHash === accountHash)?.encryptedKeys?.[DLIGHT_PRIVATE] ?? null;
  let saved = seeds[DLIGHT_PRIVATE] ?? null;
  if (!saved && encrypted) {
    saved = decryptkey(await requestPassword({sessionScope: scope}), encrypted);
    assertSession(scope);
    if (!saved) throw new Error('The private seed could not be read.');
  }
  return {primary: seeds[ELECTRUM], saved, encrypted};
}

// The private address of the open profile on this network:
//   address  the one it has, or the one that its words make; null when it can have none.
//   loaded   its key is in the open profile: requests can use it now.
//   fromWords  it comes back with the 24 words. False: a phrase of another length, a private key, or a private seed of
//              its own (set up in the old screens).
//   saved    the profile has a private seed.
export async function ownPrivateAddress(systemID) {
  const scope = sessionNow();
  const coin = CoinDirectory.getBasicCoinObj(systemID);
  const {primary, saved} = await readSeeds(scope);
  const fromWords = bringsBack(primary) && (!saved || saved === primary);
  const seed = saved ?? (fromWords ? primary : null);
  if (!seed) return {address: null, loaded: false, fromWords, saved: false};
  const address = await addressOf((await keyOf(seed, coin)).privKey, coin);
  assertSession(scope);
  return {address, loaded: !!accountNow().keys?.[coin.id]?.[DLIGHT_PRIVATE], fromWords, saved: !!saved};
}

// The coins that get a private key when a profile opens (UserData.js authenticateAccount).
const takesKey = coin => coin.compatible_channels?.includes(DLIGHT_PRIVATE) || (coin.testnet && coin.tags?.includes(IS_PBAAS));

// Writes the seed to the record of the profile, in one step under the lock of the profile list. A password change can have
// ended while this one waited: the password must still open the main seed there, else the profile would hold two seeds that
// no single password opens. A seed that is there already stays: only the same words count.
const saveSeed = ({accountHash}, primary, password) =>
  updateUsers(async users => {
    const user = users.find(u => u.accountHash === accountHash);
    if (!user || decryptkey(password, user.encryptedKeys[ELECTRUM]) !== primary) throw Object.assign(new Error('The profile changed.'), {code: 'SESSION_CHANGED'});
    const there = user.encryptedKeys[DLIGHT_PRIVATE];
    if (there != null) {
      if (decryptkey(password, there) !== primary) throw new Error('This profile has another private seed.');
      return users;
    }
    const added = await encryptkey(password, primary);
    return users.map(u => (u === user ? {...u, encryptedKeys: {...u.encryptedKeys, [DLIGHT_PRIVATE]: added}} : u));
  });

// Saves the private seed (once) and loads its keys into the open profile, so requests can use them at once. Safe to run
// again: what is saved stays, and only what is missing is done. The keys are made before anything is saved.
export async function addPrivateSeed(systemID) {
  const scope = sessionNow();
  const {primary, saved} = await readSeeds(scope);
  if (!bringsBack(primary) || (saved && saved !== primary)) throw new Error('The words of this profile do not bring a private address back.');
  const password = await requestPassword({sessionScope: scope});
  const coins = store.getState().coins.activeCoinsForUser.filter(takesKey);
  const own = CoinDirectory.getBasicCoinObj(systemID);
  const made = {};
  for (const coin of coins.some(c => c.id === own.id) ? coins : [...coins, own]) {
    const {pubKey, privKey, viewingKey} = await keyOf(primary, coin);
    made[coin.id] = {
      pubKey,
      encryptedPrivKey: await encryptkey(password, privKey),
      encryptedViewingKey: viewingKey == null ? null : await encryptkey(password, viewingKey),
      // The light wallet of a coin sets its address when it starts; a claim or a gift can need it before that.
      addresses: coin.compatible_channels?.includes(DLIGHT_PRIVATE) ? [await addressOf(privKey, coin)] : [],
    };
    assertSession(scope);
  }
  const users = await saveSeed(scope, primary, password);
  store.dispatch(scopeSessionAction(setAccounts(users), scope));
  assertSession(scope);
  const encrypted = users.find(u => u.accountHash === scope.accountHash).encryptedKeys[DLIGHT_PRIVATE];
  const {keys} = accountNow();
  const next = {...keys};
  for (const [id, key] of Object.entries(made)) next[id] = {...keys[id], [DLIGHT_PRIVATE]: key};
  store.dispatch(scopeSessionAction(updateAccountKeys(next, {[DLIGHT_PRIVATE]: encrypted}), scope));
  startSync(coins, scope);
}

// The private balance starts to sync, as after an unlock, with the start height of the app (dlight/state/walletFolder.js).
// It runs beside the app: nothing waits for it, and a failure changes nothing of the keys.
async function startSync(coins, scope) {
  try {
    const {setUserCoins} = require('../../actions/actions/coins/Coins');
    const {initDlightWallet} = require('../../actions/actions/channels/dlight/dispatchers/LightWalletReduxManager');
    const {refreshActiveChainLifecycles} = require('../../actions/actions/intervals/dispatchers/lifecycleManager');
    const state = store.getState();
    // The private card of each coin (sagas/coins.js).
    store.dispatch(scopeSessionAction(setUserCoins(state.coins.activeCoinList, state.authentication.activeAccount.id), scope));
    await Promise.all(coins.filter(c => c.compatible_channels?.includes(DLIGHT_PRIVATE)).map(c => initDlightWallet(c, {sessionScope: scope})));
    if (sessionScopeIsCurrent(store.getState(), scope)) refreshActiveChainLifecycles(store.getState().coins.activeCoinsForUser);
  } catch (e) {
    console.warn('The private balance did not start to sync. It starts at the next unlock.');
  }
}

// The address of a key that is loaded, without opening any seed; null when it is not known.
export const loadedPrivateAddress = systemID => {
  const coin = CoinDirectory.getBasicCoinObj(systemID);
  return accountNow()?.keys?.[coin.id]?.[DLIGHT_PRIVATE]?.addresses?.[0] ?? null;
};
