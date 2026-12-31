// Where a coin can go, and the estimates of the ways to get there.
jest.mock('../../../../utils/vrpc/vrpcInterface', () => require('../testKit').mockVrpc);
jest.mock('../../../../store', () => require('../testKit').mockStoreModule);
jest.mock('../../../../utils/auth/authBox', () => require('../testKit').mockAuthBox);
const mockPaths = jest.fn();
jest.mock('../../../../utils/api/routers/getConversionPaths', () => ({getConversionPaths: (...a) => mockPaths(...a)}));
import {coinsList} from '../../../../utils/CoinData/CoinsList';
import {assetPresentation} from '../../../logic/assetPresentation';
import {BASKET, BASKET2, CHANNEL, definitionOf, PATHS, resetChain, SYSTEM, TOKEN, VRSCTEST} from '../testKit';
import {conversionTargets, firstRoute, loadNetworks, loadTargets, matchesTarget, networksFor, ownNetworkSend, pickEstimateRoutes, sendTarget, targetSections} from '../routes';
import {createQuotes} from '../quotes';
import {launchFacts, launchLine} from '../launch';
import {priceSummary, slippageLevel, slippageOf, smallerAmount} from '../price';
import BigNumber from 'bignumber.js';

const VETH = 'i9nwxtKuVYX4MSbeULLiK2ttVi6rUEhh4X';
const VRSC = {coin: coinsList.VRSC, channel: `vrpc.RExample.${coinsList.VRSC.system_id}`};
const veth = {currencyid: VETH, fullyqualifiedname: 'vETH', nativecurrencyid: {type: 9, address: '0x71518580f36fecefffe0721f06ba4703218cd7f63'}};
const erc20 = {address: '0x1111111111111111111111111111111111111111', symbol: 'VRSC', name: 'Verus', decimals: 18};
const source = {coin: VRSCTEST, channel: CHANNEL, address: 'R'};
beforeEach(() => {
  resetChain();
  mockPaths.mockReset();
});

describe('a send', () => {
  it('starts on its own network, without a request', () => {
    const {target, route} = ownNetworkSend(source);
    expect(route).toMatchObject({crossChain: false, exportTo: null, addressType: 'verus', networkId: SYSTEM, sameNetwork: true});
    expect(target).toMatchObject({isConversion: false, currencyId: SYSTEM, networks: [{networkId: SYSTEM}]});
    expect(ownNetworkSend({coin: coinsList.BTC, channel: 'electrum'}).route.addressType).toBe('generic');
  });

  it('other networks, with the name the coin has there', () => {
    const target = sendTarget(VRSC, {[erc20.address]: [{destination: erc20, exportto: veth, mapping: true, price: 1}], [TOKEN]: [{destination: definitionOf(TOKEN), price: 2}]});
    expect(target.networks.map(n => [n.networkId, n.networkName, n.ticker])).toEqual([[coinsList.VRSC.system_id, 'Verus', 'VRSC'], ['.eth', 'Ethereum', 'VRSC']]);
    expect(target.networks[1].routes[0]).toMatchObject({exportTo: VETH, crossChain: true, addressType: 'ethereum', via: null});
    // A scanned Ethereum address fits only one of them.
    expect(networksFor(target, 'ethereum').map(n => n.networkId)).toEqual(['.eth']);
  });

  it('no answer from the network is a problem with a retry; a Bitcoin type asks nothing', async () => {
    mockPaths.mockRejectedValue(new Error('timeout'));
    await expect(loadNetworks(source)).rejects.toMatchObject({problem: {kind: 'connection', retry: true}});
    expect((await loadNetworks({coin: coinsList.BTC, channel: 'electrum'})).networks).toHaveLength(1);
    expect(mockPaths).toHaveBeenCalledTimes(1);
  });
});

