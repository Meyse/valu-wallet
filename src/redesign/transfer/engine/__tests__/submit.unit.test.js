// Review and send, on a fake chain: what the review shows is what gets signed, once.
jest.mock('../../../../utils/vrpc/vrpcInterface', () => require('../testKit').mockVrpc);
jest.mock('../../../../store', () => require('../testKit').mockStoreModule);
jest.mock('../../../../utils/auth/authBox', () => require('../testKit').mockAuthBox);
jest.mock('@react-native-community/netinfo', () => ({__esModule: true, default: {fetch: jest.fn(), addEventListener: () => () => {}}}));
jest.mock('../convertedCoin', () => ({addConvertedCoin: jest.fn(), completeConvertedCoins: jest.fn()}));
import AsyncStorage from '@react-native-async-storage/async-storage';
import NetInfo from '@react-native-community/netinfo';
import {ALICE, BASKET, CHANNEL, chain, getState, keys, MINE, OLD, PATHS, paidBy, patchAuth, patchState, resetChain, SHOP, spendUnconfirmed, SYSTEM, TOKEN, TOKEN_COIN, actions} from '../testKit';
import {transferAssets} from '../assets';
import {conversionTargets, estimateSource, ownNetworkSend} from '../routes';
import {changesBetween, prepareReview} from '../review';
import {clearSubmission, getSubmission, submitReview} from '../submit';
import {stopFollowing} from '../balances';
import {addConvertedCoin} from '../convertedCoin';

const yes = jest.fn(async () => ({status: 'confirmed', reason: null}));
const sourceOf = id => transferAssets(getState()).assets.find(a => a.id === id).ready[0];
const sendForm = more => {
  const source = sourceOf('VRSCTEST');
  return {source, ...ownNetworkSend(source), amount: '2', recipient: SHOP, ...more};
};
const convertForm = more => {
  const source = sourceOf('VRSCTEST');
  const target = conversionTargets(source, PATHS).find(t => t.currencyId === TOKEN).networks[0];
  const route = target.routes.find(r => r.via === BASKET);
  return {source, target, route, amount: '2', recipient: MINE, estimateSource: estimateSource(source), shown: {output: '4', marketPrice: '2.1'}, ...more};
};
const prepare = async form => {
  const {review, problem} = await prepareReview(form);
  if (problem) throw new Error(`${problem.kind}: ${problem.message}`);
  return review;
};
let now;
const later = ms => (now += ms);

beforeEach(async () => {
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  now = 1e12;
  jest.spyOn(Date, 'now').mockImplementation(() => now);
  NetInfo.fetch.mockResolvedValue({isConnected: true});
  yes.mockClear();
  addConvertedCoin.mockClear();
  await AsyncStorage.clear();
  resetChain();
  clearSubmission();
});
afterEach(() => {
  stopFollowing();
  jest.restoreAllMocks();
});

describe('coins that an unconfirmed payment holds', () => {
  const WAITS = 'Your last transaction is not confirmed yet. Wait until it is, usually a few minutes, then try again.';
  it.each([['a send', sendForm], ['a conversion', convertForm]])('%s says to wait, not that the fee is missing', async (_, form) => {
    const asked = form();
    spendUnconfirmed(0);
    expect((await prepareReview(asked)).problem).toEqual({kind: 'unconfirmed', message: WAITS});
  });
  it('also when they only have to pay the fee of a token', async () => {
    resetChain({native: 10e8, token: 5e8});
    const source = sourceOf(TOKEN);
    spendUnconfirmed(0);
    expect((await prepareReview({source, ...ownNetworkSend(source), amount: '2', recipient: SHOP})).problem.kind).toBe('unconfirmed');
  });
  it('are no part of the balance after the payment', async () => {
    const asked = sendForm({amount: '1'});
    const review = await prepare({...asked, source: {...asked.source, balance: '3', held: '10', waits: true}});
    expect(review.balanceAfter.amount).toBe('1.9999');
  });
  it('a fee that really is missing still says so', async () => {
    resetChain({native: 1000, token: 5e8});
    const source = sourceOf(TOKEN);
    expect((await prepareReview({source, ...ownNetworkSend(source), amount: '2', recipient: SHOP})).problem).toMatchObject({kind: 'fee-funds', message: expect.stringMatching(/^You need at least /)});
  });
});

