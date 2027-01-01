// The other kinds of transfer through the same review and send: Bitcoin, private, before a launch, a burn,
// and the advanced form.
jest.mock('@react-native-community/netinfo', () => ({__esModule: true, default: {fetch: async () => ({isConnected: true})}}));
jest.mock('../../../../utils/vrpc/vrpcInterface', () => require('../testKit').mockVrpc);
jest.mock('../../../../store', () => require('../testKit').mockStoreModule);
jest.mock('../../../../utils/auth/authBox', () => require('../testKit').mockAuthBox);
jest.mock('../convertedCoin', () => ({addConvertedCoin: jest.fn(), completeConvertedCoins: jest.fn()}));
const mockElectrum = {};
jest.mock('../../../../utils/api/channels/electrum/callCreators', () => ({
  // Read at the call: pushTx itself imports this module.
  txPreflight: (...a) => require('../../../../utils/api/channels/electrum/requests/pushTx').txPreflight(...a),
  sendRawTx: (...a) => require('../../../../utils/api/channels/electrum/requests/pushTx').sendRawTx(...a),
  electrumRequest: (...a) => mockElectrum.request(...a),
  postElectrum: (...a) => mockElectrum.post(...a),
  getMerkleRoot: async (coin, txid, height) => ({result: {index: 1, height, root: 'root'}}),
  getBlockInfo: async () => ({result: {merkle_root: 'root'}}),
}));
const mockPrivate = {};
jest.mock('react-native-verus', () => ({getSynchronizerInstance: async () => ({sendToAddress: (...a) => mockPrivate.send(...a)}), Tools: {}}));
jest.mock('../../../../utils/api/channels/dlight/requests/getPrivateBalance', () => ({getPrivateBalance: async () => ({result: mockPrivate.balance})}));
jest.mock('../../../../utils/keys', () => ({...jest.requireActual('../../../../utils/keys'), isDlightSpendingKey: () => false}));
import AsyncStorage from '@react-native-async-storage/async-storage';
import {toBech32} from 'verus-typescript-primitives/dist/utils/sapling';
import {address, ECPair, networks, Transaction} from 'bitgo-utxo-lib';
import {loadUnclearPaymentsForUser} from '../../../../utils/asyncStore/unclearPaymentsStorage';
import {coinsList} from '../../../../utils/CoinData/CoinsList';
import {getParsedTransactionId} from '../../../../utils/api/channels/electrum/transactionId';
import {resetUnresolvedElectrumBroadcasts} from '../../../../utils/api/channels/electrum/requests/pushTx';
import {BASKET, CHANNEL, chain, definitionOf, getState, MINE, paidBy, patchAuth, patchState, PRIVATE_SHOP, resetChain, SHOP, SYSTEM, TOKEN, TOKEN_COIN, VRSCTEST, mockAuthBox} from '../testKit';
import {prepareAdvanced, prepareBurn, checkAdvanced} from '../advanced';
import {transferAssets} from '../assets';
import {conversionTargets, ownNetworkSend} from '../routes';
import {prepareReview} from '../review';
import {submitReview} from '../submit';
import {stopFollowing} from '../balances';

const PRIVATE = toBech32('zs', Buffer.alloc(43, 7));
const yes = async () => ({status: 'confirmed'});
const verusSource = id => transferAssets(getState()).assets.find(a => a.id === id).ready[0];
const prepare = async form => {
  const {review, problem} = await prepareReview(form);
  if (problem) throw new Error(`${problem.kind}: ${problem.message}`);
  return review;
};
beforeEach(async () => {
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  resetChain();
  await AsyncStorage.clear();
});
afterEach(() => {
  stopFollowing();
  jest.restoreAllMocks();
});

