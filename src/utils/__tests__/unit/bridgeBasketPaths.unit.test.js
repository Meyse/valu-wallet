// The basket of the bridge as a token on Ethereum: it converts to each of its reserves by itself. A `via`
// in that route would ask the bridge for a second conversion, which it refuses.
import {getCurrencyConversionPaths} from '../../api/channels/vrpc/requests/getCurrencyConversionPaths';
import {conversionTargets} from '../../../redesign/transfer/engine/routes';

const mockBasket = '0xE6052Dcc60573561ECef2D9A4C0FEA6d3aC5B9A2';
const mockDai = '0x6b175474e89094c44da98b954eedeac495271d0f';
const mockEth = '0x0000000000000000000000000000000000000000';
const mockSystem = {currencyid: 'i5w5MuNik5NtLcYmNzcvaoixooEebB6MGV', fullyqualifiedname: 'VRSC'};
const mockVeth = {currencyid: 'i9nwxtKuVYX4MSbeULLiK2ttVi6rUEhh4X', fullyqualifiedname: 'vETH'};
const mockDaiVeth = {currencyid: 'iGBs4DWztRNvNEJBt4mqHszLxfKTNHTkhM', fullyqualifiedname: 'DAI.vETH'};
const mockBridge = {
  currencyid: 'i3f7tSctFkiPpiedY8QR5Tep9p4qDVebDx',
  fullyqualifiedname: 'Bridge.vETH',
  currencies: [mockVeth.currencyid, mockDaiVeth.currencyid],
  bestcurrencystate: {currencies: {[mockVeth.currencyid]: {lastconversionprice: 0.001}, [mockDaiVeth.currencyid]: {lastconversionprice: 3}}},
};
jest.mock('../../../store', () => ({__esModule: true, default: {getState: () => ({coins: {}, settings: {}, ledger: {}, authentication: {}}), dispatch: () => {}, subscribe: () => () => {}}}));
jest.mock('../../vrpc/vrpcInterface', () => ({
  __esModule: true,
  default: {getEndpoint: () => ({getCurrency: async key => ({result: key === 'Bridge.vETH' ? mockBridge : [mockSystem, mockVeth, mockDaiVeth].find(c => c.currencyid === key)})})},
}));
jest.mock('../../api/channels/vrpc/requests/getCurrenciesMappedToEth', () => ({
  getCurrenciesMappedToEth: async () => ({
    result: {
      contractAddressToCurrencyDefinitionMap: new Map([[mockBasket, new Map([[mockBridge.currencyid, {currencydefinition: mockBridge}]])]]),
      currencyIdToContractAddressMap: new Map([[mockVeth.currencyid, new Set([mockEth])], [mockDaiVeth.currencyid, new Set([mockDai])]]),
    },
  }),
}));
jest.mock('../../web3/provider', () => ({getWeb3ProviderForNetwork: () => ({getContractInfo: async () => ({name: 'Dai', symbol: 'DAI', decimals: 18})})}));

it('every route from the basket to a reserve is a direct one, on Verus and on Ethereum', async () => {
  const paths = await getCurrencyConversionPaths(mockSystem.currencyid, mockBasket, 'homestead');
  const source = {coin: {id: mockBasket, currency_id: mockBasket, proto: 'erc20', network: 'homestead', display_ticker: 'vBRIDGE', display_name: 'Bridge'}, channel: 'erc20'};
  const networks = conversionTargets(source, paths).flatMap(t => t.networks);
  const onEthereum = networks.filter(n => n.networkId === '.eth');
  expect(onEthereum.map(n => n.currencyId).sort()).toEqual([mockVeth.currencyid, mockDaiVeth.currencyid].sort());
  expect(networks.flatMap(n => n.routes).map(r => r.via)).toEqual([null, null, null, null]);
  expect(onEthereum.flatMap(n => n.routes).map(r => [r.addressType, r.exportTo, r.crossChain])).toEqual([['ethereum', null, true], ['ethereum', null, true]]);
});
