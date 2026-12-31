// The Ethereum and private sends read a key at the send. It must be the key of the wallet that the
// review was for, and the amount must be the amount of the review.
import {ethers} from 'ethers';
import BigNumber from 'bignumber.js';
import {requestPrivKey} from '../../auth/authBox';
import {send as sendEth} from '../../api/channels/eth/requests/send';
import {send as sendToken, sendBridgeTransfer} from '../../api/channels/erc20/requests/send';
import {sendWithBalanceCheck} from '../../web3/sendWithBalanceCheck';
import {sendPrivateTransaction} from '../../api/channels/dlight/requests/sendPrivateTransaction';
import {preflightPrivateTransaction} from '../../api/channels/dlight/requests/preflightPrivateTransaction';

const mockSendTransaction = jest.fn();
const mockSendPrivate = jest.fn();
const mockContract = {connect: jest.fn(() => mockContract), getAddress: async () => '0xbridge', approve: jest.fn(), sendTransfer: jest.fn()};
jest.mock('../../auth/authBox', () => ({requestPrivKey: jest.fn(), requestSeeds: async () => ({dlight_private: 'seed'})}));
jest.mock('../../keys', () => ({isDlightSpendingKey: () => false}));
jest.mock('../../web3/provider', () => ({
  getWeb3ProviderForNetwork: () => ({
    InfuraProvider: {getFeeData: async () => ({maxFeePerGas: BigInt(1)}), send: async () => '0x1', sendTransaction: mockSendTransaction},
    getContract: () => mockContract,
    getVerusBridgeDelegatorContract: () => mockContract,
  }),
}));
jest.mock('react-native-verus', () => ({getSynchronizerInstance: async () => ({sendToAddress: mockSendPrivate}), Tools: {}}));
jest.mock('../../api/channels/dlight/requests/preflightPrivateTransaction', () => ({preflightPrivateTransaction: jest.fn()}));

const REVIEWED = new ethers.Wallet(`0x${'11'.repeat(32)}`);
const OTHER = new ethers.Wallet(`0x${'22'.repeat(32)}`);
const user = {accountHash: 'a', keys: {ETH: {eth: {addresses: [REVIEWED.address]}}, TOKEN: {erc20: {addresses: [REVIEWED.address]}}, VRSC: {dlight_private: {addresses: ['zs']}}}};
const passthrough = {params: {maxFeePerGas: BigInt(1), gasLimit: BigInt(21000)}};

beforeEach(() => {
  jest.clearAllMocks();
  requestPrivKey.mockResolvedValue(OTHER.privateKey);
});

it('the key of another wallet never pays: ETH, a token, and the bridge', async () => {
  const changed = {code: 'SESSION_CHANGED'};
  await expect(sendEth({id: 'ETH'}, user, OTHER.address, '1', passthrough)).rejects.toMatchObject(changed);
  await expect(sendToken({id: 'TOKEN', currency_id: '0x1', decimals: 18}, user, OTHER.address, '1', passthrough)).rejects.toMatchObject(changed);
  await expect(sendBridgeTransfer({id: 'ETH', proto: 'eth', currency_id: ethers.ZeroAddress}, [{}, {}], null, '10', {fromAddress: REVIEWED.address})).rejects.toMatchObject(changed);
  expect(mockSendTransaction).not.toHaveBeenCalled();
  expect(mockContract.approve).not.toHaveBeenCalled();
  expect(mockContract.sendTransfer).not.toHaveBeenCalled();
});

it('a last check that fails is a send that did not happen, never an unclear one', async () => {
  const stop = new Error('locked');
  const provider = {broadcastTransaction: jest.fn()};
  const signer = {
    provider,
    populateTransaction: async tx => ({...tx, from: REVIEWED.address}),
    signTransaction: jest.fn(tx => REVIEWED.signTransaction(tx)),
  };
  const request = {to: OTHER.address, value: 1, nonce: 7, chainId: 1, gasLimit: 21000, type: 2, maxFeePerGas: 2, maxPriorityFeePerGas: 1};
  const sendUntil = stage => sendWithBalanceCheck(signer, request, async () => 1, async now => {
    if (now.stage === stage) throw stop;
  });
  await expect(sendUntil('sign')).rejects.toBe(stop);
  expect(signer.signTransaction).not.toHaveBeenCalled();
  await expect(sendUntil(undefined)).rejects.toBe(stop);
  expect(signer.signTransaction).toHaveBeenCalledTimes(1);
  expect(provider.broadcastTransaction).not.toHaveBeenCalled();
});

it('a private send keeps the reviewed amount', async () => {
  preflightPrivateTransaction.mockResolvedValue({err: false, result: {value: '0.9998', toAddress: 'zs', memo: ''}});
  const result = await sendPrivateTransaction({id: 'VRSC'}, user, 'zs', BigNumber('0.9999'), {value: '0.9999'});
  expect(result.err).toBe(true);
  expect(mockSendPrivate).not.toHaveBeenCalled();
});