describe('Bitcoin', () => {
  const btc = networks.btc;
  const key = ECPair.makeRandom({network: btc, rng: size => Buffer.alloc(size, 1)});
  const shop = 'bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4';
  const source = {coin: {...coinsList.BTC, electrum_endpoints: ['a:1:t']}, channel: 'electrum', address: key.getAddress(), balance: '0.001', title: 'Main', card: {id: 'MAIN_WALLET'}};
  const quote = {kind: 'btc', tiers: [{feePerByte: 2}, {feePerByte: 4}, {feePerByte: 8}]};
  const form = more => ({source, ...ownNetworkSend(source), amount: '0.0005', recipient: shop, feeQuote: quote, ...more});
  let sent;
  let realKey;
  beforeEach(() => {
    resetUnresolvedElectrumBroadcasts();
    const parent = new Transaction(btc);
    parent.addInput(Buffer.alloc(32), 0);
    parent.addOutput(address.toOutputScript(key.getAddress(), btc), 100000);
    const id = getParsedTransactionId(parent);
    sent = [];
    mockElectrum.request = async (coin, method) => {
      if (method === 'listunspent') return {result: [{tx_hash: id, tx_pos: 0, value: 100000, height: 5}], blockHeight: 9, electrumUsed: null};
      if (method === 'gettransaction') return {result: parent.toHex()};
      throw new Error(method);
    };
    mockElectrum.post = async (servers, method, {rawtx}) => {
      sent.push(Transaction.fromHex(rawtx, btc));
      return {result: getParsedTransactionId(sent[0])};
    };
    patchAuth({activeAccount: {...getState().authentication.activeAccount, keys: {BTC: {electrum: {addresses: [key.getAddress()], encryptedPrivKey: 'x'}}}}});
    realKey = mockAuthBox.requestPrivKey;
    mockAuthBox.requestPrivKey = async () => key.toWIF();
  });
  afterEach(() => (mockAuthBox.requestPrivKey = realKey));

  it('signs the amount, the address and the fee of the review', async () => {
    const review = await prepare(form({feeChoice: {id: 'fast'}}));
    expect(review).toMatchObject({pay: {amount: '0.0005', ticker: 'BTC'}, fee: {kind: 'btc', title: 'Fast'}, arrives: 'About 10 min'});
    expect((await submitReview(review, {confirm: yes})).status).toBe('sent');
    const [tx] = sent;
    expect(tx.outs[0].value).toBe(50000);
    expect(address.fromOutputScript(tx.outs[0].script, btc)).toBe(shop);
    const fee = 100000 - tx.outs.reduce((sum, o) => sum + o.value, 0);
    expect(fee).toBe(Math.round(Number(review.fees[0].amount) * 1e8));
    // 8 sat for each byte, as chosen (the size of the signature can differ a little).
    expect(fee / tx.byteLength()).toBeGreaterThan(7.5);
  });

  it('MAX leaves the fee', async () => {
    const review = await prepare(form({amount: '0.001'}));
    expect(review.pay.enteredText).toBe('0.001');
    await submitReview(review, {confirm: yes});
    expect(sent[0].outs).toHaveLength(1);
    expect(sent[0].outs[0].value).toBe(Math.round(Number(review.pay.amount) * 1e8));
  });

  it('a change that is too small to exist is part of the fee that the review shows', async () => {
    // 100,000 - 99,500 leaves 274 after 1 sat/vB: no node takes an output that small.
    const review = await prepare(form({amount: '0.000995', feeChoice: {id: 'custom', fee: {feePerByte: 1}}}));
    expect(review).toMatchObject({pay: {amount: '0.000995'}, fees: [{amount: '0.000005', maximum: '0.000005'}], total: [{amount: '0.001'}]});
    expect((await submitReview(review, {confirm: yes})).status).toBe('sent');
    expect(sent[0].outs.map(o => o.value)).toEqual([99500]);
  });

  it('a lock while a server is chosen for the broadcast: the signed payment stays here', async () => {
    const review = await prepare(form());
    mockElectrum.post = async (servers, method, data, toSkip, timeoutMs, beforeDispatch) => {
      patchAuth({sessionEpoch: 2});
      await beforeDispatch().catch(e => {
        throw Object.assign(e, {requestDispatched: false});
      });
      throw new Error('it was sent');
    };
    expect(await submitReview(review, {confirm: yes})).toMatchObject({status: 'refused', problem: {kind: 'session'}});
  });

  it('the warning after a lost answer ends when the history has the transaction in a block', async () => {
    mockElectrum.post = async (servers, method, {rawtx}, toSkip, timeoutMs, beforeDispatch) => {
      await beforeDispatch();
      sent.push(Transaction.fromHex(rawtx, btc));
      throw new Error('socket hang up');
    };
    jest.useFakeTimers({advanceTimers: 100});
    expect((await submitReview(await prepare(form()), {confirm: yes})).status).toBe('unclear');
    jest.useRealTimers();
    const again = async () => (await prepare(form())).notices.some(n => n.kind === 'maybe-sent');
    expect(await again()).toBe(true);
    // As txDecoder.js gives it: two rows in one for a payment with change, and the ID as decimal bytes.
    const row = {confirmed: true, txid: sent[0].getId()};
    patchState({ledger: {...getState().ledger, transactions: {electrum: {BTC: [[{...row, type: 'sent'}, {...row, type: 'received'}]]}}}});
    expect(await again()).toBe(false);
  });

  it('refused by the network, and too small an amount', async () => {
    mockElectrum.post = async () => ({result: null, error: {code: 1, message: 'the transaction was rejected by network rules.\n\nmin relay fee not met'}});
    expect(await submitReview(await prepare(form()), {confirm: yes})).toMatchObject({status: 'refused', problem: {kind: 'rejected'}});
    expect((await prepareReview(form({amount: '0.00000545'}))).problem.kind).toBe('amount');
  });
});