describe('a conversion', () => {
  it('one row for a coin, with every basket; a direct way comes first', () => {
    const targets = conversionTargets(source, {...PATHS, [TOKEN]: [...PATHS[TOKEN], {destination: definitionOf(TOKEN), price: 3}]});
    const gold = targets.find(t => t.currencyId === TOKEN);
    expect(gold.networks).toHaveLength(1);
    expect(gold.networks[0].routes.map(r => r.via)).toEqual([BASKET2, BASKET, null]);
    expect(firstRoute(gold.networks[0]).via).toBeNull();
    expect(targetSections(targets).more).toHaveLength(2);
  });

  it('a testnet coin that is not in the wallet has the logo that Money shows for it', () => {
    const bridge = {currencyid: 'iSojYsotVzXz4wh2eJriASGo6UidJDDhL2', fullyqualifiedname: 'Bridge.vETH'};
    const [target] = conversionTargets(source, {[bridge.currencyid]: [{destination: bridge, price: 1}]});
    expect(target.logoId).toBe(assetPresentation({id: bridge.currencyid, currency_id: bridge.currencyid, display_ticker: 'Bridge.vETH', proto: 'vrsc', testnet: true}).logoId);
    expect(target.logoId).not.toBe(bridge.currencyid);
    // A name that is not of this currency gives no name, no logo and no place next to the real coin.
    const [other] = conversionTargets(source, {[bridge.currencyid]: [{destination: {...bridge, fullyqualifiedname: 'DAI.vETH'}, price: 1}]});
    expect(other).toMatchObject({name: bridge.currencyid, ticker: bridge.currencyid, logoId: bridge.currencyid});
  });

  it('the same coin on Verus and on Ethereum is one row with two networks', () => {
    const daiVeth = {currencyid: 'iGBs4DWztRNvNEJBt4mqHszLxfKTNHTkhM', fullyqualifiedname: 'DAI.vETH'};
    const dai = {address: '0x6b175474e89094c44da98b954eedeac495271d0f', symbol: 'DAI', name: 'Dai', mapto: daiVeth};
    const eth = {coin: coinsList.ETH, channel: 'eth'};
    // Verus first, whatever the order of the node.
    const [row] = conversionTargets(eth, {
      [dai.address]: [{destination: dai, via: definitionOf(BASKET), ethdest: true, bounceback: true, price: 2}],
      [daiVeth.currencyid]: [{destination: daiVeth, via: definitionOf(BASKET), exportto: definitionOf(SYSTEM), price: 2}],
    });
    expect(row.networks.map(n => [n.networkId, n.currencyId, n.routes[0].addressType])).toEqual([
      [SYSTEM, daiVeth.currencyid, 'verus'],
      ['.eth', daiVeth.currencyid, 'ethereum'],
    ]);
    expect(targetSections([row]).popular).toHaveLength(1);
  });

  it('before a launch', () => {
    const [target] = conversionTargets(source, {[BASKET]: [{destination: {...definitionOf(BASKET), startblock: 9320, minpreconversion: [50000, 0]}, prelaunch: true, price: 1}]});
    expect(target.isPrelaunch).toBe(true);
    const facts = launchFacts(target.networks[0].routes[0].launchDefinition, {height: 5000, now: 0});
    expect(facts).toMatchObject({launched: false, minimums: [{currencyId: SYSTEM, amount: '50000'}]});
    expect(launchLine(facts)).toBe('Launches in 3 days');
  });

  it('the search: a name anywhere, an id only from its start', () => {
    const target = {id: TOKEN, currencyId: TOKEN, name: 'Gold', ticker: 'GLD', networks: [{networkName: 'Verus'}]};
    expect([matchesTarget(target, 'old'), matchesTarget(target, 'verus'), matchesTarget(target, TOKEN.slice(0, 5)), matchesTarget(target, TOKEN.slice(4, 9)), matchesTarget(target, '')]).toEqual([true, true, true, false, true]);
  });

  it('where the estimates are asked, for a coin on Ethereum', async () => {
    mockPaths.mockResolvedValue({[VETH]: [{destination: veth, exportto: definitionOf(SYSTEM), mapping: true}]});
    expect((await loadTargets({coin: coinsList.ETH, channel: 'eth'})).estimateSource).toEqual({systemId: coinsList.VRSC.system_id, currencyId: VETH});
  });

  it('at most 30 routes at once, the oldest baskets, and the one that was picked', () => {
    const routes = Array.from({length: 42}, (_, i) => ({key: `r${i}`, converterStartBlock: 100 - i}));
    const picked = pickEstimateRoutes(routes, 'r0');
    expect(picked).toHaveLength(30);
    expect(picked.map(r => r.key)).toEqual(expect.arrayContaining(['r41', 'r14', 'r0']));
    expect(pickEstimateRoutes(routes, null, 60)).toHaveLength(42);
  });
});

