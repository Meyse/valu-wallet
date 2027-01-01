// A coin that comes from Ethereum (DAI.vETH): its system is vETH, and it lives on this chain as a normal token. With the
// real definitions of VRSCTEST and the real coin directory.
jest.mock('../../../../utils/vrpc/vrpcInterface', () => require('../testKit').mockVrpc);
jest.mock('../../../../store', () => require('../testKit').mockStoreModule);
jest.mock('../../../../utils/auth/authBox', () => require('../testKit').mockAuthBox);
const mockAdd = {addCoin: jest.fn(), addKeypairs: jest.fn(), setUserCoins: jest.fn(), expireCoinData: jest.fn()};
jest.mock('../../../../actions/actionCreators', () => new Proxy({}, {get: (_, name) => mockAdd[name]}));
jest.mock('../../../../actions/actions/intervals/dispatchers/lifecycleManager', () => ({refreshActiveChainLifecycles: jest.fn()}));
jest.mock('../../../../utils/web3/provider', () => ({
  getWeb3ProviderForNetwork: () => ({getContractInfo: async () => ({name: 'DAI Testnet', symbol: 'DAI', decimals: 18})}),
}));
jest.mock('react-native-svg', () => ({__esModule: true, default: () => null, SvgXml: () => null, Path: () => null}));
jest.mock('../../../money/parts', () => ({CoinAvatar: () => null, MoneyIcon: () => null}));
jest.mock('../../../accounts/AccountUi', () => ({GradientOutline: () => null}));
jest.mock('../../../components/Sheet', () => ({SheetFrame: () => null, SheetDragArea: () => null, SheetScroll: () => null}));
// The coin directory makes a client of its own for a system that it does not know.
jest.mock('verusd-rpc-ts-client', () => ({
  VerusdRpcInterface: function VerusdRpcInterface() {
    return require('../testKit').mockVrpc.default.getEndpoint();
  },
}));
import AsyncStorage from '@react-native-async-storage/async-storage';
import {CoinDirectory} from '../../../../utils/CoinData/CoinDirectory';
import {explorerSystemId} from '../../../money/useMoneyData';
import {BASKET, BASKET2, cardOf, CHANNEL, chain, define, getState, give, MINE, mockVrpc, patchAuth, patchState, resetChain, SHOP, SYSTEM, VRSCTEST} from '../testKit';
import {transferAssets} from '../assets';
import {addConvertedCoin, completeConvertedCoins} from '../convertedCoin';
import {keepConversion} from '../conversions';
import {loadLaunch} from '../launch';
import {prepareReview} from '../review';
import {ownNetworkSend} from '../routes';
import {definitions} from './fixtures/conversions.json';

const DAI = definitions.dai.currencyid;
const session = {accountHash: 'A', sessionEpoch: 1};
const review = {
  kind: 'convert',
  mode: 'convert',
  session,
  pay: {coinId: 'VRSCTEST', currencyId: SYSTEM, ticker: 'VRSCTEST', amount: '1', amountText: '1'},
  receive: {currencyId: DAI, coinId: DAI, name: 'DAI.vETH', ticker: 'DAI', amount: '0.53', amountText: '0.53'},
  from: {channel: CHANNEL, address: MINE, kind: 'address'},
  to: {address: MINE, own: true},
  network: {crossChain: false, from: {id: SYSTEM}, to: {id: SYSTEM}},
  fees: [],
};
const TXID = 'ab'.repeat(32);
// The wallet's own actions, as far as the pages need them.
const dispatch = jest.fn(action => {
  if (action.type === 'OWN') patchState({coins: {...getState().coins, activeCoinsForUser: [VRSCTEST, ...action.payload.activeCoinsForUser]}});
  return action;
});
const added = () => getState().coins.activeCoinsForUser.find(c => c.id === DAI) ?? null;

beforeEach(async () => {
  await AsyncStorage.clear();
  resetChain();
  define(DAI, 'DAI.vETH', definitions.dai);
  define(definitions.veth.currencyid, 'vETH', definitions.veth);
  patchState({coins: {...getState().coins, activeCoinsForUser: [VRSCTEST]}});
  dispatch.mockClear();
  mockAdd.addKeypairs.mockReset().mockResolvedValue({type: 'KEYS'});
  mockAdd.addCoin.mockReset().mockImplementation(async coin => ({type: 'ADDED', activeCoinList: [coin]}));
  mockAdd.setUserCoins.mockReset().mockImplementation(activeCoinsForUser => ({type: 'OWN', payload: {activeCoinsForUser}}));
  mockAdd.expireCoinData.mockReset();
});