describe('from the private address', () => {
  const zs = PRIVATE;
  const source = {coin: VRSCTEST, channel: 'dlight_private', address: 'zs1own', balance: '3', title: 'Private', card: {id: 'PRIVATE_WALLET', name: 'Private'}};
  beforeEach(() => {
    mockPrivate.balance = {confirmed: '3', pending: '0'};
    mockPrivate.send = jest.fn(async () => ({txid: 'ef'.repeat(32)}));
    global.Response = class {
      constructor(body) {
        this.body = body;
      }
      json() {
        return Promise.resolve(JSON.parse(this.body));
      }
    };
    patchAuth({activeAccount: {...getState().authentication.activeAccount, keys: {VRSCTEST: {dlight_private: {addresses: ['zs1own']}}}}});
  });
  const form = more => ({source, ...ownNetworkSend(source), amount: '1', recipient: zs, memo: 'Thanks', ...more});

  it('the memo travels with it', async () => {
    const review = await prepare(form());
    expect(review).toMatchObject({memo: 'Thanks', from: {kind: 'private', title: 'Private'}, notices: []});
    expect(await submitReview(review, {confirm: yes})).toEqual({status: 'sent', txid: 'ef'.repeat(32)});
    expect(mockPrivate.send).toHaveBeenCalledWith(expect.objectContaining({zatoshi: '100000000', toAddress: zs, memo: 'Thanks'}));
  });
  it('to a public address: no memo, and the review says that it is public', async () => {
    expect((await prepareReview(form({recipient: SHOP}))).problem.kind).toBe('recipient');
    const review = await prepare(form({recipient: SHOP, memo: ''}));
    expect(review.notices.map(n => n.kind)).toEqual(['public']);
  });
  it('an error after the hand-over is unclear', async () => {
    mockPrivate.send = async () => {
      throw new Error('Failed to spend');
    };
    expect((await submitReview(await prepare(form({amount: '1.1'})), {confirm: yes})).status).toBe('unclear');
    expect((await prepare(form({amount: '1.1'}))).notices.map(n => n.kind)).toContain('maybe-sent');
  });
  // The texts of RustBackend.proposeTransfer (Android): the transaction does not exist yet.
  it.each([
    'Address is for the wrong network',
    'Error creating transaction request: RecipientMissingMemo',
    'Error creating transaction proposal: Insufficient balance (have 0, need 100010000 including fee)',
    'Error creating transaction proposal: Must scan blocks first',
  ])('refused while the proposal is made, nothing was sent: %s', async message => {
    mockPrivate.send = async () => {
      throw new Error(message);
    };
    const result = await submitReview(await prepare(form({amount: '1.2'})), {confirm: yes});
    expect(result).toMatchObject({status: 'refused', again: true, problem: {message: expect.stringContaining('Nothing was sent.')}});
    expect((await prepare(form({amount: '1.2'}))).notices).toEqual([]);
  });
  it.each(['Transaction submit failed', 'Failed to spend', 'io: Address is for the wrong network'])('any other text stays unclear: %s', async message => {
    mockPrivate.send = async () => {
      throw new Error(message);
    };
    expect((await submitReview(await prepare(form({amount: '1.3'})), {confirm: yes})).status).toBe('unclear');
  });
  describe('sent again after "Send again?"', () => {
    const lost = async () => {
      throw new Error('Failed to spend');
    };
    const asks = review => review.notices.some(n => n.kind === 'maybe-sent');
    const again = review => submitReview(review, {confirm: yes, accepted: ['maybe-sent']});
    const kept = async () => (await loadUnclearPaymentsForUser(getState().authentication.activeAccount.accountHash)).length;
    let review;
    beforeEach(async () => {
      const works = mockPrivate.send;
      mockPrivate.send = lost;
      expect((await submitReview(await prepare(form()), {confirm: yes})).status).toBe('unclear');
      mockPrivate.send = works;
      review = await prepare(form());
      expect(asks(review)).toBe(true);
    });

    it('sent: the question is answered, and the next review does not ask', async () => {
      expect((await again(review)).status).toBe('sent');
      expect(asks(await prepare(form()))).toBe(false);
      expect(await kept()).toBe(0);
    });
    it('refused, cancelled or unclear: it still asks', async () => {
      expect((await submitReview(review, {confirm: async () => ({status: 'cancelled'}), accepted: ['maybe-sent']})).status).toBe('cancelled');
      expect(await kept()).toBe(1);
      mockPrivate.send = async () => {
        throw new Error('Insufficient balance');
      };
      expect((await again(review)).status).toBe('refused');
      expect(await kept()).toBe(1);
      review = await prepare(form());
      expect(asks(review)).toBe(true);
      mockPrivate.send = lost;
      expect((await again(review)).status).toBe('unclear');
      expect(await kept()).toBe(2);
    });
    it('an unclear payment from after the question, and one to another person, stay', async () => {
      mockPrivate.send = lost;
      expect((await again(await prepare(form()))).status).toBe('unclear');
      expect((await submitReview(await prepare(form({recipient: PRIVATE_SHOP})), {confirm: yes})).status).toBe('unclear');
      mockPrivate.send = async () => ({txid: 'ef'.repeat(32)});
      expect((await again(review)).status).toBe('sent');
      expect(await kept()).toBe(2);
      expect(asks(await prepare(form()))).toBe(true);
      expect(asks(await prepare(form({recipient: PRIVATE_SHOP})))).toBe(true);
    });
    it('the phone cannot take them out: it is still sent', async () => {
      const realSet = AsyncStorage.setItem;
      mockPrivate.send = async () => {
        AsyncStorage.setItem = async () => {
          throw new Error('disk full');
        };
        return {txid: 'ef'.repeat(32)};
      };
      try {
        expect(await again(review)).toEqual({status: 'sent', txid: 'ef'.repeat(32)});
      } finally {
        AsyncStorage.setItem = realSet;
      }
      expect(asks(await prepare(form()))).toBe(true);
    });
  });
  it('a balance that changed does not change the amount', async () => {
    const review = await prepare(form({amount: '3'}));
    expect(review.pay.amount).toBe('2.9999');
    mockPrivate.balance = {confirmed: '2.9999', pending: '0'};
    expect(await submitReview(review, {confirm: yes})).toMatchObject({status: 'refused', problem: {kind: 'changed'}});
    expect(mockPrivate.send).not.toHaveBeenCalled();
  });
});