describe('the review is what gets signed', () => {
  it('a send: amount, recipient and fee', async () => {
    const review = await prepare(sendForm());
    expect(review).toMatchObject({
      kind: 'send',
      pay: {amount: '2', currencyId: SYSTEM, fiatText: '$1.00', enteredText: null},
      from: {address: MINE, channel: CHANNEL},
      to: {address: SHOP, own: false},
      receive: null,
      fees: [{kind: 'network', amount: '0.0001', takenFromAmount: false}],
      total: [{amount: '2.0001'}],
      arrives: '1-5 minutes',
      notices: [],
    });
    const result = await submitReview(review, {confirm: yes});
    expect(result).toEqual({status: 'sent', txid: expect.stringMatching(/^[0-9a-f]{64}$/)});
    expect(chain.offered).toHaveLength(1);
    // 2 to the shop; the rest without the fee comes back.
    expect(paidBy(chain.offered[0])).toEqual({[SHOP]: {[SYSTEM]: 2e8}, [MINE]: {[SYSTEM]: 10e8 - 2e8 - 10000}});
    expect(actions.length).toBe(3);
  });

  it('MAX: the fee comes out of the amount, and the review says so', async () => {
    const review = await prepare(sendForm({amount: '10'}));
    expect(review.pay).toMatchObject({amount: '9.9999', enteredText: '10'});
    await submitReview(review, {confirm: yes});
    expect(paidBy(chain.offered[0])).toEqual({[SHOP]: {[SYSTEM]: 999990000}});
  });

  it('a VerusID is paid at its i-address', async () => {
    const review = await prepare(sendForm({recipient: 'alice@'}));
    expect(review.to).toMatchObject({address: ALICE, name: 'alice@'});
    await submitReview(review, {confirm: yes});
    expect(paidBy(chain.offered[0])[ALICE]).toEqual({[SYSTEM]: 2e8});
  });

  it('a token: its fee is paid in the coin of the chain', async () => {
    resetChain({native: 1e8, token: 5e8});
    const source = sourceOf(TOKEN_COIN.id);
    const review = await prepare({source, ...ownNetworkSend(source), amount: '3', recipient: SHOP});
    expect(review.pay).toMatchObject({currencyId: TOKEN, amount: '3'});
    expect(review.total.map(t => [t.currencyId, t.amount])).toEqual([[TOKEN, '3'], [SYSTEM, '0.0002']]);
    await submitReview(review, {confirm: yes});
    expect(paidBy(chain.offered[0])[SHOP]).toEqual({[TOKEN]: 3e8});
  });

  it('a conversion: route, estimate, slippage and both fees', async () => {
    const review = await prepare(convertForm());
    expect(review).toMatchObject({
      kind: 'convert',
      receive: {currencyId: TOKEN, amount: '4', estimated: true},
      route: {via: BASKET},
      price: {unit: '2', percentText: '4.8%', level: 'warning'},
      to: {address: MINE, own: true},
      minimumReceived: null,
      arrives: '2-10 minutes',
    });
    // 0.05% of the amount for a basket, and the fee of the transfer.
    expect(review.fees.map(f => [f.kind, f.amount, f.takenFromAmount])).toEqual([['conversion', '0.001', true], ['network', '0.00035', false]]);
    const result = await submitReview(review, {confirm: yes});
    expect(result.status).toBe('sent');
    expect(addConvertedCoin).toHaveBeenCalledTimes(1);
  });

  it('is frozen, and an altered or an unknown object cannot be sent', async () => {
    const review = await prepare(sendForm());
    expect(Object.isFrozen(review.pay)).toBe(true);
    expect(() => {
      'use strict';
      review.to.address = MINE;
    }).toThrow();
    const copy = JSON.parse(JSON.stringify(review));
    expect(await submitReview(copy, {confirm: yes})).toMatchObject({status: 'refused', problem: {kind: 'changed'}});
    expect(yes).not.toHaveBeenCalled();
    expect(chain.offered).toHaveLength(0);
  });

  it('a node that takes more fee than planned is refused at the review', async () => {
    chain.extraFee = 50000;
    expect((await prepareReview(sendForm())).problem.kind).toBe('prepare');
  });
});

