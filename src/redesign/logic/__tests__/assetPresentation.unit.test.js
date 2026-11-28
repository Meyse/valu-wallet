import {assetPresentation} from '../assetPresentation';
import {coinsList} from '../../../utils/CoinData/CoinsList';

// Expected values follow Verus Mobile (branch redesign) getAssetPresentation on the same coins.
describe('assetPresentation', () => {
  it('names a native coin by its catalogue name and gives it no badge', () => {
    expect(assetPresentation(coinsList.VRSCTEST)).toMatchObject({name: 'Verus Testnet', ticker: 'VRSCTEST', badgeTicker: null});
    expect(assetPresentation(coinsList.GETH)).toMatchObject({name: 'Testnet Ethereum', ticker: 'sETH', badgeTicker: null});
  });

  it('uses the catalogue name when the wallet coin has a different name', () => {
    const coin = {...coinsList.iFMqivtShssEpViJbVtqVz53rsXvjqndQn, display_name: 'vUSDC'};
    expect(assetPresentation(coin)).toMatchObject({name: 'vUSDC on Verus Testnet', ticker: 'vUSDC', badgeTicker: null});
  });

  it('badges a mapped Verus currency with its Verus chain', () => {
    const mapped = Object.values(coinsList).find(c => c.display_ticker === 'vUSDC.vETH');
    expect(assetPresentation(mapped)).toMatchObject({name: 'USDC on Verus', badgeTicker: 'VRSC'});
  });

  it('badges an ERC-20 token with its network: Ethereum, or Polygon on Polygon', () => {
    expect(assetPresentation(coinsList.USDC).badgeTicker).toBe('ETH');
    const amoyUsdc = {id: 'matic-amoy:0x41e94eb019c0762f9bfcf9fb1e58725bfb0e7582', currency_id: '0x41E94Eb019C0762f9Bfcf9Fb1E58725BfB0e7582',
      proto: 'erc20', network: 'matic-amoy', system_id: '.matic', testnet: true, display_ticker: 'USDC', display_name: 'USDC'};
    expect(assetPresentation(amoyUsdc)).toMatchObject({name: 'USDC', ticker: 'USDC', badgeTicker: 'MATIC'});
  });

  it('falls back to the coin itself for an unknown currency', () => {
    const coin = {id: 'iUnknown', currency_id: 'iUnknown', proto: 'vrsc', testnet: true, display_ticker: 'Foo'};
    expect(assetPresentation(coin)).toEqual({name: 'Foo', ticker: 'Foo', logoId: 'iUnknown', badgeTicker: null});
  });
});