describe('before a launch', () => {
  const path = {destination: {...definitionOf(BASKET), startblock: 9320, minpreconversion: [50000, 0]}, prelaunch: true, price: 1};
  const formOf = () => {
    const source = verusSource('VRSCTEST');
    const [target] = conversionTargets(source, {[BASKET]: [path]});
    return {source, target: target.networks[0], route: target.networks[0].routes[0], amount: '5', recipient: SHOP};
  };
  it('goes to the address that pays, has no price, and says that it cannot be cancelled', async () => {
    const review = await prepare(formOf());
    expect(review).toMatchObject({
      kind: 'preconvert',
      to: {address: MINE, own: true, refunds: true},
      receive: {amount: null, atLaunch: true},
      launch: {countdown: 'in 3 days', minimums: [{amount: '50000'}]},
      arrives: expect.stringMatching(/^At launch, /),
    });
    expect(review.notices.map(n => n.kind)).toEqual(['no-cancel']);
    expect((await submitReview(review, {confirm: yes})).status).toBe('sent');
  });
  it('a coin that launched meanwhile is not converted at an unknown price', async () => {
    const form = formOf();
    form.route = {...form.route, launchDefinition: {...form.route.launchDefinition, startblock: 4000}};
    expect((await prepareReview(form)).problem.kind).toBe('route');
  });
});

