/* eslint-env jest */
// For tests only: a small chain behind the fake RPC of testKit.js (world.node), for types that send a
// transaction. It holds outputs, funds an unfunded transaction with them, takes a signed one, and knows
// it afterwards. The building, checking and signing in the app are real.
import BigNumber from 'bignumber.js';
import {address as addresses, networks, smarttxs, Transaction} from '@bitgo/utxo-lib';
import {DEST_ID, DEST_PKH, fromBase58Check, Identity, IdentityScript, toIAddress, TransferDestination} from 'verus-typescript-primitives';
import {coinsList} from '../../utils/CoinData/CoinsList';
import VrpcProvider from '../../utils/vrpc/vrpcInterface';
import {API_SEND, IS_PBAAS} from '../../utils/constants/intervalConstants';
import {accountOf, patchAuth, patchState, TESTNET, USER_ADDRESS, world} from './testKit';

export const HEIGHT = 5000;
export const SHOP = addresses.fromOutputScript(addresses.toOutputScript('R9J8E2no2HVjQmzX6Ntes2ShSGcn7WiRcx', networks.verus), networks.verus);
export const TOKEN = toIAddress('gold.VRSCTEST', 'VRSCTEST');
export const BASKET = toIAddress('basket.VRSCTEST', 'VRSCTEST');
export const CHAIN = toIAddress('sidechain.VRSCTEST', 'VRSCTEST');
export const CHANNEL = `vrpc.${USER_ADDRESS}.${TESTNET}`;

const definitions = {
  [TESTNET]: {currencyid: TESTNET, fullyqualifiedname: 'VRSCTEST', name: 'VRSCTEST', parent: null, options: 264, systemid: TESTNET, launchsystemid: TESTNET, startblock: 1, proofprotocol: 1},
  [TOKEN]: {currencyid: TOKEN, fullyqualifiedname: 'gold', name: 'gold', parent: TESTNET, options: 32, systemid: TESTNET, launchsystemid: TESTNET, startblock: 1, proofprotocol: 1},
  [BASKET]: {currencyid: BASKET, fullyqualifiedname: 'basket', name: 'basket', parent: TESTNET, options: 33, systemid: TESTNET, launchsystemid: TESTNET, startblock: 1, proofprotocol: 1, currencies: [TESTNET, TOKEN]},
  [CHAIN]: {currencyid: CHAIN, fullyqualifiedname: 'sidechain', name: 'sidechain', parent: TESTNET, options: 264, systemid: CHAIN, launchsystemid: TESTNET, startblock: 1, proofprotocol: 1},
};
const pkh = a => new TransferDestination({type: DEST_PKH, destinationBytes: fromBase58Check(a).hash});
const destinationOf = a => new TransferDestination({type: a.startsWith('i') ? DEST_ID : DEST_PKH, destinationBytes: fromBase58Check(a).hash});
const scriptOf = a =>
  a.startsWith('i')
    ? Transaction.fromHex(smarttxs.createUnfundedCurrencyTransfer(TESTNET, [{currency: TESTNET, satoshis: '1', address: destinationOf(a)}], networks.verus, HEIGHT + 100), networks.verus).outs[0].script
    : addresses.toOutputScript(a, networks.verus);
const tokenOut = (currency, sats, to) =>
  Transaction.fromHex(smarttxs.createUnfundedCurrencyTransfer(TESTNET, [{currency, satoshis: String(sats), address: pkh(to)}], networks.verus, HEIGHT + 100), networks.verus).outs[0];

export const chain = {};
// The phone's biometry, for confirmUser.js. prompt: the system prompt; it gives the stored password, or throws. In a test file:
//   jest.mock('../../../utils/keychain/keychain', () => ({getSupportedBiometryType: async () => ({biometry: true})}));
//   jest.mock('../../../utils/keychain/biometrics', () => require('../payKit').mockBiometrics);
export const phone = {prompt: jest.fn()};
export const mockBiometrics = {getUnlockBiometricPassword: (...a) => phone.prompt(...a), isBiometricPasswordUnavailableError: () => false};
const rpcError = (code, message) => Object.assign(new Error(message), {code});
export const lostReply = () => Object.assign(new Error('timeout of 30000ms exceeded'), {isAxiosError: true, code: 'ECONNABORTED'});

