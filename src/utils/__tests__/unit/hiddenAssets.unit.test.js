jest.mock('../../asyncStore/asyncStore', () => ({
  ...jest.requireActual('../../asyncStore/asyncStore'),
  storeCoins: jest.fn(() => Promise.resolve()),
}));

import BigNumber from 'bignumber.js';
import {storeCoins} from '../../asyncStore/asyncStore';
import {setUserCoins} from '../../../actions/actions/coins/Coins';
import {CoinDirectory} from '../../CoinData/CoinDirectory';
import {isPolygonAsset, withoutHiddenAssets} from '../../CoinData/hiddenAssets';
import {summarizeBalances} from '../../../redesign/logic/balances';
import {moneyTotal} from '../../../redesign/money/moneyLogic';

const user = 'profile';
const coin = (id, extra = {}) => ({id, users: [user], proto: 'vrsc', tags: [], ...extra});
const VRSC = coin('VRSC');
const ETH = coin('ETH', {proto: 'eth', network: 'homestead'});
const USDC = coin('0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48', {
  proto: 'erc20', currency_id: '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48', network: 'homestead', display_name: 'USDC on Ethereum',
});
const MATIC = coin('MATIC', {proto: 'eth', network: 'matic', system_id: '.matic'});
const AMOY = coin('MATIC_AMOY', {proto: 'eth', network: 'matic-amoy', system_id: '.matic', testnet: true});
const AMOY_USDC = coin('matic-amoy:0x41E94Eb019C0762f9Bfcf9Fb1E58725BfB0e7582', {
  proto: 'erc20', currency_id: '0x41E94Eb019C0762f9Bfcf9Fb1E58725BfB0e7582', network: 'matic-amoy', testnet: true,
  display_name: 'USD Coin on Polygon Amoy',
});
// An old entry with the network only in its id.
const POLYGON_TOKEN = coin('matic:0x2791Bca1f2de4661ED88A30C99A7a9449Aa84174', {proto: 'erc20', testnet: true});

describe('hidden assets: no Polygon coin or token', () => {
  it('recognises POL, Amoy and Polygon tokens, and nothing else', () => {
    [MATIC, AMOY, AMOY_USDC, POLYGON_TOKEN].forEach(c => expect(isPolygonAsset(c)).toBe(true));
    [VRSC, ETH, USDC, coin('GETH', {proto: 'eth', network: 'sepolia', testnet: true}), null, undefined, {}].forEach(c =>
      expect(isPolygonAsset(c)).toBe(false),
    );
  });

  it("drops Polygon from the user's coins, keeps them in storage, and the total leaves them out", () => {
    storeCoins.mockClear();
    const stored = [VRSC, MATIC, ETH, AMOY_USDC, USDC, POLYGON_TOKEN, AMOY];
    const {payload} = setUserCoins(stored, user);
    expect(payload.activeCoinsForUser.map(c => c.id).sort()).toEqual([VRSC.id, ETH.id, USDC.id].sort());
    // Hiding only: nothing is written back, the stored list keeps the Polygon entries.
    expect(storeCoins).not.toHaveBeenCalled();
    expect(stored).toHaveLength(7);

    const subWallets = Object.fromEntries(stored.map(c => [c.id, [{id: 'MAIN_WALLET'}]]));
    const balances = Object.fromEntries(stored.map(c => [c.id, {MAIN_WALLET: {total: '1'}}]));
    const {assets, total} = summarizeBalances({coins: payload.activeCoinsForUser, subWallets, balances, rate: () => 2});
    expect(assets.some(a => isPolygonAsset(a.coin))).toBe(false);
    expect(total.toString()).toBe('6');
    expect(moneyTotal(assets).isEqualTo(new BigNumber(6))).toBe(true);
  });

  it('keeps non-array input unchanged', () => {
    expect(withoutHiddenAssets(undefined)).toBeUndefined();
  });

  it('offers no Polygon coin in the add-coin catalogue lists', () => {
    const offered = [...CoinDirectory.testCoinList, ...CoinDirectory.supportedCoinList, ...CoinDirectory.enabledNameList];
    expect(offered.filter(id => isPolygonAsset(CoinDirectory.findCoinObj(id)))).toEqual([]);
    expect(offered).not.toContain('MATIC');
    expect(offered).not.toContain('MATIC_AMOY');
    expect(CoinDirectory.testCoinList).toContain('VRSCTEST');
    expect(CoinDirectory.supportedCoinList).toContain('ETH');
  });
});
