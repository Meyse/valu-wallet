// After a conversion: the coin that arrives joins the wallet. And the page of a coin before its launch.
jest.mock('../../../../utils/vrpc/vrpcInterface', () => {
  const kit = require('../testKit').mockVrpc;
  const own = kit.default.getEndpoint();
  return {__esModule: true, default: {...kit.default, getEndpoint: () => ({...own, ...mockHistory})}};
});
jest.mock('../../../../store', () => require('../testKit').mockStoreModule);
jest.mock('../../../../utils/auth/authBox', () => require('../testKit').mockAuthBox);
const mockHistory = {};
const mockAdd = {addCoin: jest.fn(), addKeypairs: jest.fn(), setUserCoins: jest.fn(), expireCoinData: jest.fn()};
jest.mock('../../../../actions/actionCreators', () => new Proxy({}, {get: (_, name) => mockAdd[name]}));
jest.mock('../../../../actions/actions/intervals/dispatchers/lifecycleManager', () => ({refreshActiveChainLifecycles: jest.fn()}));
const mockRead = jest.fn(async () => []);
jest.mock('../../../../actions/actions/wallet/dispatchers/WalletUpdates', () => ({conditionallyUpdateWallets: (...a) => mockRead(...a), updateWalletData: (...a) => mockHistoryRead(...a)}));
const mockHistoryRead = jest.fn(async () => true);
const mockUtxos = jest.fn();
jest.mock('../../../../utils/api/channels/electrum/requests/getUnspent', () => ({getUnspentFormatted: (...a) => mockUtxos(...a)}));
import {CoinDirectory} from '../../../../utils/CoinData/CoinDirectory';
import {RESERVE_TRANSFER_DESTINATION, toIAddress} from 'verus-typescript-primitives';
import {CHANNEL, define, getState, MINE, patchAuth, patchState, resetChain, SHOP, SYSTEM, TOKEN, VRSCTEST} from '../testKit';
import {addConvertedCoin, shouldAddCoin} from '../convertedCoin';
import {followSend, loadSpendable, stopFollowing, withSpendable} from '../balances';
import {loadLaunch, ownPreconversions} from '../launch';

const review = more => ({kind: 'convert', receive: {currencyId: TOKEN, coinId: TOKEN}, to: {own: true}, network: {crossChain: false}, from: {channel: CHANNEL}, ...more});
const session = {accountHash: 'A', sessionEpoch: 1};

describe('the converted coin', () => {
  const dispatch = jest.fn();
  const add = () => addConvertedCoin({review: review(), coin: VRSCTEST, session, getState, dispatch});
  beforeEach(() => {
    resetChain();
    patchState({coins: {...getState().coins, activeCoinsForUser: [VRSCTEST]}});
    dispatch.mockClear();
    mockAdd.addCoin.mockReset().mockResolvedValue({type: 'ADDED', activeCoinList: ['list']});
    mockAdd.addKeypairs.mockReset().mockResolvedValue({type: 'KEYS'});
    mockAdd.setUserCoins.mockReset().mockReturnValue({type: 'OWN', payload: {activeCoinsForUser: []}});
    jest.spyOn(CoinDirectory, 'coinExistsInDirectory').mockReturnValue(true);
    jest.spyOn(CoinDirectory, 'findCoinObj').mockReturnValue({id: TOKEN, testnet: true, compatible_channels: ['vrpc']});
  });
  afterEach(() => jest.restoreAllMocks());

  it('joins when it arrives at an own address on the same chain, and only then', () => {
    const state = getState();
    expect(shouldAddCoin({review: review(), state})).toBe(true);
    for (const more of [{to: {own: false}}, {network: {crossChain: true}}, {kind: 'preconvert'}, {receive: {currencyId: SYSTEM, coinId: 'VRSCTEST'}}]) expect(shouldAddCoin({review: review(more), state})).toBe(false);
  });
  it('is added to the open profile', async () => {
    expect(await add()).toBe(true);
    expect(dispatch.mock.calls.map(([a]) => a.type)).toEqual(['KEYS', 'ADDED', 'OWN']);
  });
  it('is not added to a profile that was opened meanwhile, and a failure stays silent', async () => {
    mockAdd.addKeypairs.mockImplementation(async () => {
      patchAuth({sessionEpoch: 2});
      return {type: 'KEYS'};
    });
    expect(await add()).toBe(false);
    expect(mockAdd.addCoin).not.toHaveBeenCalled();
    patchAuth({sessionEpoch: 1});
    mockAdd.addKeypairs.mockRejectedValue(new Error('storage'));
    expect(await add()).toBe(false);
  });
});