describe('what stops a review', () => {
  const kindOf = async form => (await prepareReview(form)).problem?.kind;
  it.each([
    ['a revoked VerusID', {recipient: 'old@'}, 'recipient'],
    ['a revoked VerusID by its i-address', {recipient: OLD}, 'recipient'],
    ['a VerusID that does not exist', {recipient: 'nobody@'}, 'recipient'],
    ['more than the balance', {amount: '11'}, 'funds'],
    ['too many decimals', {amount: '1.000000001'}, 'amount'],
    ['no amount', {amount: ''}, 'amount'],
  ])('%s', async (_, more, kind) => {
    expect(await kindOf(sendForm(more))).toBe(kind);
    expect(chain.funded).toBe(0);
  });

  it('a blocked address, also behind a VerusID name', async () => {
    patchState({settings: {...getState().settings, generalWalletSettings: {addressBlocklist: [{address: ALICE}]}}});
    expect(await kindOf(sendForm({recipient: 'alice@'}))).toBe('blocked');
  });

  it('no connection, and no coin for the fee', async () => {
    const form = sendForm();
    chain.offline = true;
    expect(await kindOf(form)).toBe('connection');
    resetChain({native: 0, token: 5e8});
    const source = sourceOf(TOKEN_COIN.id);
    const {problem} = await prepareReview({source, ...ownNetworkSend(source), amount: '3', recipient: SHOP});
    expect(problem).toMatchObject({kind: 'fee-funds', message: expect.stringMatching(/^You need at least 0\.0002 /)});
  });

  it('an address of another profile', async () => {
    const form = sendForm();
    patchAuth({activeAccount: {...getState().authentication.activeAccount, accountHash: 'B', keys: {}}});
    expect(await kindOf(form)).toBe('session');
  });
});

describe('one broadcast for one confirm', () => {
  it('a double tap, and a second try with the same review, send nothing more', async () => {
    const review = await prepare(sendForm());
    const [first, second] = await Promise.all([submitReview(review, {confirm: yes}), submitReview(review, {confirm: yes})]);
    expect([first.status, second.status]).toEqual(['sent', 'busy']);
    expect(await submitReview(review, {confirm: yes})).toMatchObject({status: 'refused', again: true});
    expect(yes).toHaveBeenCalledTimes(1);
    expect(chain.offered).toHaveLength(1);
  });

  it('the same payment built again before the next block is not a second payment', async () => {
    const first = await submitReview(await prepare(sendForm({amount: '1.5'})), {confirm: yes});
    const again = await submitReview(await prepare(sendForm({amount: '1.5'})), {confirm: yes});
    expect(first.status).toBe('sent');
    expect(again).toMatchObject({status: 'refused', problem: {kind: 'unconfirmed'}});
  });

  it('a screen that opens later sees the send that runs', async () => {
    const review = await prepare(sendForm({amount: '1.1'}));
    let release;
    chain.onSend = () => new Promise(resolve => (release = () => resolve(null)));
    const sending = submitReview(review, {confirm: yes});
    while (!release) await new Promise(setImmediate);
    expect(getSubmission()).toMatchObject({step: 'sending', review});
    clearSubmission();
    expect(getSubmission().step).toBe('sending');
    release();
    await sending;
    expect(getSubmission()).toMatchObject({step: null, result: {status: 'sent'}});
  });
});

describe('another session', () => {
  it('sees nothing of a send of the one before, also when it ends later', async () => {
    const review = await prepare(sendForm({amount: '1.2'}));
    let release;
    chain.onSend = () => new Promise(resolve => (release = () => resolve(null)));
    const sending = submitReview(review, {confirm: yes});
    while (!release) await new Promise(setImmediate);
    const {activeAccount} = getState().authentication;
    patchAuth({sessionEpoch: 2, activeAccount: {...activeAccount, accountHash: 'B'}});
    expect(getSubmission()).toEqual({step: null, review: null, result: null});
    release();
    await sending;
    expect(getSubmission()).toEqual({step: null, review: null, result: null});
    // The same object each time, or React would render for ever.
    expect(getSubmission()).toBe(getSubmission());
  });
});