it('joins the wallet after the conversion, and can be sent through the address of this chain', async () => {
  expect(await addConvertedCoin({review, coin: VRSCTEST, session, getState, dispatch})).toBe(true);
  const coin = added();
  expect(coin).toMatchObject({id: DAI, system_id: definitions.veth.currencyid, display_ticker: 'DAI.vETH', testnet: true, vrpc_endpoints: VRSCTEST.vrpc_endpoints});
  // Its page: no launch (it never had one), and the explorer of this chain.
  expect(await loadLaunch(coin)).toBeNull();
  expect(explorerSystemId(coin)).toBe('VRSCTEST');

  give(0, DAI, 53691128);
  const {keys} = getState().authentication.activeAccount;
  patchAuth({activeAccount: {...getState().authentication.activeAccount, keys: {...keys, [DAI]: keys.VRSCTEST}}});
  patchState({
    coinMenus: {allSubWallets: {...getState().coinMenus.allSubWallets, [DAI]: [cardOf(CHANNEL)]}},
    ledger: {...getState().ledger, balances: {[CHANNEL]: {VRSCTEST: {confirmed: '10'}, [DAI]: {confirmed: '0.53691128'}}}},
  });
  const [source] = transferAssets(getState()).assets.find(a => a.id === DAI).ready;
  const {review: made, problem} = await prepareReview({source, ...ownNetworkSend(source), amount: '0.5', recipient: SHOP});
  expect(problem).toBeUndefined();
  expect(made).toMatchObject({pay: {currencyId: DAI, amount: '0.5'}, network: {from: {id: SYSTEM}, to: {id: SYSTEM}}});
});

it('comes later when the first try failed, or when the app was closed right after the broadcast', async () => {
  await keepConversion(review, TXID, {state: getState()});
  // Nothing arrived yet: an empty coin does not come in.
  await completeConvertedCoins({getState, dispatch});
  expect(added()).toBeNull();
  give(0, DAI, 53691128);
  chain.offline = true;
  await completeConvertedCoins({getState, dispatch});
  expect(added()).toBeNull();
  chain.offline = false;
  mockAdd.addKeypairs.mockRejectedValueOnce(new Error('storage'));
  await completeConvertedCoins({getState, dispatch});
  expect(added()).toBeNull();
  await completeConvertedCoins({getState, dispatch});
  expect(added()).toMatchObject({id: DAI});
  // Once: a coin that the user takes out later stays out.
  patchState({coins: {...getState().coins, activeCoinsForUser: [VRSCTEST]}});
  await completeConvertedCoins({getState, dispatch});
  expect(added()).toBeNull();
  expect(CoinDirectory.coinExistsInDirectory(DAI)).toBe(true);
});

it.each(['getAddressBalance', 'getCurrency'])('a switch to a mainnet profile during %s puts no testnet coin in the shared directory, and the coin comes later', async call => {
  const id = {getAddressBalance: BASKET, getCurrency: BASKET2}[call];
  await keepConversion({...review, receive: {...review.receive, currencyId: id, coinId: id}}, id === BASKET ? 'cd'.repeat(32) : 'ef'.repeat(32), {state: getState()});
  give(0, id, 1e8);
  const before = getState().authentication;
  const endpoint = mockVrpc.default.getEndpoint();
  const answer = endpoint[call];
  const spy = jest.spyOn(endpoint, call).mockImplementation(async (...asked) => {
    const found = await answer(...asked);
    patchAuth({sessionEpoch: 2, activeAccount: {...before.activeAccount, accountHash: 'B', testnetOverrides: {}}});
    return found;
  });
  await completeConvertedCoins({getState, dispatch});
  spy.mockRestore();
  expect(CoinDirectory.coinExistsInDirectory(id)).toBe(false);
  patchAuth({...before, sessionEpoch: 3});
  await completeConvertedCoins({getState, dispatch});
  expect(CoinDirectory.findCoinObj(id).testnet).toBe(true);
  expect(getState().coins.activeCoinsForUser.map(c => c.id)).toContain(id);
});
