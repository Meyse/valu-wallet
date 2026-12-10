import {assetPresentation, mainnetLogoId} from '../assetPresentation';
import {coinsList} from '../../../utils/CoinData/CoinsList';

const VUSDC_TESTNET = 'iFMqivtShssEpViJbVtqVz53rsXvjqndQn';
const VUSDC_MAINNET = 'i61cV2uicKSi1rSMQCBNQeSYC3UAi9GVzd';
const DAI_VETH = 'iGBs4DWztRNvNEJBt4mqHszLxfKTNHTkhM';

describe('asset presentation: icons as the Verus Mobile redesign, mainnet icons on testnet', () => {
  it('VRSCTEST shows the Verus icon and keeps its testnet name and ticker', () => {
    const look = assetPresentation(coinsList.VRSCTEST);
    expect(look.logoId).toBe('VRSC');
    expect(look.name).toBe('Verus Testnet');
    expect(look.ticker).toBe('VRSCTEST');
    expect(look.badgeTicker).toBeNull();
  });

  it('testnet Ethereum and testnet tokens show their mainnet icons', () => {
    expect(assetPresentation(coinsList.GETH).logoId).toBe('ETH');
    expect(assetPresentation(coinsList[VUSDC_TESTNET]).logoId).toBe(VUSDC_MAINNET);
    // A Sepolia USDC the catalogue does not know: the USDC icon, the Ethereum badge.
    const sepoliaUsdc = {
      id: '0x1c7D4B196Cb0C7B01d743Fbc6116a902379C7238', currency_id: '0x1c7D4B196Cb0C7B01d743Fbc6116a902379C7238',
      proto: 'erc20', system_id: '.eth', network: 'sepolia', testnet: true, display_ticker: 'USDC', display_name: 'USD Coin on Sepolia Testnet',
    };
    const look = assetPresentation(sepoliaUsdc);
    expect(look.logoId).toBe('USDC');
    expect(look.badgeTicker).toBe('ETH');
    expect(look.name).toBe('USD Coin on Sepolia Testnet');
    // A bridged testnet currency named as a mainnet one: the mainnet icon.
    expect(mainnetLogoId({id: 'iTestDai', proto: 'vrsc', testnet: true, display_ticker: 'DAI.vETH'})).toBe(DAI_VETH);
    // Its mainnet equivalent has only a generated logo: the mainnet id draws it.
    expect(mainnetLogoId({id: 'iTestDex', proto: 'vrsc', testnet: true, display_ticker: 'vDEX'})).toBe('iHog9UCTrn95qpUBFCZ7kKz7qWdMA8MQ6N');
  });

  it('a mapped testnet currency shows the Verus badge, a mapped mainnet one its chain', () => {
    const testnetMapped = {id: 'iTestMapped', currency_id: 'iTestMapped', proto: 'vrsc', testnet: true,
      system_id: coinsList.VRSCTEST.currency_id, mapped_to: '0x1c7D4B196Cb0C7B01d743Fbc6116a902379C7238', display_ticker: 'tUSD'};
    expect(assetPresentation(testnetMapped).badgeTicker).toBe('VRSC');
    expect(assetPresentation(coinsList[DAI_VETH]).logoId).toBe(DAI_VETH);
  });

  it('mainnet coins keep their own icons and badges', () => {
    expect(assetPresentation(coinsList.VRSC).logoId).toBe('VRSC');
    expect(assetPresentation(coinsList.ETH).logoId).toBe('ETH');
    expect(assetPresentation(coinsList.ETH).badgeTicker).toBeNull();
    expect(assetPresentation(coinsList.USDC)).toMatchObject({logoId: 'USDC', badgeTicker: 'ETH'});
    expect(mainnetLogoId(coinsList.VRSC)).toBeNull();
  });

  it('a mainnet token without a logo shows the Ethereum icon, not its own ticker', () => {
    const fake = {id: '0x0000000000000000000000000000000000000abc', currency_id: '0x0000000000000000000000000000000000000abc',
      proto: 'erc20', system_id: '.eth', network: 'homestead', display_ticker: 'USDC', display_name: 'Not USDC'};
    expect(assetPresentation(fake)).toMatchObject({logoId: 'ETH', badgeTicker: 'ETH', name: 'Not USDC'});
  });

  it('an unknown currency keeps the fallback: its own id (generated logo), no badge', () => {
    const unknown = {id: 'iUnknownCurrency1111111111111111', proto: 'vrsc', system_id: 'iNoSuchChain', testnet: true};
    const look = assetPresentation(unknown);
    expect(look.logoId).toBe('iUnknownCurrency1111111111111111');
    expect(look.badgeTicker).toBeNull();
    expect(look.name).toBe('Unknown asset');
    expect(look.ticker).toBe('Unknown asset');
  });
});
