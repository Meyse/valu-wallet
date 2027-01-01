/* global BigInt */
// ETH, tokens and the bridge: the signed transaction is read back and compared with the review. Real
// ethers wallets and contracts; only the JSON-RPC answers are made here.
import AsyncStorage from '@react-native-async-storage/async-storage';
import {ethers} from 'ethers';
const mockProviderHolder = {};
jest.mock('@react-native-community/netinfo', () => ({__esModule: true, default: {fetch: async () => ({isConnected: true})}}));
jest.mock('../../../../store', () => require('../testKit').mockStoreModule);
jest.mock('../../../../utils/vrpc/vrpcInterface', () => require('../testKit').mockVrpc);
jest.mock('../../../../utils/auth/authBox', () => ({requestPrivKey: async () => mockProviderHolder.key}));
jest.mock('../../../../utils/api/channels/verusid/callCreators', () => ({
  ...jest.requireActual('../../../../utils/api/channels/verusid/callCreators'),
  getCurrency: async (system, id) => ({result: {currencyid: id, ...mockProviderHolder.currencies[id]}}),
}));
jest.mock('../../../../utils/web3/provider', () => ({getWeb3ProviderForNetwork: () => mockProviderHolder.web3}));
jest.mock('../convertedCoin', () => ({addConvertedCoin: jest.fn(), completeConvertedCoins: jest.fn()}));
import {coinsList} from '../../../../utils/CoinData/CoinsList';
import {DEFAULT_ERC20_ABI} from '../../../../utils/constants/abi';
import {VERUS_BRIDGE_DELEGATOR_ABI} from '../../../../utils/constants/abis/verusBridgeDelegatorAbi';
import {VERUS_BRIDGE_DELEGATOR_MAINNET_CONTRACT} from '../../../../utils/constants/web3Constants';
import {fromBase58Check, toIAddress} from 'verus-typescript-primitives';
import {advancedMaximum, emptyForm, prepareAdvanced} from '../advanced';
import {checkCustomFee, feeArrival, feeCost, feeOfChoice, feeWarning, loadFeeQuote} from '../fees';
import {conversionTargets, ownNetworkSend, sendTarget} from '../routes';
import {prepareReview} from '../review';
import {submitReview} from '../submit';
import {standardizeEthTxObj} from '../../../../utils/standardization/standardizeTxObj';
import {stopFollowing} from '../balances';
import {actions, cardOf, getState, patchAuth, patchState, resetChain} from '../testKit';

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
  async send(method, [, block] = []) {
    if (method === 'eth_getBalance') return ethers.toQuantity(block === 'pending' ? world.pending ?? world.balance : world.balance);
    if (method === 'eth_feeHistory') return {baseFeePerGas: ['0x3b9aca00', ethers.toQuantity(world.base * GWEI)], reward: [[1n, 2n, 3n].map(n => ethers.toQuantity(n * GWEI))]};
    throw new Error(`no fake for ${method}`);
  }
  async getFeeData() {
    return new ethers.FeeData(null, world.maxFee, GWEI);
  }
  async _perform(req) {
    if (req.method === 'getBalance') return world.balance;
    if (req.method === 'getTransactionCount') {
      await world.onNonce?.();
      return 7 + world.sent.length;
    }
    if (req.method === 'estimateGas') return world.gas;
    if (req.method === 'chainId') return 1;
    if (req.method === 'getBlockNumber') return 100;
    if (req.method === 'call') return world.call(req.transaction);
    if (req.method === 'broadcastTransaction') {
      const tx = ethers.Transaction.from(req.signedTransaction);
      if (world.refuses?.(tx)) throw Object.assign(new Error('insufficient funds'), {code: 'INSUFFICIENT_FUNDS'});
      world.sent.push(tx);
      if (world.lost === true || world.lost === world.sent.length) throw new Error('socket hang up');
      return tx.hash;
    }
    if (req.method === 'getTransactionReceipt') {
      const status = (await world.onReceipt?.(world.sent.length)) ?? 1;
      const tx = world.sent.find(t => t.hash === req.hash);
      return {to: tx.to, from: tx.from, contractAddress: null, hash: tx.hash, index: 0, blockHash: ethers.ZeroHash, blockNumber: 100, logsBloom: '0x', gasUsed: 50000n, cumulativeGasUsed: 50000n, gasPrice: GWEI, type: 2, status, root: null, logs: []};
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

beforeEach(async () => {
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  resetChain();
  await AsyncStorage.clear();
  Object.assign(world, {balance: 10n ** 18n, gas: 21000n, maxFee: 20n * GWEI, base: 9n, pending: null, tokens: 10n ** 24n, sent: [], lost: false, onNonce: null, onReceipt: null, refuses: null});
  world.call = ({to, data}) => {
    if (to.toLowerCase() === TOKEN) return ethers.toBeHex(data.startsWith(token.getFunction('balanceOf').selector) ? world.tokens : 1n, 32);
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
afterEach(() => {
  stopFollowing();
  jest.restoreAllMocks();
});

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

  it.each([['ETH', () => eth(), 'eth', 'ETH'], ['a token', () => usd, 'erc20', TOKEN]])('%s: the warning after a lost answer ends when the history has the transaction in a block', async (_, from, channel, coinId) => {
    world.lost = true;
    const source = from();
    const again = async () => (await prepare({source, ...ownNetworkSend(source), amount: '0.02', recipient: SHOP})).notices.some(n => n.kind === 'maybe-sent');
    await submitReview(await prepare({source, ...ownNetworkSend(source), amount: '0.02', recipient: SHOP}), {confirm: yes});
    expect(await again()).toBe(true);
    const rows = standardizeEthTxObj([{hash: world.sent[0].hash, from: WALLET.address, to: SHOP, value: '1', confirmations: '1', blockNumber: '5', timeStamp: '1'}], WALLET.address);
    patchState({ledger: {...getState().ledger, transactions: {[channel]: {[coinId]: rows}}}});
    expect(await again()).toBe(false);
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

describe('the advanced form on Ethereum', () => {
  const form = more => ({...emptyForm(), address: SHOP, amount: '6', ...more});

  it('"Receive as" with an Ethereum recipient and nothing else is no transfer: it is refused at that field', async () => {
    const {review, problems} = await prepareAdvanced({source: usd, form: form({receiveAs: 'vETH'})});
    expect(review).toBeUndefined();
    expect(problems).toEqual({receiveAs: 'This payment stays on Ethereum. Clear this field, or enter a Verus address.'});
    // Without it: a plain send, and ETH pays the fee.
    const plain = await prepareAdvanced({source: usd, form: form()});
    expect(plain.review).toMatchObject({kind: 'send', network: {crossChain: false}, fees: [{kind: 'network', ticker: 'ETH'}]});
  });

  describe('"Receive as" goes over the bridge, also with "Export to" empty', () => {
    const toVerus = more => form({address: 'RTqQe58LSj2yr5CrwYFwcsAQ1edQwmrkUU', receiveAs: 'vETH', ...more});
    beforeEach(() => (mockProviderHolder.currencies.vETH = {currencyid: VETH, fullyqualifiedname: 'vETH'}));

    it('more than eight decimals are refused, never cut', async () => {
      expect((await prepareAdvanced({source: eth(), form: toVerus({amount: '0.123456789'})})).problems).toEqual({amount: 'Use no more than 8 decimal places.'});
      const {review} = await prepareAdvanced({source: eth(), form: toVerus({amount: '0.12345678'})});
      expect(review).toMatchObject({pay: {amount: '0.12345678', enteredText: null}, network: {crossChain: true}});
      // On Ethereum itself every wei counts.
      expect((await prepareAdvanced({source: eth(), form: form({amount: '0.123456789'})})).review.pay.amount).toBe('0.123456789');
    });

    it('MAX fits too', () => {
      const source = eth('0.123456789012345678');
      expect(advancedMaximum({source, form: toVerus()}).amount).toBe('0.12345678');
      expect(advancedMaximum({source, form: form()}).amount).toBe('0.123456789012345678');
      expect(advancedMaximum({source: eth('0.000000001'), form: toVerus()}).disabled).toBe(true);
    });
  });

  it('a plain transfer never shows as one to another network', async () => {
    const {target, route} = ownNetworkSend(usd);
    const {review, problem} = await prepareReview({source: usd, target, route: {...route, crossChain: true}, amount: '6', recipient: SHOP});
    expect(review).toBeUndefined();
    expect(problem.kind).toBe('route');
  });
});

describe('a token over the bridge', () => {
  // The bridge lists `coin` as the currency vETH, so that a send of it arrives on Verus.
  const overBridge = async (coin, amount) => {
    mockProviderHolder.currencies[VETH] = {fullyqualifiedname: 'USDX.vETH'};
    const call = world.call;
    world.call = tx => {
      if (tx.data.startsWith(bridge.getFunction('getTokenList').selector)) return bridge.encodeFunctionResult('getTokenList(uint256,uint256)', [[tokenRow.map((v, i) => (i === 1 ? coin.currency_id : v))]]);
      return call({...tx, to: tx.to.toLowerCase() === coin.currency_id ? TOKEN : tx.to});
    };
    const key = {addresses: [WALLET.address], pubKey: '', encryptedPrivKey: 'x'};
    patchAuth({activeAccount: {id: 'Main', accountHash: 'A', testnetOverrides: {}, keys: {[coin.id]: {erc20: key}}}});
    const source = sourceOf(coin, 'erc20', '5000');
    const target = sendTarget(source, {[VETH]: [{destination: {currencyid: VETH, fullyqualifiedname: 'USDX.vETH'}, exportto: {currencyid: VERUS, fullyqualifiedname: 'VRSC'}, mapping: true, price: 1}]});
    const network = target.networks.find(n => n.networkId === VERUS);
    return {source, target: network, route: network.routes[0], amount, recipient: 'RTqQe58LSj2yr5CrwYFwcsAQ1edQwmrkUU'};
  };
  const withContract = address => ({...USD, id: address, currency_id: address});
  const USDT = withContract('0xdac17f958d2ee523a2206206994597c13d831ec7');
  const approved = tx => token.parseTransaction(tx).args[1];
  const named = () => world.sent.map(tx => (tx.to === VERUS_BRIDGE_DELEGATOR_MAINNET_CONTRACT ? 'transfer' : token.parseTransaction(tx).name));

  it('USDT: the review counts both approvals and the transfer', async () => {
    const form = await overBridge(USDT, '2');
    const review = await prepare(form);
    expect((await submitReview(review, {confirm: yes})).status).toBe('sent');
    expect(named()).toEqual(['approve', 'approve', 'transfer']);
    expect(world.sent.slice(0, 2).map(approved)).toEqual([0n, 2000000n]);
    const most = world.sent.reduce((sum, tx) => sum + tx.gasLimit * tx.maxFeePerGas, 0n);
    expect(ethers.formatEther(most)).toBe(review.fees.find(f => f.kind === 'network').maximum);
    // One wei less than all of it, with the bridge fee, is not enough.
    world.balance = most + world.sent[2].value;
    expect((await prepareReview(form)).problem).toBeUndefined();
    world.balance -= 1n;
    expect((await prepareReview(form)).problem).toMatchObject({kind: 'fee-funds'});
  });

  it('DAI: 1,000 with 18 decimals is approved in full', async () => {
    const dai = {...withContract('0x6b175474e89094c44da98b954eedeac495271d0f'), decimals: 18};
    const review = await prepare(await overBridge(dai, '1000'));
    expect((await submitReview(review, {confirm: yes})).status).toBe('sent');
    expect(named()).toEqual(['approve', 'transfer']);
    expect(approved(world.sent[0])).toBe(1000n * 10n ** 18n);
  });

  describe('the tokens are gone', () => {
    const none = {kind: 'funds', message: 'Not enough USDX for this amount and the network fee.'};

    it('before the review: there is none', async () => {
      world.tokens = 1999999n;
      expect((await prepareReview(await overBridge(USD, '2'))).problem).toMatchObject(none);
    });

    it('after the review: no approval goes out, also when nobody answers how many there are', async () => {
      const review = await prepare(await overBridge(USD, '2'));
      world.tokens = 1999999n;
      expect(await submitReview(review, {confirm: yes})).toMatchObject({status: 'refused', problem: none});
      world.tokens = 3000000n;
      const next = await prepare(await overBridge(USD, '3'));
      const call = world.call;
      world.call = tx => {
        if (tx.data.startsWith(token.getFunction('balanceOf').selector)) throw new Error('timeout');
        return call(tx);
      };
      expect(await submitReview(next, {confirm: yes})).toMatchObject({status: 'refused'});
      expect(world.sent).toHaveLength(0);
    });

    it.each([['the approval', USD, 1], ['the reset of USDT', USDT, 1], ['both approvals of USDT', USDT, 2]])('after %s: nothing more goes out', async (_, coin, approvals) => {
      const review = await prepare(await overBridge(coin, '2'));
      world.onReceipt = n => {
        if (n === approvals) world.tokens = 0n;
        return 1;
      };
      expect(await submitReview(review, {confirm: yes})).toMatchObject({status: 'refused', problem: {kind: 'approval-sent', cause: 'funds'}});
      expect(named()).toEqual(Array(approvals).fill('approve'));
    });
  });

  describe('an approval that went out without the transfer is told as such', () => {
    const wentThrough = {status: 'refused', again: true, problem: {kind: 'approval-sent', approval: 'confirmed', message: 'The token approval went through and cost a network fee, but the USDX was not sent.'}};

    it('a lock while the approval waits for its block', async () => {
      const review = await prepare(await overBridge(USD, '2'));
      world.onReceipt = () => {
        patchAuth({sessionEpoch: 2});
        return 1;
      };
      const result = await submitReview(review, {confirm: yes});
      expect(result).toMatchObject(wentThrough);
      expect(result.problem).toMatchObject({cause: 'session', txids: [world.sent[0].hash]});
      expect(named()).toEqual(['approve']);
      // Six decimals for the token.
      expect(approved(world.sent[0])).toBe(2000000n);
    });

    it('the balance and the history of ETH are read again: the approval cost a fee', async () => {
      patchState({
        coins: {...getState().coins, activeCoinsForUser: [ETH, USD]},
        updates: {coinUpdateTracker: Object.fromEntries([['ETH', 'eth'], [TOKEN, 'erc20']].map(([id, channel]) => [id, {get_transactions: {needs_update: true, channels: [channel], busy: {}}}]))},
      });
      const review = await prepare(await overBridge(USD, '2'));
      world.refuses = tx => tx.to === VERUS_BRIDGE_DELEGATOR_MAINNET_CONTRACT;
      actions.length = 0;
      expect(await submitReview(review, {confirm: yes})).toMatchObject(wentThrough);
      await new Promise(resolve => setTimeout(resolve, 20));
      const expired = actions.filter(a => a.type === 'EXPIRE_COIN_DATA').map(a => `${a.chainTicker} ${a.dataType}`);
      expect(expired).toEqual(expect.arrayContaining(['ETH get_balances', 'ETH get_transactions']));
    });

    it('no connection after the approval: not unclear, because the transfer never went out', async () => {
      const review = await prepare(await overBridge(USD, '2'));
      let nonces = 0;
      world.onNonce = () => {
        nonces += 1;
        if (nonces === 2) throw new Error('socket hang up');
      };
      expect(await submitReview(review, {confirm: yes})).toMatchObject(wentThrough);
      expect(named()).toEqual(['approve']);
    });

    it('the network refuses the transfer', async () => {
      const review = await prepare(await overBridge(USD, '2'));
      world.refuses = tx => tx.to === VERUS_BRIDGE_DELEGATOR_MAINNET_CONTRACT;
      expect(await submitReview(review, {confirm: yes})).toMatchObject({...wentThrough, problem: {...wentThrough.problem, cause: 'funds'}});
    });

    it('a lost answer to the approval itself', async () => {
      const review = await prepare(await overBridge(USD, '2'));
      world.lost = 1;
      expect(await submitReview(review, {confirm: yes})).toMatchObject({status: 'refused', problem: {kind: 'approval-sent', approval: 'unclear', message: 'The token approval may have been sent and can cost a network fee. The USDX was not sent.'}});
      expect(named()).toEqual(['approve']);
    });

    it('an approval that failed in its block', async () => {
      const review = await prepare(await overBridge(USD, '2'));
      world.onReceipt = () => 0;
      expect(await submitReview(review, {confirm: yes})).toMatchObject({status: 'refused', problem: {kind: 'approval-sent', approval: 'failed', message: 'The token approval failed and cost a network fee. The USDX was not sent.'}});
      expect(named()).toEqual(['approve']);
    });

    it.each([
      ['the reset is in a block, the new approval fails', () => (world.onReceipt = n => (n === 1 ? 1 : 0)), 'failed', 'The old token approval was reset, but the new one failed. Both cost a network fee. The USDT was not sent.', ['approve', 'approve']],
      ['the reset fails', () => (world.onReceipt = () => 0), 'failed', 'The reset of the old token approval failed and cost a network fee. The USDT was not sent.', ['approve']],
      ['the reset is in a block, the network refuses the new approval', () => (world.refuses = () => world.sent.length === 1), 'confirmed', 'The old token approval was reset and cost a network fee. The new approval and the USDT were not sent.', ['approve']],
      ['both are in a block, the network refuses the transfer', () => (world.refuses = () => world.sent.length === 2), 'confirmed', 'Two token approvals went through and cost network fees, but the USDT was not sent.', ['approve', 'approve']],
    ])('USDT: %s', async (_, happens, approval, message, sent) => {
      const review = await prepare(await overBridge(USDT, '2'));
      happens();
      expect(await submitReview(review, {confirm: yes})).toMatchObject({status: 'refused', problem: {kind: 'approval-sent', approval, message}});
      expect(named()).toEqual(sent);
    });

    it('an approval that was refused cost nothing, and a lost transfer stays unclear', async () => {
      world.refuses = () => true;
      expect(await submitReview(await prepare(await overBridge(USD, '2')), {confirm: yes})).toMatchObject({status: 'refused', problem: {kind: 'funds'}});
      world.refuses = null;
      world.lost = 2;
      expect(await submitReview(await prepare(await overBridge(USD, '3')), {confirm: yes})).toMatchObject({status: 'unclear'});
      expect(named()).toEqual(['approve', 'transfer']);
    });
  });
});

describe('a lock while the nonce is looked up', () => {
  const sign = () => jest.spyOn(ethers.Wallet.prototype, 'signTransaction');
  const lock = () => patchAuth({sessionEpoch: 2});

  it.each([
    ['ETH', () => eth(), '0.06'],
    ['a token', () => usd, '6'],
  ])('%s: nothing is signed', async (_, sourceFor, amount) => {
    const source = sourceFor();
    const review = await prepare({source, ...ownNetworkSend(source), amount, recipient: SHOP});
    const signed = sign();
    world.onNonce = lock;
    expect(await submitReview(review, {confirm: yes})).toMatchObject({status: 'refused', problem: {kind: 'session'}});
    expect(signed).not.toHaveBeenCalled();
    expect(world.sent).toHaveLength(0);
  });

  it('a lock during the signature: the signed payment is not sent', async () => {
    const source = eth();
    const review = await prepare({source, ...ownNetworkSend(source), amount: '0.07', recipient: SHOP});
    const real = ethers.Wallet.prototype.signTransaction;
    sign().mockImplementation(async function (tx) {
      lock();
      return real.call(this, tx);
    });
    expect(await submitReview(review, {confirm: yes})).toMatchObject({status: 'refused', problem: {kind: 'session'}});
    expect(world.sent).toHaveLength(0);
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
    expect(review.fees[1].maximum).toBe(ethers.formatEther(tx.gasLimit * tx.maxFeePerGas));
    const transfer = sentTransfer(tx);
    expect(transfer.currencyvalue.currency.toLowerCase()).toBe(hex(VETH));
    expect(transfer.currencyvalue.amount).toBe(10000000n);
    expect(transfer.destination.destinationaddress).toBe(`0x${fromBase58Check(RECIPIENT).hash.toString('hex')}`);
  });

  it('ETH MAX over the bridge: every wei of the fee stays in the wallet, and not more', async () => {
    // A price that is no round number of 0.00000001 ETH.
    world.maxFee = 20n * GWEI + 1n;
    world.gas = 200003n;
    const source = eth();
    const network = sendTarget(source, {[VETH]: [vethPath]}).networks.find(n => n.networkId === VERUS);
    const form = {source, target: network, route: network.routes[0], recipient: RECIPIENT};
    const review = await prepare({...form, amount: '1'});
    expect(review.pay.enteredText).toBe('1');
    await submitReview(review, {confirm: yes});
    const [tx] = world.sent;
    const most = tx.value + tx.gasLimit * tx.maxFeePerGas;
    expect(ethers.formatEther(tx.value - 3n * 10n ** 15n)).toBe(review.pay.amount);
    expect(world.balance - most).toBeGreaterThanOrEqual(0n);
    // The amount counts in 0.00000001: less than one of these stays behind.
    expect(world.balance - most).toBeLessThan(10n ** 10n);
    // One wei too little is not enough for this amount.
    world.balance = most - 1n;
    expect((await prepare({...form, amount: review.pay.amount})).pay.enteredText).toBe(review.pay.amount);
  });

  it('ETH MAX over the bridge next to a payment on its way: its ETH does not count', async () => {
    world.pending = 5n * 10n ** 17n;
    const source = eth('0.5');
    const network = sendTarget(source, {[VETH]: [vethPath]}).networks.find(n => n.networkId === VERUS);
    const review = await prepare({source, target: network, route: network.routes[0], recipient: RECIPIENT, amount: '0.5'});
    expect(review.pay.enteredText).toBe('0.5');
    await submitReview(review, {confirm: yes});
    const [tx] = world.sent;
    expect(tx.value + tx.gasLimit * tx.maxFeePerGas).toBeLessThanOrEqual(world.pending);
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
