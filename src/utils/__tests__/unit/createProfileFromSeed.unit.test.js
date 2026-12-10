jest.mock('../../../actions/actions/coins/Coins', () => ({
  ...jest.requireActual('../../../actions/actions/coins/Coins'),
  addCoin: jest.fn(),
}));

import {DLIGHT_PRIVATE, ELECTRUM} from '../../constants/intervalConstants';
import {addCoin} from '../../../actions/actionCreators';
import {CoinDirectory} from '../../CoinData/CoinDirectory';
import {TEST_PROFILE_OVERRIDES, USDC_ETH_MAINNET_COIN_ID, USDC_POLYGON_AMOY_COIN_ID} from '../../constants/constants';
import {addStartingCoins, buildProfileSeeds} from '../../profile/createProfileFromSeed';

describe('createProfileFromSeed helpers', () => {
  it('stores generated wallet seed in both primary and dlight channels when requested', () => {
    const seeds = buildProfileSeeds('seed words', true);

    expect(seeds[ELECTRUM]).toBe('seed words');
    expect(seeds[DLIGHT_PRIVATE]).toBe('seed words');
  });

  it('keeps dlight seed absent unless requested', () => {
    const seeds = buildProfileSeeds('seed words', false);

    expect(seeds[ELECTRUM]).toBe('seed words');
    expect(seeds[DLIGHT_PRIVATE]).toBeUndefined();
  });

  it.each([
    [{}, ['VRSC', 'ETH', 'i61cV2uicKSi1rSMQCBNQeSYC3UAi9GVzd', USDC_ETH_MAINNET_COIN_ID], ['homestead']],
    [TEST_PROFILE_OVERRIDES, ['VRSCTEST', 'GETH', 'iFMqivtShssEpViJbVtqVz53rsXvjqndQn'], []],
  ])('adds the matching network and stablecoins for profile overrides %p, and no Polygon asset', async (overrides, expected, networks) => {
    const dispatch = jest.fn();
    const find = jest.spyOn(CoinDirectory, 'findCoinObj').mockImplementation(id => ({id}));
    const register = jest.spyOn(CoinDirectory, 'addErc20Token').mockResolvedValue();
    addCoin.mockResolvedValue({type: 'coin-added'});

    try {
      await addStartingCoins({accountId: 'profile', activeCoinList: [], dispatch, testnetOverrides: overrides});
      expect(register.mock.calls.map(([, network]) => network)).toEqual(networks);
      expect(expected.every(id => find.mock.calls.some(([actual]) => actual === id))).toBe(true);
      const added = find.mock.calls.map(([id]) => id);
      expect(added.filter(id => /matic|amoy/i.test(id))).toEqual([]);
      expect(added).not.toContain(USDC_POLYGON_AMOY_COIN_ID);
      expect(dispatch).toHaveBeenCalledTimes(find.mock.calls.length);
    } finally {
      find.mockRestore();
      register.mockRestore();
    }
  });
});