let next = 1;
// A confirmed transaction with one output, so that the app can check where an output comes from.
function parentOf(script, value) {
  const tx = Transaction.fromHex(smarttxs.createUnfundedCurrencyTransfer(TESTNET, [{currency: TESTNET, satoshis: '1', address: pkh(SHOP)}], networks.verus, 0), networks.verus);
  tx.addInput(Buffer.from((next++).toString(16).padStart(64, '0'), 'hex'), 0);
  tx.outs = [{script, value}];
  chain.parents[tx.getId()] = tx.toHex();
  return tx.getId();
}
// An output of `address`: sats of the chain's own currency, and of one other currency.
export function give(to, {sats = 0, currency = null, amount = 0} = {}) {
  const out = currency ? tokenOut(currency, amount, to) : {script: scriptOf(to), value: sats};
  const utxo = {
    address: to,
    txid: parentOf(out.script, out.value),
    outputIndex: 0,
    script: out.script.toString('hex'),
    satoshis: out.value,
    ...(currency ? {currencyvalues: {[currency]: new BigNumber(amount).dividedBy(1e8).toNumber()}} : null),
    height: 100,
    isspendable: 1,
  };
  chain.utxos.push(utxo);
  return utxo;
}
// A VerusID that `address` controls. recovery: another ID that can take it back.
export function giveIdentity(to, {name = 'gift', recovery = null, minimum = 1, flags = 0, z = null} = {}) {
  const id = toIAddress(`${name}.VRSCTEST`, 'VRSCTEST');
  const json = {version: 3, flags, primaryaddresses: [to], minimumsignatures: minimum, name, identityaddress: id, parent: TESTNET, systemid: TESTNET, contentmap: {}, contentmultimap: {}, revocationauthority: id, recoveryauthority: recovery ?? id, timelock: 0, ...(z ? {privateaddress: z} : null)};
  const script = IdentityScript.fromIdentity(Identity.fromJson(json)).toBuffer();
  const txid = parentOf(script, 0);
  const result = {fullyqualifiedname: `${name}.VRSCTEST@`, friendlyname: `${name}.VRSCTEST@`, status: 'active', blockheight: 100, txid, vout: 0, identity: json};
  chain.identities.push(result);
  chain.definitions.push({txid, outputIndex: 0});
  return result;
}

const balanceOf = list => {
  const sums = {};
  for (const u of list) {
    sums[TESTNET] = (sums[TESTNET] ?? 0) + u.satoshis;
    for (const [id, coins] of Object.entries(u.currencyvalues ?? {})) sums[id] = (sums[id] ?? 0) + coins * 1e8;
  }
  return Object.fromEntries(Object.entries(sums).map(([id, sats]) => [id, new BigNumber(sats).dividedBy(1e8).toNumber()]));
};