describe('the balances after a send', () => {
  const dispatch = jest.fn();
  const sent = {fees: [{coinId: 'VRSCTEST'}], to: {own: true}, receive: {coinId: TOKEN}};
  const follow = more => followSend({review: {...sent, ...more}, coin: VRSCTEST, session, getState, dispatch});
  const coinsRead = () => mockRead.mock.calls.map(([, , updates]) => [...new Set(updates.map(u => u.chainTicker))]);
  beforeEach(() => {
    jest.useFakeTimers();
    resetChain();
    mockRead.mockClear();
    mockHistoryRead.mockClear();
    // The channels of the coin page of the redesign, which the wallet's own refresh does not read.
    patchState({updates: {coinUpdateTracker: {VRSCTEST: {get_transactions: {needs_update: true, channels: [CHANNEL], busy: {}}}}}, channelStore_vrpc: {openCoinChannels: {VRSCTEST: true}}});
    mockAdd.expireCoinData.mockReset().mockImplementation((id, update) => ({type: 'expire', id, update}));
  });
  afterEach(() => {
    stopFollowing();
    jest.useRealTimers();
  });

  it('are read at once and until the payment is in a block, with the history and with the coin that arrives', () => {
    follow();
    jest.advanceTimersByTime(61000);
    expect(coinsRead()).toEqual([1, 2, 3, 4].map(() => ['VRSCTEST', TOKEN]));
    expect(mockHistoryRead).toHaveBeenCalledTimes(4);
    expect(mockHistoryRead.mock.calls[0].slice(2)).toEqual([[CHANNEL], 'VRSCTEST', 'get_transactions']);
    jest.advanceTimersByTime(3600000);
    expect(mockRead).toHaveBeenCalledTimes(11);
  });
  it('a second send keeps the coins of the first in the round; a coin that the wallet does not have is not read', () => {
    follow({receive: null});
    follow({receive: {coinId: 'iUnknown'}});
    jest.advanceTimersByTime(1000);
    expect(coinsRead()).toEqual([['VRSCTEST']]);
  });
  it('another session reads nothing', () => {
    follow();
    patchAuth({sessionEpoch: 2});
    jest.advanceTimersByTime(3600000);
    expect(mockRead).not.toHaveBeenCalled();
  });
});

describe('what an address can spend now', () => {
  const bitcoin = {coin: {id: 'BTC'}, channel: 'electrum', address: '1A', balance: '0.5'};
  it('Bitcoin: only outputs in a block, and nothing is not the same as no answer', async () => {
    mockUtxos.mockResolvedValueOnce({utxoList: [{amountSats: 10000000}, {amountSats: 5000000}]});
    expect(withSpendable(bitcoin, await loadSpendable(bitcoin, {}))).toMatchObject({balance: '0.15', held: '0.5', waits: true});
    mockUtxos.mockRejectedValueOnce(new Error('No confirmed UTXO'));
    expect((await loadSpendable(bitcoin, {})).amount).toBe('0');
    mockUtxos.mockRejectedValueOnce(new Error('timeout'));
    await expect(loadSpendable(bitcoin, {})).rejects.toThrow('timeout');
  });
  it('more than the wallet knows never raises the amount, and an old balance is not a payment that waits', () => {
    expect(withSpendable(bitcoin, {confirmed: '0.9', amount: '0.9'})).toBe(bitcoin);
    expect(withSpendable(bitcoin, {confirmed: '0.2', amount: '0.2'})).toMatchObject({balance: '0.2', waits: false});
  });
});

describe('a coin before its launch', () => {
  const HARBOR = toIAddress('Harbor.VRSCTEST', 'VRSCTEST');
  const coin = {proto: 'vrsc', currency_id: HARBOR, system_id: SYSTEM};
  beforeEach(() => resetChain());

  it('when it starts, what it needs and what it has', async () => {
    define(HARBOR, 'Harbor', {options: 33, startblock: 9320, currencies: [SYSTEM], minpreconversion: [50000], bestcurrencystate: {reservecurrencies: [{currencyid: SYSTEM, reserves: 31400}]}});
    expect(await loadLaunch(coin)).toMatchObject({name: 'Harbor', countdown: 'in 3 days', minimums: [{amount: '50000'}], collected: [{currencyId: SYSTEM, amount: '31400'}]});
    define(HARBOR, 'Harbor', {startblock: 4000});
    expect(await loadLaunch(coin)).toBeNull();
    expect(await loadLaunch(VRSCTEST)).toBeNull();
  });

  it('the own conversions that wait, never one that goes to another address', async () => {
    const delta = txid => ({txid, blocktime: 10, sent: {outputs: [{addresses: RESERVE_TRANSFER_DESTINATION.getAddressString()}]}});
    const transfer = (to, more) => ({scriptPubKey: {reservetransfer: {preconvert: true, destinationcurrencyid: HARBOR, destination: {address: to}, currencyvalues: {[SYSTEM]: 500}, ...more}}});
    Object.assign(mockHistory, {
      getAddressDeltas: async () => ({result: [delta('a'), delta('b'), {txid: 'c', sent: {outputs: [{addresses: MINE}]}}]}),
      getAddressMempool: async () => ({result: [delta('d')]}),
      getRawTransaction: async txid => ({result: {vout: {a: [transfer(MINE)], b: [transfer(SHOP)], d: [transfer(MINE), transfer(MINE, {refund: true})]}[txid]}}),
    });
    const found = await ownPreconversions({systemId: SYSTEM, currencyId: HARBOR, addresses: [MINE]});
    expect(found.map(f => [f.txid, f.amount, f.pending])).toEqual([['d', '500', true], ['a', '500', false]]);
    expect(await ownPreconversions({systemId: SYSTEM, currencyId: HARBOR, addresses: []})).toEqual([]);
  });
});