describe('a burn', () => {
  it('burns the token of the review, and only a token', async () => {
    resetChain({native: 1e8, token: 5e8});
    const review = (await prepareBurn({source: verusSource(TOKEN_COIN.id), amount: '2'})).review;
    expect(review).toMatchObject({kind: 'burn', pay: {currencyId: TOKEN, amount: '2'}, to: {address: MINE}, arrives: null});
    expect(review.notices[0]).toMatchObject({kind: 'burn', level: 'danger'});
    expect((await submitReview(review, {confirm: yes})).status).toBe('sent');
    expect(paidBy(chain.offered[0])[MINE]?.[TOKEN]).toBe(3e8);
    expect((await prepareBurn({source: verusSource('VRSCTEST'), amount: '0.1'})).problem).toMatchObject({kind: 'route', message: 'Only token currencies can be burned.'});
  });
});

describe('the advanced form', () => {
  const form = more => ({address: SHOP, amount: '1', convertTo: '', via: '', exportTo: '', receiveAs: '', preconvert: false, ...more});
  const source = () => verusSource('VRSCTEST');

  it('shows every wrong field at once', () => {
    expect(checkAdvanced({source: source(), form: form({address: '', amount: '99', via: 'basket'})})).toEqual({
      address: 'Enter an address or VerusID.',
      amount: 'Not enough VRSCTEST. 10 VRSCTEST available.',
      convertTo: 'Choose what to convert to through this basket.',
    });
  });
  it('currency names, a basket, and the same review as the pages', async () => {
    const {review} = await prepareAdvanced({source: source(), form: form({convertTo: 'gold', via: 'Basket'})});
    expect(review).toMatchObject({kind: 'convert', receive: {currencyId: TOKEN, amount: '2'}, route: {via: BASKET}, to: {address: SHOP}, from: {channel: CHANNEL}});
    expect((await submitReview(review, {confirm: yes})).status).toBe('sent');
  });
  it('a plain send', async () => {
    const {review} = await prepareAdvanced({source: source(), form: form({address: 'alice@'})});
    expect(review).toMatchObject({kind: 'send', to: {name: 'alice@'}, network: {from: {id: SYSTEM}, crossChain: false}});
  });
  it('an unknown currency, and a VerusID that is not active, belong to their fields', async () => {
    expect(await prepareAdvanced({source: source(), form: form({convertTo: 'vUSDX'})})).toMatchObject({problems: {convertTo: 'Currency “vUSDX” was not found.'}, problem: {kind: 'currency', field: 'convertTo'}});
    expect((await prepareAdvanced({source: source(), form: form({address: 'old@'})})).problems.address).toMatch(/can’t receive funds/);
    chain.offline = true;
    expect((await prepareAdvanced({source: source(), form: form({convertTo: 'gold'})})).problem).toMatchObject({kind: 'connection', field: 'form'});
  });
});