// What a real node does: takes outputs until the transaction and the fee are paid, and gives change.
function fund([hex, allowed, change, feeCoins = 0.0001]) {
  const tx = Transaction.fromHex(hex, networks.verus);
  const need = {[TESTNET]: new BigNumber(feeCoins).multipliedBy(1e8).toNumber()};
  const add = (map, sign = 1) => Object.entries(map).forEach(([id, v]) => { need[id] = (need[id] ?? 0) + sign * Number(v); });
  for (const out of tx.outs) {
    // The output's own value has the transfer fee in it.
    const info = smarttxs.unpackOutput(out, TESTNET, false, true);
    add({...info.values, [TESTNET]: out.value});
    add({...info.fees, [TESTNET]: 0});
  }
  const free = chain.utxos.filter(u => allowed.some(a => a.txid === u.txid && a.voutnum === u.outputIndex));
  for (const u of free) {
    const gives = {[TESTNET]: u.satoshis, ...Object.fromEntries(Object.entries(u.currencyvalues ?? {}).map(([id, c]) => [id, Math.round(c * 1e8)]))};
    if (!Object.entries(gives).some(([id, v]) => v > 0 && (need[id] ?? 0) > 0)) continue;
    tx.addInput(Buffer.from(u.txid, 'hex').reverse(), u.outputIndex);
    add(gives, -1);
  }
  // A node that takes more fee than asked.
  need[TESTNET] += chain.overpay;
  if (Object.values(need).some(v => v > 0)) throw rpcError(-4, 'Insufficient funds');
  for (const [id, v] of Object.entries(need)) {
    if (v === 0) continue;
    if (id === TESTNET) tx.addOutput(scriptOf(change), -v);
    else {
      const out = tokenOut(id, -v, change);
      tx.addOutput(out.script, out.value);
    }
  }
  chain.funded += 1;
  return {hex: tx.toHex(), fee: feeCoins, changepos: 1};
}

function take([hex]) {
  const tx = Transaction.fromHex(hex, networks.verus);
  const txid = tx.getId();
  chain.offered.push(txid);
  if (chain.txs[txid]) return txid;
  if (chain.height > tx.expiryHeight) throw rpcError(-26, 'tx-expired');
  const spends = tx.ins.map(i => `${Buffer.from(i.hash).reverse().toString('hex')}:${i.index}`);
  const exists = s => [...chain.utxos, ...chain.definitions].some(u => `${u.txid}:${u.outputIndex}` === s);
  if (!spends.every(s => exists(s) && !chain.spent.has(s))) throw rpcError(-26, 'txn-mempool-conflict');
  chain.txs[txid] = hex;
  spends.forEach(s => {
    chain.spent.add(s);
    chain.spentBy[s] = txid;
  });
  return txid;
}

const answers = {
  getcurrency: ([id]) => {
    const found = definitions[id] ?? Object.values(definitions).find(d => d.fullyqualifiedname === id);
    if (!found) throw rpcError(-5, 'Currency not found');
    return found;
  },
  getinfo: () => ({chainid: TESTNET, longestchain: chain.height, blocks: chain.blocks ?? chain.height, name: 'VRSCTEST'}),
  getaddressbalance: ([{addresses: list}]) => ({currencybalance: balanceOf(chain.utxos.filter(u => list.includes(u.address)))}),
  // Confirmed outputs only: one that a waiting transaction spends is still in the list, as on a real node.
  getaddressutxos: ([{addresses: list}]) => chain.utxos.filter(u => list.includes(u.address)),
  getaddressmempool: ([{addresses: list}]) => chain.utxos.filter(u => list.includes(u.address) && chain.spent.has(`${u.txid}:${u.outputIndex}`)).map(u => ({address: u.address, txid: chain.spentBy[`${u.txid}:${u.outputIndex}`] ?? 'ee'.repeat(32), spending: true, satoshis: -u.satoshis})),
  getaddressdeltas: () => chain.deltas,
  fundrawtransaction: fund,
  sendrawtransaction: params => {
    const lost = chain.onSend?.(chain.offered.length + 1);
    if (lost === 'before') { chain.offered.push('lost'); throw lostReply(); }
    const txid = take(params);
    if (lost === 'after') throw lostReply();
    return txid;
  },
  getidentity: params => chain.identities.find(i => i.identity.identityaddress === params[0] || i.fullyqualifiedname === params[0]) ?? world.identity(params),
  gettxout: ([txid]) => (chain.parents[txid] ? {confirmations: HEIGHT - 100, value: 0, coinbase: false} : null),
  getrawtransaction: ([txid]) => {
    if (chain.parents[txid]) return chain.parents[txid];
    if (chain.lookupFails) throw lostReply();
    if (!chain.txs[txid]) throw rpcError(-5, 'No such mempool or blockchain transaction. Use gettransaction for wallet transactions.');
    return chain.txs[txid];
  },
  getcurrencyconverters: ([text]) => {
    chain.asked = JSON.parse(text);
    if (chain.convertersFail) throw lostReply();
    return chain.converters;
  },
  estimateconversion: ([{currency, convertto, amount}]) => ({inputcurrencyid: currency, outputcurrencyid: convertto, netinputamount: amount, estimatedcurrencyout: new BigNumber(amount).multipliedBy(chain.price).decimalPlaces(8, BigNumber.ROUND_DOWN).toNumber()}),
  getidentitieswithaddress: ([{address}]) => chain.identities.filter(i => i.identity.primaryaddresses.includes(address)),
};

