// A payment with an unknown result outlives the app: each start() is a new run of the app (every module is loaded
// again), and only what is on the phone stays.
const mockDisk = new Map();
jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {
    getItem: async key => mockDisk.get(key) ?? null,
    setItem: async (key, value) => void mockDisk.set(key, value),
    removeItem: async key => void mockDisk.delete(key),
    multiGet: async all => all.map(key => [key, mockDisk.get(key) ?? null]),
  },
}));
jest.mock('../../../../utils/vrpc/vrpcInterface', () => require('../testKit').mockVrpc);
jest.mock('../../../../store', () => require('../testKit').mockStoreModule);
jest.mock('../../../../utils/auth/authBox', () => require('../testKit').mockAuthBox);
jest.mock('@react-native-community/netinfo', () => ({__esModule: true, default: {fetch: async () => ({isConnected: true}), addEventListener: () => () => {}}}));
jest.mock('../convertedCoin', () => ({addConvertedCoin: jest.fn(), completeConvertedCoins: jest.fn()}));

const yes = async () => ({status: 'confirmed', reason: null});
const NO_ANSWER = {result: null, error: {code: -32603, message: 'timeout of 30000ms exceeded'}};
let app;
const start = (accountHash = 'A') => {
  app?.stopFollowing();
  jest.resetModules();
  app = {...require('../testKit'), ...require('../assets'), ...require('../routes'), ...require('../review'), ...require('../submit'), ...require('../balances')};
  app.resetChain();
  app.patchAuth({activeAccount: {...app.getState().authentication.activeAccount, accountHash}});
};
const review = async (amount = '2') => {
  const [source] = app.transferAssets(app.getState()).assets.find(a => a.id === 'VRSCTEST').ready;
  const made = await app.prepareReview({source, ...app.ownNetworkSend(source), amount, recipient: app.SHOP});
  if (made.problem) throw new Error(made.problem.message);
  return made.review;
};
const warns = async () => (await review()).notices.some(n => n.kind === 'maybe-sent' && n.ask);
// The 3 seconds before the one lookup of a transaction pass at once.
const send = async made => {
  jest.useFakeTimers({doNotFake: ['Date', 'setImmediate', 'nextTick']});
  let result;
  app.submitReview(made, {confirm: yes}).then(r => (result = r));
  for (let i = 0; i < 60 && !result; i += 1) {
    await new Promise(setImmediate);
    jest.advanceTimersByTime(1000);
  }
  jest.useRealTimers();
  return result;
};
const unclear = async () => {
  app.chain.onSend = () => NO_ANSWER;
  const result = await send(await review());
  expect(result.status).toBe('unclear');
  return result.txid;
};
// A row of the history, as the Verus channel gives it (standardizeVrpcTxObj).
const history = (txid, confirmed = true) =>
  app.patchState({ledger: {...app.getState().ledger, transactions: {[app.CHANNEL]: {VRSCTEST: [{type: 'sent', amount: '2', confirmed, txid}]}}}});

beforeEach(() => {
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  mockDisk.clear();
  start();
});
afterEach(() => {
  app.stopFollowing();
  jest.useRealTimers();
  jest.restoreAllMocks();
});

it('the same payment asks first after a restart, and only for the profile that made it', async () => {
  await unclear();
  start('B');
  expect(await warns()).toBe(false);
  start('A');
  const next = await review();
  expect(next.notices[0]).toMatchObject({kind: 'maybe-sent', ask: true});
  expect(await app.submitReview(next, {confirm: yes})).toMatchObject({status: 'needs-answer'});
  expect((await app.submitReview(next, {confirm: yes, accepted: ['maybe-sent']})).status).toBe('sent');
});

it('the app ends while the network gets the payment: it is on the phone before that, without the transaction', async () => {
  let atBroadcast;
  app.chain.onSend = hex => {
    atBroadcast = {hex, disk: [...mockDisk.values()].join()};
    return new Promise(() => {});
  };
  await send(await review());
  expect(atBroadcast.disk).toContain(app.SHOP.toLowerCase());
  expect(atBroadcast.disk).not.toContain(atBroadcast.hex.slice(0, 200));
  start();
  expect(await warns()).toBe(true);
});

it('a review from before the unclear result does not go out without the question', async () => {
  const early = await review('2.1');
  await unclear();
  expect(await app.submitReview(early, {confirm: yes})).toMatchObject({status: 'changed', changes: ['notice']});
  expect(app.chain.offered).toHaveLength(1);
});

