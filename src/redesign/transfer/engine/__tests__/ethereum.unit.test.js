/* global BigInt */
// ETH, tokens and the bridge: the signed transaction is read back and compared with the review. Real
// ethers wallets and contracts; only the JSON-RPC answers are made here.
import {ethers} from 'ethers';
const mockProviderHolder = {};
jest.mock('@react-native-community/netinfo', () => ({__esModule: true, default: {fetch: async () => ({isConnected: true})}}));
jest.mock('../../../../store', () => require('../testKit').mockStoreModule);
jest.mock('../../../../utils/vrpc/vrpcInterface', () => require('../testKit').mockVrpc);
jest.mock('../../../../utils/auth/authBox', () => ({requestPrivKey: async () => mockProviderHolder.key}));
jest.mock('../../../../utils/api/channels/verusid/callCreators', () => ({
  ...jest.requireActual('../../../../utils/api/channels/verusid/callCreators'),
  getCurrency: async (system, id) => ({result: {...mockProviderHolder.currencies[id], currencyid: id}}),
}));
jest.mock('../../../../utils/web3/provider', () => ({getWeb3ProviderForNetwork: () => mockProviderHolder.web3}));
jest.mock('../convertedCoin', () => ({addConvertedCoin: jest.fn()}));
import {coinsList} from '../../../../utils/CoinData/CoinsList';
import {DEFAULT_ERC20_ABI} from '../../../../utils/constants/abi';
import {VERUS_BRIDGE_DELEGATOR_ABI} from '../../../../utils/constants/abis/verusBridgeDelegatorAbi';
import {VERUS_BRIDGE_DELEGATOR_MAINNET_CONTRACT} from '../../../../utils/constants/web3Constants';
import {fromBase58Check, toIAddress} from 'verus-typescript-primitives';
import {checkCustomFee, feeArrival, feeCost, feeOfChoice, feeWarning, loadFeeQuote} from '../fees';
import {conversionTargets, ownNetworkSend, sendTarget} from '../routes';
import {forgetUnclearForTests, prepareReview} from '../review';
import {submitReview} from '../submit';
import {cardOf, patchAuth, patchState, resetChain} from '../testKit';

const WALLET = new ethers.Wallet(`0x${'11'.repeat(32)}`);
const SHOP = '0x71C7656EC7ab88b098defB751B7401B5f6d8976F';
const TOKEN = '0x1111111111111111111111111111111111111111';
const VERUS = coinsList.VRSC.system_id;
const VETH = toIAddress('vETH', 'VRSC');
const BRIDGE = toIAddress('Bridge.vETH', 'VRSC');
const GWEI = 10n ** 9n;
const ETH = coinsList.ETH;
const USD = {id: TOKEN, currency_id: TOKEN, proto: 'erc20', decimals: 6, display_ticker: 'USDX', display_name: 'USDX', network: 'homestead'};
const yes = async () => ({status: 'confirmed'});
const world = {};

class Provider extends ethers.AbstractProvider {
  constructor() {
    super(1, {cacheTimeout: -1});
  }
  async _detectNetwork() {
    return ethers.Network.from(1);
  }
  async send(method) {
    if (method === 'eth_getBalance') return ethers.toQuantity(world.balance);
    if (method === 'eth_feeHistory') return {baseFeePerGas: ['0x3b9aca00', ethers.toQuantity(world.base * GWEI)], reward: [[1n, 2n, 3n].map(n => ethers.toQuantity(n * GWEI))]};
    throw new Error(`no fake for ${method}`);
  }
  async getFeeData() {
    return new ethers.FeeData(null, world.maxFee, GWEI);
  }
  async _perform(req) {
    if (req.method === 'getBalance') return world.balance;
    if (req.method === 'getTransactionCount') return 7;
    if (req.method === 'estimateGas') return world.gas;
    if (req.method === 'chainId') return 1;
    if (req.method === 'getBlockNumber') return 100;
    if (req.method === 'call') return world.call(req.transaction);
    if (req.method === 'broadcastTransaction') {
      world.sent.push(ethers.Transaction.from(req.signedTransaction));
      if (world.lost) throw new Error('socket hang up');
      return ethers.Transaction.from(req.signedTransaction).hash;
    }
    throw new Error(`no fake for ${req.method}`);
  }
}
const token = new ethers.Interface(DEFAULT_ERC20_ABI);
const bridge = new ethers.Interface(VERUS_BRIDGE_DELEGATOR_ABI);
// One row of the bridge's list: vETH is ETH. The other columns are not read.
const columns = VERUS_BRIDGE_DELEGATOR_ABI.find(f => f.name === 'getTokenList').outputs[0].components;
const hex = id => `0x${fromBase58Check(id).hash.toString('hex')}`;

