// The history of a Bitcoin address after a send: the parents of its transactions are read once.
import {address, ECPair, networks, Transaction} from 'bitgo-utxo-lib';
import {getParsedTransactionId} from '../../api/channels/electrum/transactionId';
import {clearParents, getParsedTransactionList} from '../../api/channels/electrum/requests/getTransactions';
import {electrumRequest, getOneTransaction} from '../../api/channels/electrum/callCreators';
import {coinTransactions} from '../../../redesign/money/moneyLogic';

jest.mock('../../api/channels/electrum/callCreators', () => ({
  electrumRequest: jest.fn(),
  getOneTransaction: jest.fn(),
  // A server has no block below 0, and says so with an error.
  getBlockInfo: async (_, height) => {
    if (height < 0) throw new Error('height should be a non-negative integer');
    return {result: {timestamp: 1700000000}};
  },
}));

const coin = {id: 'BTC', display_ticker: 'BTC'};
const key = ECPair.makeRandom({network: networks.btc, rng: size => Buffer.alloc(size, 1)});
const mine = key.getAddress();
const user = {id: 'Main', keys: {BTC: {electrum: {addresses: [mine]}}}};

const transaction = (inputs, value) => {
  const tx = new Transaction(networks.btc);
  inputs.forEach(([parent, index]) => tx.addInput(Buffer.from(parent, 'hex').reverse(), index));
  tx.addOutput(address.toOutputScript(mine, networks.btc), value);
  return {id: getParsedTransactionId(tx), raw: tx.toHex(), value};
};
const parents = [1, 2, 3].map(n => transaction([['ab'.repeat(32), n]], n * 1000));
const [first, second, third] = parents;
const inBlock = {height: 5, raw: transaction([[first.id, 0], [second.id, 0]], 2500).raw};
const waiting = {height: 0, raw: transaction([[second.id, 0], [third.id, 0]], 4500).raw};
const asked = () => getOneTransaction.mock.calls.map(([, txid]) => txid);
let history;
const read = () => getParsedTransactionList(coin, user, 10);

beforeEach(() => {
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  clearParents();
  history = [inBlock];
  electrumRequest.mockImplementation(async () => ({result: history, blockHeight: 9}));
  getOneTransaction.mockReset().mockImplementation(async (_, txid) => ({result: parents.find(p => p.id === txid).raw}));
});
afterEach(() => jest.restoreAllMocks());

it('eleven refreshes read each parent once, and a new transaction only its new parent', async () => {
  const {result} = await read();
  expect(result).toHaveLength(1);
  expect(asked()).toEqual([first.id, second.id]);
  history = [waiting, inBlock];
  for (let i = 0; i < 10; i += 1) await read();
  expect(asked()).toEqual([first.id, second.id, third.id]);
  history = [inBlock];
  expect((await read()).result).toEqual(result);
});

it('no answer, and the bytes of another transaction, are asked again', async () => {
  getOneTransaction.mockRejectedValueOnce(new Error('timeout'));
  await expect(read()).rejects.toThrow('timeout');
  getOneTransaction.mockResolvedValueOnce({result: third.raw});
  await read();
  getOneTransaction.mockClear();
  await read();
  expect(asked()).toEqual([first.id]);
});

it('only a transaction in a block is confirmed: height 0 waits, and so does -1, whose parent waits too', async () => {
  history = [{...waiting, height: -1}, waiting, inBlock];
  const {result} = await read();
  expect(result.map(tx => tx.confirmed)).toEqual([false, false, true]);
  const rows = coinTransactions([result]);
  expect(rows.map(row => row.status)).toEqual(['pending', 'pending', 'confirmed']);
  expect(rows[0].timestamp).toBeGreaterThan(1700000000);
  expect(rows[1].timestamp).toBeGreaterThan(1700000000);
});