describe('refused and unclear', () => {
  it('a fault after the send never says that nothing was sent', async () => {
    const review = await prepare(sendForm({amount: '2.8'}));
    const dispatch = () => {
      throw new Error('reducer');
    };
    expect((await submitReview(review, {confirm: yes, dispatch})).status).toBe('sent');
  });

  it('a refusal says that nothing was sent, and wants a new review', async () => {
    const review = await prepare(sendForm({amount: '2.1'}));
    chain.onSend = () => ({result: null, error: {code: -26, message: '16: bad-txns-failed-precheck'}});
    expect(await submitReview(review, {confirm: yes})).toEqual({status: 'refused', again: true, problem: {kind: 'rejected', message: 'The network rejected this transaction. Nothing was sent.'}});
  });

  it('inputs of a payment that still waits', async () => {
    const review = await prepare(sendForm({amount: '2.2'}));
    chain.onSend = () => ({result: null, error: {code: -26, message: 'txn-mempool-conflict'}});
    expect((await submitReview(review, {confirm: yes})).problem.kind).toBe('unconfirmed');
  });

  it('a lost answer is unclear: it names the transaction, cannot be sent again, and warns the next time', async () => {
    jest.useFakeTimers({doNotFake: ['Date', 'setImmediate', 'nextTick']});
    const review = await prepare(sendForm({amount: '2.3'}));
    chain.onSend = () => ({result: null, error: {code: -32603, message: 'timeout of 30000ms exceeded'}});
    const sending = submitReview(review, {confirm: yes});
    for (let i = 0; i < 40; i += 1) {
      await new Promise(setImmediate);
      jest.advanceTimersByTime(1000);
    }
    const result = await sending;
    jest.useRealTimers();
    expect(result).toMatchObject({status: 'unclear', txid: expect.stringMatching(/^[0-9a-f]{64}$/), problem: {message: expect.stringMatching(/may have been sent/)}});
    expect(await submitReview(review, {confirm: yes})).toMatchObject({status: 'refused', again: true});
    expect(chain.offered).toHaveLength(1);

    chain.onSend = null;
    const next = await prepare(sendForm({amount: '2.4'}));
    expect(next.notices[0]).toMatchObject({kind: 'maybe-sent', ask: true});
    expect(await submitReview(next, {confirm: yes})).toMatchObject({status: 'needs-answer'});
    expect(chain.offered).toHaveLength(1);
    expect((await submitReview(next, {confirm: yes, accepted: ['maybe-sent']})).status).toBe('sent');
  });

  it('no connection at the tap: nothing is asked, nothing is sent, the review stays', async () => {
    const review = await prepare(sendForm({amount: '2.5'}));
    NetInfo.fetch.mockResolvedValue({isConnected: false});
    expect(await submitReview(review, {confirm: yes})).toMatchObject({status: 'refused', again: false, problem: {kind: 'offline'}});
    expect(yes).not.toHaveBeenCalled();
    NetInfo.fetch.mockResolvedValue({isConnected: true});
    expect((await submitReview(review, {confirm: yes})).status).toBe('sent');
  });
});

describe('Face ID or the password', () => {
  it.each([
    ['cancelled', {status: 'cancelled', reason: null}, {status: 'cancelled'}],
    ['failed', {status: 'failed', reason: 'lockout'}, {status: 'not-confirmed', reason: 'lockout'}],
    ['no answer', undefined, {status: 'not-confirmed', reason: 'error'}],
  ])('%s signs nothing and keeps the review', async (_, answer, expected) => {
    const review = await prepare(sendForm({amount: '2.6'}));
    expect(await submitReview(review, {confirm: async () => answer})).toEqual(expected);
    expect(keys.read).toBe(0);
    expect(chain.offered).toHaveLength(0);
    chain.onSend = () => ({result: null, error: {code: -26, message: 'dust'}});
    expect((await submitReview(review, {confirm: yes})).status).toBe('refused');
    expect(keys.read).toBe(1);
  });

  it.each([
    ['locked', {signedIn: false, activeAccount: null, sessionEpoch: 2}],
    ['switched', {sessionEpoch: 2}],
  ])('the wallet was %s during the prompt: nothing is signed', async (_, change) => {
    const review = await prepare(sendForm());
    const confirm = async () => {
      patchAuth(change);
      return {status: 'confirmed', reason: null};
    };
    expect(await submitReview(review, {confirm})).toMatchObject({status: 'refused', problem: {kind: 'session'}});
    expect(keys.read).toBe(0);
  });

  it('the wallet was locked while the key was read: the signed transaction does not go out', async () => {
    const review = await prepare(sendForm());
    const read = require('../testKit').mockAuthBox;
    const real = read.requestPrivKey;
    read.requestPrivKey = async (...a) => {
      patchAuth({sessionEpoch: 2});
      return real(...a);
    };
    const result = await submitReview(review, {confirm: yes});
    read.requestPrivKey = real;
    expect(result).toMatchObject({status: 'refused', problem: {kind: 'session'}});
    expect(chain.offered).toHaveLength(0);
  });

  it('the signing code gets the session of the review', async () => {
    await submitReview(await prepare(sendForm({amount: '2.7'})), {confirm: yes});
    expect(keys.context).toEqual({sessionScope: {sessionScoped: true, accountHash: 'A', sessionEpoch: 1}});
  });
});

