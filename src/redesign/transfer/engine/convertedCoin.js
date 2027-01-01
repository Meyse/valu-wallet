// After a conversion to the user's own address on the same Verus chain, the coin that arrives is added to
// the wallet, so that its balance shows (Verus Mobile: autoAddConversionAsset.js). Silent: the send is
// done, and a failure here changes nothing of it.
import BigNumber from 'bignumber.js';
import {addCoin, addKeypairs, setUserCoins} from '../../../actions/actionCreators';
import {refreshActiveChainLifecycles} from '../../../actions/actions/intervals/dispatchers/lifecycleManager';
import {scopeSessionAction} from '../../../actions/actions/updates/sessionRequests';
import {CoinDirectory} from '../../../utils/CoinData/CoinDirectory';
import {getCurrency} from '../../../utils/api/channels/verusid/callCreators';
import {getAddressBalances} from '../../../utils/api/channels/vrpc/callCreators';
import {coinCameIn, getConversions, hasCoin, openConversions, shouldAddCoin} from './conversions';
import {channelSystem} from './core';
import {isTestnetUser, openSession, sessionIsOpen} from './session';

export {shouldAddCoin};

// Adds a coin to the open wallet, with its keys, as the add-coin action of the wallet does. True when it is in.
export const addWalletCoin = async ({found, session, getState, dispatch}) => {
  const sessionScope = {...session, sessionScoped: true};
  const requestContext = {sessionScope};
  const open = () => sessionIsOpen(getState(), sessionScope);
  if (!open() || Boolean(found.testnet) !== isTestnetUser(getState())) return false;
  const account = getState().authentication.activeAccount;
  dispatch(await addKeypairs(found, account.keys, account.keyDerivationVersion ?? 0, requestContext));
  if (!open()) return false;
  const added = await addCoin(found, getState().coins.activeCoinList, account.id, found.compatible_channels, requestContext);
  if (!added || !open()) return false;
  dispatch(added);
  const own = setUserCoins(added.activeCoinList, account.id);
  dispatch(scopeSessionAction(own, sessionScope));
  refreshActiveChainLifecycles(own.payload.activeCoinsForUser);
  return true;
};

// A coin that comes from Ethereum (DAI.vETH) has another system, vETH, and lives on this chain as a normal token: this
// chain knows it, so its address and channel here are the right ones.
// testnet: the network of the session, taken together with it. The coin directory is one for all profiles.
const addCurrency = async ({currencyId, systemId, session, testnet, getState, dispatch}) => {
  const isOpen = () => sessionIsOpen(getState(), {...session, sessionScoped: true});
  if (!isOpen()) return false;
  if (!CoinDirectory.coinExistsInDirectory(currencyId)) {
    const response = await getCurrency(systemId, currencyId);
    if (response.error || response.result.currencyid !== currencyId || !isOpen()) return false;
    await CoinDirectory.addPbaasCurrency(response.result, testnet, true);
  }
  return addWalletCoin({found: CoinDirectory.findCoinObj(currencyId), session, getState, dispatch});
};

// One at a time, so that no coin is added twice.
let queue = Promise.resolve();
const oneByOne = work => {
  const result = queue.then(work);
  queue = result.catch(() => {});
  return result;
};

export const addConvertedCoin = ({review, coin, session, getState, dispatch}) =>
  oneByOne(async () => {
    if (!shouldAddCoin({review, state: getState()}) || !sessionIsOpen(getState(), {...session, sessionScoped: true})) return false;
    if (Boolean(coin.testnet) !== isTestnetUser(getState())) return false;
    return addCurrency({currencyId: review.receive.currencyId, systemId: channelSystem(review.from.channel), session, testnet: Boolean(coin.testnet), getState, dispatch});
  }).catch(() => false);

// The coins that conversions brought and that are not in the wallet yet: the app was closed right after the broadcast,
// its result was not clear, or the coin could not be added then. One that the network has comes in at once, another one
// when its coins are at the address. Never throws; without such a coin nothing is asked. What fails is tried again at
// the next open or refresh.
const GIVE_UP_MS = 7 * 24 * 60 * 60 * 1000;
export const completeConvertedCoins = ({getState, dispatch}) =>
  oneByOne(async () => {
    const session = openSession(getState());
    if (!session) return;
    const testnet = isTestnetUser(getState());
    const {accountHash} = session;
    await openConversions(accountHash);
    const waiting = new Map();
    for (const [txid, {coin, at}] of Object.entries(getConversions(accountHash))) {
      if (coin) waiting.set(coin.currencyId, {coin: {...coin, sent: coin.sent || waiting.get(coin.currencyId)?.coin.sent}, at, txids: [...(waiting.get(coin.currencyId)?.txids ?? []), txid]});
    }
    for (const {coin, at, txids} of waiting.values()) {
      if (!sessionIsOpen(getState(), session)) return;
      const {currencyId, systemId, address} = coin;
      try {
        let done = hasCoin(getState(), currencyId);
        if (!done) {
          const arrived = coin.sent || new BigNumber(balanceOf(await getAddressBalances(systemId, [address]))[currencyId] ?? 0).isGreaterThan(0);
          done = arrived ? await addCurrency({currencyId, systemId, session, testnet, getState, dispatch}) : Date.now() - at > GIVE_UP_MS;
        }
        if (done) await coinCameIn(accountHash, txids);
      } catch (e) {
        // The next time.
      }
    }
  }).catch(() => {});
const balanceOf = response => {
  if (response?.error || !response?.result) throw new Error('No answer.');
  return response.result.currencybalance ?? {};
};