const tokenRow = columns.map((c, i) => (i === 0 ? hex(VETH) : c.type === 'address' ? ethers.ZeroAddress : c.type === 'string' ? '' : c.type === 'bytes' ? '0x' : 0));

const sourceOf = (coin, channel, balance) => ({coin, channel, balance, address: WALLET.address, title: 'Main', card: cardOf(channel)});
const eth = balance => sourceOf(ETH, 'eth', balance ?? '1');
const usd = sourceOf(USD, 'erc20', '100');
const prepare = async form => {
  const {review, problem} = await prepareReview(form);
  if (problem) throw new Error(`${problem.kind}: ${problem.message}`);
  return review;
};

beforeEach(() => {
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  resetChain();
  forgetUnclearForTests();
  Object.assign(world, {balance: 10n ** 18n, gas: 21000n, maxFee: 20n * GWEI, base: 9n, sent: [], lost: false});
  world.call = ({to, data}) => {
    if (to.toLowerCase() === TOKEN) return data.startsWith(token.getFunction('balanceOf').selector) ? ethers.zeroPadValue('0x01', 32) : ethers.zeroPadValue('0x01', 32);
    if (data.startsWith(bridge.getFunction('bridgeConverterActive').selector)) return ethers.zeroPadValue('0x01', 32);
    if (data.startsWith(bridge.getFunction('getTokenList').selector)) return bridge.encodeFunctionResult('getTokenList(uint256,uint256)', [[tokenRow]]);
    return '0x';
  };
  const provider = new Provider();
  mockProviderHolder.key = WALLET.privateKey;
  mockProviderHolder.currencies = {
    [BRIDGE]: {fullyqualifiedname: 'Bridge.vETH', currencies: [VERUS, VETH]},
    [VERUS]: {fullyqualifiedname: 'VRSC'},
    [VETH]: {fullyqualifiedname: 'vETH'},
  };
  mockProviderHolder.web3 = {
    network: 'homestead',
    InfuraProvider: provider,
    DefaultProvider: provider,
    renewDefaultProvider: () => {},
    getContract: address => new ethers.Contract(address, DEFAULT_ERC20_ABI, provider),
    getVerusBridgeDelegatorContract: () => new ethers.Contract(VERUS_BRIDGE_DELEGATOR_MAINNET_CONTRACT, VERUS_BRIDGE_DELEGATOR_ABI, provider),
    getVrscSystem: () => VERUS,
  };
  patchAuth({activeAccount: {id: 'Main', accountHash: 'A', testnetOverrides: {}, keys: {ETH: {eth: {addresses: [WALLET.address], pubKey: '', encryptedPrivKey: 'x'}}, [TOKEN]: {erc20: {addresses: [WALLET.address], pubKey: '', encryptedPrivKey: 'x'}}}}});
  patchState({ledger: {rates: {general: {ETH: {USD: 3000}}}, balances: {}, info: {}}});
});
afterEach(() => jest.restoreAllMocks());