describe('a stale review', () => {
  const lower = () => (chain.price[`${SYSTEM}>${TOKEN}>${BASKET}`] = 1.9);

  it('an old review is prepared again; the same facts are sent as they were shown', async () => {
    const review = await prepare(sendForm({amount: '3.1'}));
    later(60000);
    expect((await submitReview(review, {confirm: yes})).status).toBe('sent');
    expect(chain.funded).toBe(2);
  });

  it('a lower estimate shows the new review and asks nothing', async () => {
    const review = await prepare(convertForm({amount: '3.2'}));
    later(60000);
    lower();
    const result = await submitReview(review, {confirm: yes});
    expect(result).toMatchObject({status: 'changed', changes: ['receive'], review: {receive: {amount: '6.08'}}});
    expect(yes).not.toHaveBeenCalled();
    expect(chain.offered).toHaveLength(0);
    // The new one can be confirmed.
    expect((await submitReview(result.review, {confirm: yes})).status).toBe('sent');
  });

  it.each([
    ['0.4% lower goes on', 0.996, 'sent'],
    ['0.6% lower asks again', 0.994, 'changed'],
  ])('an estimate that moves with the blocks: %s', async (_, part, status) => {
    const review = await prepare(convertForm({amount: '3.5'}));
    later(60000);
    chain.price[`${SYSTEM}>${TOKEN}>${BASKET}`] = 2 * part;
    expect((await submitReview(review, {confirm: yes})).status).toBe(status);
  });

  it('small steps count from the amount that Review showed, and a missing estimate asks', async () => {
    const review = await prepare(convertForm({amount: '3.6'}));
    later(60000);
    chain.price[`${SYSTEM}>${TOKEN}>${BASKET}`] = 1.992;
    // The first step goes on to the prompt; the second one, while it is open, is 0.8% under the shown amount.
    const confirm = jest.fn(async () => {
      later(60000);
      chain.price[`${SYSTEM}>${TOKEN}>${BASKET}`] = 1.984;
      return {status: 'confirmed', reason: null};
    });
    expect(await submitReview(review, {confirm})).toMatchObject({status: 'changed', changes: ['receive']});
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(chain.offered).toHaveLength(0);
    expect(changesBetween(review, {...review, receive: {...review.receive, amount: null, amountText: null}})).toEqual(['receive']);
    // Review shows 1.0000 for 1.00009: 0.99505 is less than 0.5% under what the user saw.
    const at = amount => ({...review, receive: {...review.receive, amount}});
    expect(changesBetween(at('1.00009'), at('0.99505'))).toEqual([]);
    expect(changesBetween(at('1.00009'), at('0.99499'))).toEqual(['receive']);
  });

  it('a clock that was set back does not make an old review fresh', async () => {
    const review = await prepare(convertForm({amount: '3.4'}));
    later(-3600000);
    lower();
    expect((await submitReview(review, {confirm: yes})).status).toBe('changed');
  });

  it('a change while the prompt was open is not signed', async () => {
    const review = await prepare(convertForm({amount: '3.3'}));
    const confirm = jest.fn(async () => {
      later(60000);
      lower();
      return {status: 'confirmed', reason: null};
    });
    expect((await submitReview(review, {confirm})).status).toBe('changed');
    expect(keys.read).toBe(0);
  });

  it('an amount that must become smaller is shown again', async () => {
    const review = await prepare(sendForm({amount: '9.5'}));
    later(60000);
    chain.utxos[0].satoshis = 9.50005e8;
    expect(await submitReview(review, {confirm: yes})).toMatchObject({status: 'changed', changes: ['amount'], review: {pay: {amount: '9.4999', enteredText: '9.5'}}});
  });
});
