// After a conversion to the user's own address on the same Verus chain, the coin that arrives is added to
// the wallet, so that its balance shows (Verus Mobile: autoAddConversionAsset.js). Silent: the send is
// done, and a failure here changes nothing of it.
import {addCoin, addKeypairs, setUserCoins} from '../../../actions/actionCreators';
import {refreshActiveChainLifecycles} from '../../../actions/actions/intervals/dispatchers/lifecycleManager';
import {scopeSessionAction} from '../../../actions/actions/updates/sessionRequests';
import {CoinDirectory} from '../../../utils/CoinData/CoinDirectory';
import {getCurrency} from '../../../utils/api/channels/verusid/callCreators';
import {channelSystem, isVerusChannel} from './core';
import {isTestnetUser, sessionIsOpen} from './session';

export const shouldAddCoin = ({review, state}) => {
  const {receive, to, network, from} = review;
  if (review.kind !== 'convert' || !receive || !to.own || network.crossChain || !isVerusChannel(from.channel)) return false;
  return !(state.coins?.activeCoinsForUser ?? []).some(coin => coin.id === receive.coinId || coin.currency_id === receive.currencyId);
};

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

export const addConvertedCoin = async ({review, coin, session, getState, dispatch}) => {
  const open = () => sessionIsOpen(getState(), {...session, sessionScoped: true});
  try {
    if (!shouldAddCoin({review, state: getState()}) || !open()) return false;
    const id = review.receive.currencyId;
    const systemId = channelSystem(review.from.channel);
    const testnet = isTestnetUser(getState());
    if (Boolean(coin.testnet) !== testnet) return false;
    if (!CoinDirectory.coinExistsInDirectory(id)) {
      const response = await getCurrency(systemId, id);
      if (response.error || response.result.currencyid !== id || response.result.systemid !== systemId) return false;
      await CoinDirectory.addPbaasCurrency(response.result, testnet, true);
    }
    return await addWalletCoin({found: CoinDirectory.findCoinObj(id), session, getState, dispatch});
  } catch (e) {
    return false;
  }
};