describe('a plain send', () => {
  it('ETH: the amount, the recipient and the chosen fee are signed as shown', async () => {
    const source = eth();
    const review = await prepare({source, ...ownNetworkSend(source), amount: '0.0100', recipient: SHOP.toLowerCase(), feeChoice: {id: 'fast'}});
    expect(review).toMatchObject({pay: {amount: '0.01', fiatText: '$30.00'}, to: {address: SHOP}, fee: {kind: 'eth', title: 'Fast', canChoose: true}, arrives: 'About 15 sec'});
    expect((await submitReview(review, {confirm: yes})).status).toBe('sent');
    const [tx] = world.sent;
    expect({to: tx.to, value: tx.value, from: tx.from}).toEqual({to: SHOP, value: 10n ** 16n, from: WALLET.address});
    // The most it can cost is what the review says, to the last wei.
    expect(ethers.formatEther(tx.gasLimit * tx.maxFeePerGas)).toBe(review.fees[0].maximum);
    expect(tx.maxPriorityFeePerGas).toBe(3n * GWEI);
  });

  it('ETH MAX: the fee stays in the wallet', async () => {
    const source = eth();
    const review = await prepare({source, ...ownNetworkSend(source), amount: '1', recipient: SHOP});
    expect(review.pay.enteredText).toBe('1');
    await submitReview(review, {confirm: yes});
    const [tx] = world.sent;
    expect(ethers.formatEther(tx.value)).toBe(review.pay.amount);
    expect(tx.value + tx.gasLimit * tx.maxFeePerGas).toBeLessThanOrEqual(world.balance);
  });

  it('a token: six decimals, and the fee in ETH', async () => {
    const review = await prepare({source: usd, ...ownNetworkSend(usd), amount: '12.345678', recipient: SHOP});
    expect(review.total.map(t => t.ticker)).toEqual(['USDX', 'ETH']);
    await submitReview(review, {confirm: yes});
    const [tx] = world.sent;
    expect(tx.to.toLowerCase()).toBe(TOKEN);
    expect(token.parseTransaction(tx).args.slice(0, 2)).toEqual([SHOP, 12345678n]);
    expect((await prepareReview({source: usd, ...ownNetworkSend(usd), amount: '1.2345678', recipient: SHOP})).problem.kind).toBe('amount');
  });

  it('too little ETH for the fee', async () => {
    world.balance = 10n ** 10n;
    expect((await prepareReview({source: usd, ...ownNetworkSend(usd), amount: '1', recipient: SHOP})).problem).toMatchObject({kind: 'fee-funds'});
  });

  it('a lost answer is unclear, and only one transaction went out', async () => {
    world.lost = true;
    const source = eth();
    const review = await prepare({source, ...ownNetworkSend(source), amount: '0.02', recipient: SHOP});
    expect((await submitReview(review, {confirm: yes})).status).toBe('unclear');
    expect(world.sent).toHaveLength(1);
  });

  it('the key of another wallet signs nothing', async () => {
    const source = eth();
    const review = await prepare({source, ...ownNetworkSend(source), amount: '0.03', recipient: SHOP});
    mockProviderHolder.key = `0x${'22'.repeat(32)}`;
    expect(await submitReview(review, {confirm: yes})).toMatchObject({status: 'refused', problem: {kind: 'session'}});
    expect(world.sent).toHaveLength(0);
  });
});

describe('a fee from an older review', () => {
  const old = async amount => {
    const source = eth();
    const review = await prepare({source, ...ownNetworkSend(source), amount, recipient: SHOP});
    const now = Date.now();
    jest.spyOn(Date, 'now').mockImplementation(() => now + 60000);
    return review;
  };
  it('is sent as shown while it still covers the market', async () => {
    const review = await old('0.04');
    world.base = 15n;
    expect((await submitReview(review, {confirm: yes})).status).toBe('sent');
    expect(ethers.formatEther(world.sent[0].gasLimit * world.sent[0].maxFeePerGas)).toBe(review.fees[0].maximum);
  });
  it('is shown again when the market went above it', async () => {
    const review = await old('0.05');
    world.base = 90n;
    const result = await submitReview(review, {confirm: yes});
    expect(result).toMatchObject({status: 'changed', changes: ['fee']});
    expect(Number(result.review.fees[0].maximum)).toBeGreaterThan(Number(review.fees[0].maximum));
    expect(world.sent).toHaveLength(0);
  });
});