describe('the price', () => {
  it('slippage against the market price of the route', () => {
    expect(slippageOf({amount: '1000', output: '220.5', marketPrice: '0.2285'}).toFixed(1)).toBe('3.5');
    expect(slippageOf({amount: 1, output: 2, marketPrice: '1.9'}).toFixed()).toBe('0');
    expect(slippageOf({amount: 1, output: 2, marketPrice: null})).toBeNull();
    expect(['0.05', '0.1', '1', '5'].map(p => slippageLevel(new BigNumber(p)))).toEqual(['none', 'quiet', 'warning', 'danger']);
  });
  it('the loss in money, or in the coin that arrives', () => {
    const facts = {amount: '100', output: '180', marketPrice: '2', pay: {currencyId: 'A'}, receive: {ticker: 'gold'}};
    const money = {valueOf: v => new BigNumber(v), format: v => (v == null ? null : `$${v.toFixed(2)}`)};
    expect(priceSummary({...facts, money})).toMatchObject({percentText: '10.0%', level: 'danger', lossText: '$10.00'});
    expect(priceSummary(facts).lossText).toBe('20 gold');
  });
  it('a smaller amount for 3 percent', () => {
    expect(smallerAmount('4000', '12.2')).toBe('890');
    expect(smallerAmount('4000', '0.5')).toBeNull();
  });
});

describe('estimates while typing', () => {
  const target = () => conversionTargets(source, PATHS).find(t => t.currencyId === TOKEN).networks[0];
  const flush = async ms => {
    jest.advanceTimersByTime(ms);
    for (let i = 0; i < 12; i += 1) await Promise.resolve();
  };
  // price(route, amount): output per unit.
  const start = (price, more) => {
    const asked = [];
    const quotes = createQuotes({
      source,
      target: target(),
      estimateSource: {},
      rate: 0.5,
      estimate: async ({route, amount}) => {
        asked.push([route.via, amount]);
        const p = price(route, new BigNumber(amount));
        return p == null ? null : {output: new BigNumber(amount).multipliedBy(p).toFixed(), rough: false};
      },
      ...more,
    });
    return {quotes, asked};
  };
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('takes the best route, its market price and a smaller amount', async () => {
    const depth = (route, amount) => (route.via === BASKET ? 2 : 1.5) / (1 + amount.toNumber() / 1000);
    const {quotes, asked} = start(depth);
    expect(quotes.getState().status).toBe('idle');
    quotes.setAmount('100');
    expect(quotes.getState().status).toBe('loading');
    await flush(280);
    await flush(0);
    const state = quotes.getState();
    expect(state).toMatchObject({status: 'ready', route: {via: BASKET}, level: 'danger', percentText: '8.9%', bestLabel: 'Best price', total: 2, checked: 2});
    expect(state.rows.map(r => [r.route.via, r.best, r.selected])).toEqual([[BASKET, true, true], [BASKET2, false, false]]);
    expect(asked).toContainEqual([BASKET, '2']);
    await flush(300);
    expect(quotes.getState().suggestion).toMatchObject({amount: '31', percentText: '2.8%'});
  });

  it('keeps the route the user picked, for the next amount too', async () => {
    const {quotes} = start(route => (route.via === BASKET ? 2 : 1.5));
    quotes.setAmount('1');
    await flush(280);
    quotes.pickRoute(quotes.getState().rows[1].key);
    expect(quotes.getState()).toMatchObject({route: {via: BASKET2}, output: '1.5'});
    quotes.setAmount('2');
    await flush(280);
    expect(quotes.getState()).toMatchObject({route: {via: BASKET2}, output: '3'});
    quotes.pickRoute(null);
    expect(quotes.getState().route.via).toBe(BASKET);
  });

  it('drops the answer for an older amount', async () => {
    const release = [];
    const {quotes} = start(null, {estimate: ({amount}) => new Promise(resolve => release.push(() => resolve({output: amount, rough: false})))});
    quotes.setAmount('1');
    await flush(280);
    quotes.setAmount('5');
    release.splice(0).forEach(r => r());
    await flush(280);
    expect(quotes.getState()).toMatchObject({amount: '5', status: 'loading', output: null});
    release.splice(0).forEach(r => r());
    await flush(0);
    expect(quotes.getState()).toMatchObject({status: 'ready', output: '5'});
  });

  it('no estimate is a failure with a retry, and no price is made up', async () => {
    let works = false;
    const {quotes} = start(() => (works ? 2 : null));
    quotes.setAmount('1');
    await flush(280);
    expect(quotes.getState()).toMatchObject({status: 'failed', output: null, percentText: null, problem: {message: 'Estimate unavailable.'}});
    works = true;
    quotes.retry();
    await flush(0);
    expect(quotes.getState().status).toBe('ready');
  });

  it('asks nothing before a launch, and nothing after it is closed', async () => {
    const launch = {...target(), routes: target().routes.map(r => ({...r, preconvert: true}))};
    const {quotes, asked} = start(() => 1, {target: launch});
    quotes.setAmount('1');
    await flush(1000);
    expect([quotes.getState().status, asked]).toEqual(['launch', []]);
    const other = start(() => 1);
    other.quotes.setAmount('1');
    other.quotes.close();
    await flush(1000);
    expect(other.asked).toEqual([]);
  });
});