const wallet = (coinId, name = 'Main', address = USER_ADDRESS, network = TESTNET) => {
  const id = `vrpc.${address}.${network}`;
  return {id: `SUBWALLET_${id}`, name, network, channel: id, api_channels: {[API_SEND]: id}};
};
export const TOKEN_COIN = {id: TOKEN, currency_id: TOKEN, system_id: TESTNET, display_ticker: 'gold', display_name: 'gold', proto: 'vrsc', testnet: true, tags: [IS_PBAAS], compatible_channels: ['vrpc'], users: ['A'], vrpc_endpoints: ['https://api.verustest.net']};

// How many transactions the network has.
export const sentCount = () => Object.keys(chain.txs).length;
export const sentTx = () => Transaction.fromHex(Object.values(chain.txs).at(-1), networks.verus);
// Every reading of the outputs of a sent transaction: {address: {currency: sats}}.
export function paidIn(tx) {
  const paid = {};
  for (const out of tx.outs) {
    const info = smarttxs.unpackOutput(out, TESTNET, false, true);
    const to = info.destinations?.[0] ? addressOf(info.destinations[0]) : 'other';
    paid[to] = paid[to] ?? {};
    for (const [id, v] of Object.entries(info.values)) if (Number(v)) paid[to][id] = (paid[to][id] ?? 0) + Number(v);
  }
  return paid;
}
const addressOf = d => (typeof d === 'string' ? d : d.getAddressString?.() ?? 'other');

// After resetWorld(): a chain at HEIGHT, and a profile with the coins VRSCTEST and gold on one address.
export function resetChain({coins = [coinsList.VRSCTEST, TOKEN_COIN], extraWallets = {}} = {}) {
  Object.assign(chain, {parents: {}, definitions: [], utxos: [], spent: new Set(), spentBy: {}, txs: {}, offered: [], funded: 0, height: HEIGHT, blocks: null, overpay: 0, deltas: [], converters: [], convertersFail: false, price: 2, identities: [], onSend: null, lookupFails: false, asked: null});
  phone.prompt.mockReset().mockResolvedValue({password: 'pw'});
  world.node = answers;
  // No answer from the cache of the app (balances: 5 seconds): the chain changes under the test.
  VrpcProvider.getLastNetworkResponseTime = () => 0;
  const account = accountOf('A');
  const keys = {addresses: [USER_ADDRESS], pubKey: '', encryptedPrivKey: 'x'};
  patchAuth({activeAccount: {...account, biometry: true, keyDerivationVersion: 1, keys: Object.fromEntries(coins.map(c => [c.id, {vrpc: keys, [CHANNEL]: keys, ...extraWallets[c.id]?.keys}]))}});
  patchState({
    coins: {activeCoinsForUser: coins, activeCoinList: coins},
    coinMenus: {allSubWallets: Object.fromEntries(coins.map(c => [c.id, [wallet(c.id), ...(extraWallets[c.id]?.wallets ?? [])]]))},
    ledger: {rates: {}, balances: {}},
  });
}