describe('a token over the bridge', () => {
  it('a lock while the approval waits for its block: the transfer does not go out', async () => {
    mockProviderHolder.currencies[VETH] = {fullyqualifiedname: 'USDX.vETH'};
    const call = world.call;
    world.call = tx => (tx.data.startsWith(bridge.getFunction('getTokenList').selector) ? bridge.encodeFunctionResult('getTokenList(uint256,uint256)', [[tokenRow.map((v, i) => (i === 1 ? TOKEN : v))]]) : call(tx));
    const target = sendTarget(usd, {[VETH]: [{destination: {currencyid: VETH, fullyqualifiedname: 'USDX.vETH'}, exportto: {currencyid: VERUS, fullyqualifiedname: 'VRSC'}, mapping: true, price: 1}]});
    const network = target.networks.find(n => n.networkId === VERUS);
    const review = await prepare({source: usd, target: network, route: network.routes[0], amount: '2', recipient: 'RTqQe58LSj2yr5CrwYFwcsAQ1edQwmrkUU'});
    // The approval is in a block; the wallet was locked while it waited.
    const wait = jest.spyOn(ethers.ContractTransactionResponse.prototype, 'wait').mockImplementation(async () => {
      patchAuth({sessionEpoch: 2});
      return {status: 1};
    });
    expect(await submitReview(review, {confirm: yes})).toMatchObject({status: 'refused', problem: {kind: 'session'}});
    wait.mockRestore();
    expect(world.sent).toHaveLength(1);
    expect(token.parseTransaction(world.sent[0])).toMatchObject({name: 'approve'});
    // Six decimals for the token.
    expect(token.parseTransaction(world.sent[0]).args[1]).toBe(2000000n);
  });
});

describe('the bridge', () => {
  const RECIPIENT = 'RTqQe58LSj2yr5CrwYFwcsAQ1edQwmrkUU';
  const verus = {currencyid: VERUS, fullyqualifiedname: 'VRSC'};
  const veth = {currencyid: VETH, fullyqualifiedname: 'vETH'};
  const vethPath = {destination: veth, exportto: verus, mapping: true, gateway: true, price: 1};
  const sentTransfer = tx => bridge.parseTransaction(tx).args[0];

  it('ETH to Verus: arrives as vETH, and both parts of the fee are shown', async () => {
    const source = eth();
    const target = sendTarget(source, {[VETH]: [vethPath]});
    const network = target.networks.find(n => n.networkId === VERUS);
    const review = await prepare({source, target: network, route: network.routes[0], amount: '0.1', recipient: RECIPIENT});
    expect(review).toMatchObject({network: {from: {name: 'Ethereum'}, to: {name: 'Verus'}, crossChain: true}, receive: {amount: '0.1'}, arrives: '1-3 hours'});
    expect(review.fees.map(f => [f.kind, f.upTo])).toEqual([['bridge', false], ['network', true]]);
    expect(review.fees[0].amount).toBe('0.003');
    expect((await submitReview(review, {confirm: yes})).status).toBe('sent');
    const [tx] = world.sent;
    expect(tx.to).toBe(VERUS_BRIDGE_DELEGATOR_MAINNET_CONTRACT);
    // The amount and the bridge fee; the gas on top is the network fee of the review.
    expect(ethers.formatEther(tx.value)).toBe('0.103');
    const gas = Number(ethers.formatEther(tx.gasLimit * tx.maxFeePerGas));
    expect(Number(review.fees[1].amount)).toBeCloseTo(gas, 7);
    const transfer = sentTransfer(tx);
    expect(transfer.currencyvalue.currency.toLowerCase()).toBe(hex(VETH));
    expect(transfer.currencyvalue.amount).toBe(10000000n);
    expect(transfer.destination.destinationaddress).toBe(`0x${fromBase58Check(RECIPIENT).hash.toString('hex')}`);
  });

  it('ETH to VRSC in one step: converts through the bridge basket', async () => {
    const source = eth();
    const [target] = conversionTargets(source, {
      [VETH]: [vethPath],
      [VERUS]: [{destination: verus, exportto: verus, via: {currencyid: BRIDGE, fullyqualifiedname: 'Bridge.vETH'}, gateway: true, price: 1460}],
    });
    const network = target.networks[0];
    // No estimate from the node: the last price of the node stands in, and says so.
    const review = await prepare({source, target: network, route: network.routes[0], amount: '0.01', recipient: RECIPIENT, estimateSource: {systemId: VERUS, currencyId: VETH}});
    expect(review).toMatchObject({kind: 'convert', receive: {currencyId: VERUS, amount: '14.6', rough: true}, route: {via: BRIDGE}, price: {percent: null}});
    await submitReview(review, {confirm: yes});
    const transfer = sentTransfer(world.sent[0]);
    expect([transfer.destcurrencyid.toLowerCase(), transfer.secondreserveid.toLowerCase()]).toEqual([hex(BRIDGE), hex(VERUS)]);
  });

  it('not enough ETH for the most it can cost', async () => {
    world.balance = 10n ** 15n;
    const source = eth('0.001');
    const target = sendTarget(source, {[VETH]: [vethPath]}).networks[1];
    expect((await prepareReview({source, target, route: target.routes[0], amount: '0.0005', recipient: RECIPIENT})).problem).toMatchObject({kind: 'fee-funds', message: expect.stringMatching(/^Not enough ETH for the network fee\./)});
  });
});