it('a clear result leaves nothing', async () => {
  expect((await send(await review())).status).toBe('sent');
  expect(await warns()).toBe(false);
  app.chain.onSend = () => ({result: null, error: {code: -26, message: '16: bad-txns-failed-precheck'}});
  expect((await send(await review('2.1'))).status).toBe('refused');
  start();
  expect(await warns()).toBe(false);
});

it('the history ends the warning after a restart, when the payment is in a block', async () => {
  const txid = await unclear();
  start();
  history('ab'.repeat(32));
  expect(await warns()).toBe(true);
  history(txid, false);
  expect(await warns()).toBe(true);
  history(txid);
  expect(await warns()).toBe(false);
  start();
  expect(await warns()).toBe(false);
});

it('nothing is sent when the phone cannot keep it, and nothing is reviewed when it cannot be read', async () => {
  const {default: disk} = require('@react-native-async-storage/async-storage');
  const made = await review();
  const full = jest.spyOn(disk, 'setItem').mockRejectedValue(new Error('disk full'));
  expect(await send(made)).toMatchObject({status: 'refused', again: true});
  expect(app.chain.offered).toHaveLength(0);
  full.mockRestore();
  jest.spyOn(disk, 'getItem').mockRejectedValue(new Error('no disk'));
  await expect(review()).rejects.toThrow('could not prepare');
});

it('a removed profile leaves nothing for the next one with its name', async () => {
  await unclear();
  await require('../../../../utils/asyncStore/unclearPaymentsStorage').deleteUnclearPaymentsForUser('A');
  start();
  expect(await warns()).toBe(false);
});

describe('a conversion', () => {
  const convert = async ({to = app.TOKEN, amount = '2'} = {}) => {
    const [source] = app.transferAssets(app.getState()).assets.find(a => a.id === 'VRSCTEST').ready;
    const [target] = app.conversionTargets(source, app.PATHS).find(t => t.currencyId === to).networks;
    const made = await app.prepareReview({source, target, route: target.routes[0], amount, recipient: app.MINE, estimateSource: app.estimateSource(source)});
    if (made.problem) throw new Error(made.problem.message);
    return made.review;
  };
  const asks = made => made.notices.find(n => n.kind === 'maybe-sent')?.message ?? null;
  const STORE = 'unclearPayments';

  it('asks only for the same pair of coins, also with another amount, and speaks of a conversion', async () => {
    app.chain.onSend = () => NO_ANSWER;
    expect((await send(await convert())).status).toBe('unclear');
    start();
    expect(asks(await convert({to: app.BASKET}))).toBeNull();
    expect(asks(await convert({amount: '1.5'}))).toBe('A conversion of VRSCTEST may have been sent already. Check your transaction history before you convert again.');
    // A plain payment to the own address is another payment.
    const [source] = app.transferAssets(app.getState()).assets.find(a => a.id === 'VRSCTEST').ready;
    expect(asks((await app.prepareReview({source, ...app.ownNetworkSend(source), amount: '1', recipient: app.MINE})).review)).toBeNull();
  });

  it('an entry of an earlier version names no coin: every conversion from that coin still asks', async () => {
    const {changeUnclearPaymentsForUser} = require('../../../../utils/asyncStore/unclearPaymentsStorage');
    await changeUnclearPaymentsForUser('A', () => [{id: 'old', payment: [app.CHANNEL, app.SYSTEM, app.MINE.toLowerCase()].join('|'), txid: 'ab'.repeat(32)}]);
    expect([...mockDisk.keys()].join()).toContain(STORE);
    for (const to of [app.TOKEN, app.BASKET]) expect(asks(await convert({to}))).toMatch(/conversion/);
  });

  it('an entry of an earlier version is not answered by another conversion: it asks until its own transaction is in a block', async () => {
    const {changeUnclearPaymentsForUser} = require('../../../../utils/asyncStore/unclearPaymentsStorage');
    const txid = 'ab'.repeat(32);
    await changeUnclearPaymentsForUser('A', () => [{id: 'old', payment: [app.CHANNEL, app.SYSTEM, app.MINE.toLowerCase()].join('|'), txid}]);
    const made = await convert({to: app.BASKET});
    expect((await app.submitReview(made, {confirm: yes, accepted: ['maybe-sent']})).status).toBe('sent');
    expect(asks(await convert())).toMatch(/conversion/);
    history(txid);
    expect(asks(await convert())).toBeNull();
  });
});
