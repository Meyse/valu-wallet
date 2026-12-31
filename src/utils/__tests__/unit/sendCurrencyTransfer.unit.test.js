// One broadcast and its three answers: sent, refused (nothing was sent), or not known. Real keys and a
// real transaction; only the node and the key store are replaced.
import {address, ECPair, networks, Transaction} from '@bitgo/utxo-lib';
import {requestPrivKey} from '../../auth/authBox';
import {sendRawTransaction} from '../../api/channels/vrpc/requests/sendRawTransaction';
import {sendCurrencyTransfer} from '../../api/channels/vrpc/requests/send';
import VrpcProvider from '../../vrpc/vrpcInterface';

jest.mock('../../auth/authBox', () => ({requestPrivKey: jest.fn()}));
jest.mock('../../api/channels/vrpc/requests/sendRawTransaction', () => ({sendRawTransaction: jest.fn()}));
jest.mock('../../vrpc/vrpcInterface', () => ({__esModule: true, default: {getEndpoint: jest.fn()}}));

const SYSTEM = 'iJhCezBExJHvtyH3fGhNnt2NhU4Ztkf2yq';
const KEY = ECPair.fromPrivateKeyBuffer(Buffer.alloc(32, 7), networks.verus);
const SOURCE = KEY.getAddress();
const CHANNEL = `vrpc.${SOURCE}.${SYSTEM}`;
const COIN = {id: 'VRSCTEST'};
const SCRIPT = address.toOutputScript(SOURCE, networks.verus);
const INPUTS = [{txid: 'ab'.repeat(32), outputIndex: 0, script: SCRIPT.toString('hex'), satoshis: 200000}];
const unsigned = () => {
  const tx = new Transaction(networks.verus);
  tx.version = 4;
  tx.overwintered = 1;
  tx.versionGroupId = 0x892f2085;
  tx.addInput(Buffer.alloc(32, 0xab), 0);
  tx.addOutput(SCRIPT, 190000);
  return tx.toHex();
};
const idOf = hex => Transaction.fromHex(hex, networks.verus).getId();

let getRawTransaction;
const run = options => sendCurrencyTransfer(COIN, CHANNEL, unsigned(), INPUTS, {lookupDelayMs: 0, ...options});
const signedHex = () => sendRawTransaction.mock.calls[0][1];

beforeEach(() => {
  jest.clearAllMocks();
  requestPrivKey.mockResolvedValue(KEY.toWIF());
  getRawTransaction = jest.fn(async () => ({error: {code: -5, message: 'No information'}}));
  VrpcProvider.getEndpoint.mockReturnValue({getRawTransaction});
  sendRawTransaction.mockImplementation(async (_, hex) => ({result: idOf(hex)}));
});

it('sends once and gives the id of the signed bytes', async () => {
  const result = await run();
  expect(result).toEqual({err: false, result: {txid: idOf(signedHex())}});
  expect(sendRawTransaction).toHaveBeenCalledTimes(1);
  expect(getRawTransaction).not.toHaveBeenCalled();
});

it.each([[-26, '16: bad-txns-failed-precheck'], [-25, 'Missing inputs']])('a refusal by the node (%s) sent nothing', async (code, message) => {
  sendRawTransaction.mockResolvedValue({error: {code, message}});
  expect(await run()).toEqual({err: true, result: message});
  expect(getRawTransaction).not.toHaveBeenCalled();
});

it.each([
  ['a lost answer', async () => ({error: {code: -32603, message: 'timeout of 30000ms exceeded'}})],
  ['a thrown error', async () => { throw new Error('Network Error'); }],
  ['another id', async () => ({result: 'cd'.repeat(32)})],
  ['no id', async () => ({result: null})],
])('%s is not known, and is never sent again', async (_, answer) => {
  sendRawTransaction.mockImplementation(answer);
  await expect(run()).rejects.toMatchObject({ambiguousBroadcast: true, txid: expect.stringMatching(/^[0-9a-f]{64}$/)});
  expect(sendRawTransaction).toHaveBeenCalledTimes(1);
  expect(getRawTransaction).toHaveBeenCalledTimes(1);
});

it('a lost answer for a transaction that the network has is a success', async () => {
  sendRawTransaction.mockRejectedValue(new Error('Network Error'));
  getRawTransaction.mockImplementation(async () => ({result: signedHex()}));
  expect(await run()).toMatchObject({err: false, result: {txid: idOf(signedHex())}});
});

it('a profile that was locked or switched signs or sends nothing', async () => {
  const changed = Object.assign(new Error('Account changed'), {code: 'SESSION_CHANGED'});
  requestPrivKey.mockRejectedValueOnce(changed);
  const scope = {sessionScoped: true, accountHash: 'a', sessionEpoch: 1};
  await expect(run({requestContext: scope})).rejects.toBe(changed);
  expect(requestPrivKey).toHaveBeenCalledWith('VRSCTEST', 'vrpc', scope);
  await expect(run({beforeSend: async () => { throw changed; }})).rejects.toBe(changed);
  expect(sendRawTransaction).not.toHaveBeenCalled();
});