describe('the fee that the user chooses', () => {
  const btc = {coin: {...coinsList.BTC, max_fee_rate_per_byte: 500}, channel: 'electrum'};
  const btcQuote = {kind: 'btc', tiers: [{feePerByte: 2}, {feePerByte: 4}, {feePerByte: 8}]};

  it('the three speeds of Ethereum, and the time of each', async () => {
    const quote = await loadFeeQuote({kind: 'eth', source: eth(), minGasPriceGwei: 1});
    expect(quote.tiers.map(t => BigInt(t.maxPriorityFeePerGas) / GWEI)).toEqual([1n, 2n, 3n]);
    expect(feeOfChoice(quote).maxPriorityFeePerGas).toBe(String(2n * GWEI));
    expect(feeArrival(quote, {id: 'slow'})).toBe('About 1 min');
    expect(feeCost('eth', feeOfChoice(quote), {gas: '21000', gasLimit: '42000'})).toEqual({likely: '0.000231', maximum: expect.any(String)});
  });

  it.each([
    ['60', {feePerByte: 60}, null],
    ['', null, null],
    ['0', null, 'Enter a whole number of at least 1.'],
    ['1.5', null, 'Enter a whole number of at least 1.'],
    ['501', null, 'Fee rate is too high.'],
  ])('a BTC rate of "%s"', (rate, fee, message) => {
    expect(checkCustomFee({kind: 'btc', coin: btc.coin, entry: {rate}})).toEqual({fee, message});
  });

  it('a custom ETH fee: the floor and wrong numbers', () => {
    const quote = {kind: 'eth', floor: String(9n * GWEI), baseFeePerGas: String(9n * GWEI)};
    expect(checkCustomFee({quote, entry: {base: '12', priority: '1'}}).fee).toEqual({maxFeePerGas: String(13n * GWEI), maxPriorityFeePerGas: String(GWEI), baseFeePerGas: String(9n * GWEI)});
    expect(checkCustomFee({quote, entry: {base: '5', priority: '1'}}).message).toBe('Use a total of at least 9 Gwei.');
    expect(checkCustomFee({quote, entry: {base: '0', priority: '-1'}})).toMatchObject({fee: null, baseMessage: 'Enter a number above 0.', priorityMessage: 'Enter a number of 0 or more.'});
  });

  it('warns for a very high and a very low rate, and says how long it takes', () => {
    const custom = feePerByte => ({id: 'custom', fee: {feePerByte}});
    expect([60, 4, 1].map(r => feeWarning(btcQuote, custom(r)))).toEqual(['This fee is much higher than Fast.', null, 'It can take a long time to confirm.']);
    expect([60, 4, 1].map(r => feeArrival(btcQuote, custom(r)))).toEqual(['About 10 min', 'About 30 min', 'Can take a long time']);
    expect(feeCost('btc', {feePerByte: 60}, {bytes: 141})).toEqual({likely: '0.0000846', maximum: '0.0000846'});
  });
});
