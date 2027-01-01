/* eslint-env jest */
// For tests only (no app file imports it): a small Verus chain. The preparing, checking and signing in the
// app are real; the node, the key store and the redux store are replaced. At the top of a test file:
//   jest.mock('../../../../utils/vrpc/vrpcInterface', () => require('../testKit').mockVrpc);
//   jest.mock('../../../../store', () => require('../testKit').mockStoreModule);
//   jest.mock('../../../../utils/auth/authBox', () => require('../testKit').mockAuthBox);
import BigNumber from 'bignumber.js';
import {address as addresses, ECPair, networks, smarttxs, Transaction} from '@bitgo/utxo-lib';
import {DEST_ID, DEST_PKH, fromBase58Check, toIAddress, TransferDestination} from 'verus-typescript-primitives';
import {toBech32} from 'verus-typescript-primitives/dist/utils/sapling';
import {coinsList} from '../../../utils/CoinData/CoinsList';
import {WALLET_APP_SEND} from '../../../utils/constants/apps';
import {API_GET_BALANCES, API_SEND, IS_PBAAS} from '../../../utils/constants/intervalConstants';

export const SYSTEM = coinsList.VRSCTEST.system_id;
const keyOf = n => ECPair.fromPrivateKeyBuffer(Buffer.alloc(32, n), networks.verus);
export const KEY = keyOf(2);
export const MINE = KEY.getAddress();
export const SHOP = keyOf(3).getAddress();
export const TOKEN = toIAddress('gold.VRSCTEST', 'VRSCTEST');
export const BASKET = toIAddress('basket.VRSCTEST', 'VRSCTEST');
export const BASKET2 = toIAddress('second.VRSCTEST', 'VRSCTEST');
export const ALICE = toIAddress('alice.VRSCTEST', 'VRSCTEST');
export const OLD = toIAddress('old.VRSCTEST', 'VRSCTEST');
export const CHANNEL = `vrpc.${MINE}.${SYSTEM}`;
const HEIGHT = 5000;

// A transaction of this wallet that is in no block yet: it spends output n of the chain and gives change.
export const spendUnconfirmed = (n = 0) => {
  const {txid, outputIndex, satoshis, currencyvalues = {}} = chain.utxos[n];
  const negative = Object.fromEntries(Object.entries(currencyvalues).map(([id, v]) => [id, -v]));
  const spent = {address: MINE, txid: 'cd'.repeat(32), timestamp: 1, prevtxid: txid, prevout: outputIndex, index: n, satoshis: -satoshis, currencyvalues: negative, spending: true};
  chain.mempool.push(spent, {address: MINE, txid: spent.txid, timestamp: 1, index: 1, satoshis: satoshis - 1e8, currencyvalues, spending: false});
};

const currency = (id, name, more) => ({currencyid: id, fullyqualifiedname: name, name, parent: SYSTEM, options: 32, systemid: SYSTEM, launchsystemid: SYSTEM, startblock: 1, proofprotocol: 1, ...more});
const definitions = {
  [SYSTEM]: currency(SYSTEM, 'VRSCTEST', {parent: null, options: 264}),
  [TOKEN]: currency(TOKEN, 'gold'),
  [BASKET]: currency(BASKET, 'basket', {options: 33, currencies: [SYSTEM, TOKEN], weights: [0.5, 0.5]}),
  [BASKET2]: currency(BASKET2, 'second', {options: 33, currencies: [SYSTEM, TOKEN], startblock: 9}),
};
export const definitionOf = id => definitions[id];
export const define = (id, name, more) => (definitions[id] = currency(id, name, more));

const pkh = a => new TransferDestination({type: DEST_PKH, destinationBytes: fromBase58Check(a).hash});
const destination = a => new TransferDestination({type: a.startsWith('i') ? DEST_ID : DEST_PKH, destinationBytes: fromBase58Check(a).hash});
const tokenOut = (id, sats, to) => Transaction.fromHex(smarttxs.createUnfundedCurrencyTransfer(SYSTEM, [{currency: id, satoshis: String(sats), address: pkh(to)}], networks.verus, HEIGHT + 100), networks.verus).outs[0];
const nodeError = (code, message) => ({result: null, error: {code, message}});

// The chain of one test. price: output per unit by "from>to>via". onSend: another answer to a broadcast.
export const chain = {};
let nextId = 1;
export const give = (sats, id = null, amount = 0) => {
  const out = id ? tokenOut(id, amount, MINE) : {script: addresses.toOutputScript(MINE, networks.verus), value: sats};
  chain.utxos.push({
    address: MINE,
    txid: (nextId++).toString(16).padStart(64, '0'),
    outputIndex: 0,
    script: out.script.toString('hex'),
    satoshis: out.value,
    ...(id ? {currencyvalues: {[id]: new BigNumber(amount).shiftedBy(-8).toNumber()}} : {}),
    height: 100,
    isspendable: 1,
  });
};

// As a real node: takes outputs until the transaction and the fee are paid, and gives change.
const fund = (hex, allowed, change, fee) => {
  const tx = Transaction.fromHex(hex, networks.verus);
  const need = {[SYSTEM]: new BigNumber(fee).shiftedBy(8).toNumber() + chain.extraFee};
  const add = (id, v) => (need[id] = (need[id] ?? 0) + v);
  for (const out of tx.outs) {
    const info = smarttxs.unpackOutput(out, SYSTEM, false, true);
    add(SYSTEM, out.value);
    for (const map of [info.values, info.fees]) for (const [id, v] of Object.entries(map)) if (id !== SYSTEM) add(id, Number(v));
  }
  const taken = u => chain.mempool.some(m => m.prevtxid === u.txid && m.prevout === u.outputIndex);
  for (const u of chain.utxos.filter(x => !taken(x) && allowed.some(a => a.txid === x.txid && a.voutnum === x.outputIndex))) {
    const has = {[SYSTEM]: u.satoshis, ...Object.fromEntries(Object.entries(u.currencyvalues ?? {}).map(([id, c]) => [id, Math.round(c * 1e8)]))};
    if (!Object.entries(has).some(([id, v]) => v > 0 && (need[id] ?? 0) > 0)) continue;
    tx.addInput(Buffer.from(u.txid, 'hex').reverse(), u.outputIndex);
    Object.entries(has).forEach(([id, v]) => add(id, -v));
  }
  if (Object.values(need).some(v => v > 0)) return nodeError(-4, 'Insufficient funds');
  for (const [id, v] of Object.entries(need)) {
    if (v === 0) continue;
    const out = id === SYSTEM ? {script: addresses.toOutputScript(change, networks.verus), value: -v} : tokenOut(id, -v, change);
    tx.addOutput(out.script, out.value);
  }
  chain.funded += 1;
  return {result: {hex: tx.toHex()}};
};

const balances = () => {
  const sums = {};
  for (const u of chain.utxos) {
    sums[SYSTEM] = (sums[SYSTEM] ?? 0) + u.satoshis;
    for (const [id, c] of Object.entries(u.currencyvalues ?? {})) sums[id] = (sums[id] ?? 0) + c * 1e8;
  }
  return Object.fromEntries(Object.entries(sums).map(([id, v]) => [id, new BigNumber(v).shiftedBy(-8).toNumber()]));
};

const identity = (name, id, status = 'active') => ({fullyqualifiedname: `${name}.VRSCTEST@`, friendlyname: `${name}.VRSCTEST@`, status, identity: {name, identityaddress: id, parent: SYSTEM, privateaddress: null}});
const identities = [identity('alice', ALICE), identity('old', OLD, 'revoked')];

const endpoint = {
  getCurrency: async key => {
    if (chain.offline) throw new Error('Network Error');
    const found = Object.values(definitions).find(d => d.currencyid === key || d.fullyqualifiedname.toLowerCase() === String(key).toLowerCase());
    return found ? {result: found} : nodeError(-5, 'Currency not found');
  },
  getIdentity: async key => {
    if (chain.offline) throw new Error('Network Error');
    const found = identities.find(i => i.identity.identityaddress === key || [i.fullyqualifiedname, `${i.identity.name}@`].includes(key));
    return found ? {result: found} : nodeError(-5, 'Identity not found');
  },
  getInfo: async () => ({result: {longestchain: HEIGHT}}),
  getAddressBalance: async () => (chain.offline ? nodeError(-32603, 'timeout of 30000ms exceeded') : {result: {balance: chain.utxos.reduce((sum, u) => sum + u.satoshis, 0), currencybalance: balances()}}),
  getAddressMempool: async () => (chain.offline ? nodeError(-32603, 'timeout of 30000ms exceeded') : {result: chain.mempool}),
  getAddressUtxos: async () => ({result: chain.utxos}),
  fundRawTransaction: async (hex, utxos, change, fee) => fund(hex, utxos, change, fee),
  estimateConversion: async ({currency: from, convertto, amount, via}) => {
    const price = chain.price[`${from}>${convertto}>${via ?? ''}`];
    return price == null ? nodeError(-8, 'no route') : {result: {inputcurrencyid: from, outputcurrencyid: convertto, estimatedcurrencyout: new BigNumber(amount).multipliedBy(price).decimalPlaces(8).toNumber()}};
  },
  sendRawTransaction: async hex => {
    chain.offered.push(hex);
    const other = await chain.onSend?.(hex);
    if (other) return other;
    return {result: Transaction.fromHex(hex, networks.verus).getId()};
  },
  getRawTransaction: async txid => chain.onLookup?.(txid) ?? nodeError(-5, 'No information available about transaction'),
};
export const mockVrpc = {__esModule: true, default: {getEndpoint: () => endpoint, isSystemIdActivated: () => true}};

// ---------- the wallet ----------

let state;
const listeners = new Set();
// A change of the state shows at the next render; tellStore() (inside act) makes the open pages hear it now.
export const tellStore = () => [...listeners].forEach(l => l());
export const patchState = patch => (state = {...state, ...patch});
export const patchAuth = patch => patchState({authentication: {...state.authentication, ...patch}});
export const actions = [];
export const mockStoreModule = {
  __esModule: true,
  default: {
    getState: () => state,
    dispatch: action => {
      actions.push(action);
      return action;
    },
    subscribe: listener => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  },
};
export const getState = () => state;
export const keys = {read: 0, error: null};
export const mockAuthBox = {
  requestPrivKey: async (coin, channel, context) => {
    keys.read += 1;
    keys.context = context;
    if (keys.error) throw keys.error;
    return KEY.toWIF();
  },
  requestPassword: async () => 'pw',
  requestSeeds: async () => ({}),
};

export const TOKEN_COIN = {id: TOKEN, currency_id: TOKEN, system_id: SYSTEM, display_ticker: 'gold', display_name: 'Gold', proto: 'vrsc', testnet: true, decimals: 8, tags: [IS_PBAAS], compatible_channels: ['vrpc']};
export const cardOf = (channel, name = 'Main', id = `SUBWALLET_${channel}`) => ({id, name, channel, network: SYSTEM, api_channels: {[API_SEND]: channel, [API_GET_BALANCES]: channel}, compatible_apps: [WALLET_APP_SEND]});
export const VRSCTEST = coinsList.VRSCTEST;

export const resetChain = ({native = 10e8, token = 0} = {}) => {
  Object.assign(chain, {utxos: [], mempool: [], offered: [], funded: 0, extraFee: 0, offline: false, onSend: null, onLookup: null, price: {[`${SYSTEM}>${TOKEN}>${BASKET}`]: 2, [`${SYSTEM}>${TOKEN}>${BASKET2}`]: 1.5, [`${SYSTEM}>${BASKET}>`]: 4}});
  Object.assign(keys, {read: 0, error: null, context: null});
  actions.length = 0;
  if (native) give(native);
  if (token) give(0, TOKEN, token);
  const own = {addresses: [MINE], pubKey: '', encryptedPrivKey: 'x'};
  const account = {id: 'Main', accountHash: 'A', keyDerivationVersion: 1, testnetOverrides: {VRSC: 'VRSCTEST'}, keys: Object.fromEntries(['VRSCTEST', TOKEN].map(id => [id, {vrpc: own, [CHANNEL]: own}]))};
  state = {
    authentication: {signedIn: true, sessionEpoch: 1, activeAccount: account, accounts: [account]},
    coins: {activeCoinsForUser: [VRSCTEST, TOKEN_COIN], activeCoinList: [], showBalance: true},
    coinMenus: {allSubWallets: {VRSCTEST: [cardOf(CHANNEL)], [TOKEN]: [cardOf(CHANNEL)]}},
    ledger: {rates: {general: {VRSCTEST: {USD: 0.5}}}, info: {}, balances: {[CHANNEL]: {VRSCTEST: {confirmed: new BigNumber(native).shiftedBy(-8).toString(), total: '0'}, [TOKEN]: {confirmed: new BigNumber(token).shiftedBy(-8).toString()}}}},
    settings: {generalWalletSettings: {displayCurrency: 'USD', addressBlocklist: []}, coinSettings: {}},
    errors: {},
    addressBook: {addresses: []},
  };
};

// A second place of VRSCTEST with funds: another address of the wallet, or the private address (as MINE cannot sign
// for it here, only for the pages).
export const PRIVATE = toBech32('zs', Buffer.alloc(43, 7));
export const PRIVATE_SHOP = toBech32('zs', Buffer.alloc(43, 9));
export const OTHER = keyOf(4).getAddress();
export const giveCard = (channel, address, amount, name) => {
  const account = state.authentication.activeAccount;
  const key = channel.startsWith('vrpc') ? channel : channel.split('.')[0];
  const keys = {...account.keys, VRSCTEST: {...account.keys.VRSCTEST, [key]: {addresses: [address], pubKey: '', encryptedPrivKey: 'x'}}};
  patchAuth({activeAccount: {...account, keys}});
  patchState({
    coinMenus: {allSubWallets: {...state.coinMenus.allSubWallets, VRSCTEST: [...state.coinMenus.allSubWallets.VRSCTEST, cardOf(channel, name)]}},
    ledger: {...state.ledger, balances: {...state.ledger.balances, [channel]: {VRSCTEST: {confirmed: String(amount), total: '0'}}}},
  });
};

// What a signed or prepared transaction pays: {address: {currency: sats}}.
export const paidBy = hex => {
  const paid = {};
  for (const out of Transaction.fromHex(hex, networks.verus).outs) {
    const info = smarttxs.unpackOutput(out, SYSTEM, false, true);
    const first = info.destinations?.[0];
    const to = typeof first === 'string' ? first : first?.getAddressString?.() ?? 'transfer';
    paid[to] = paid[to] ?? {};
    for (const [id, v] of Object.entries(info.values)) if (Number(v)) paid[to][id] = (paid[to][id] ?? 0) + Number(v);
  }
  return paid;
};
export {destination};

// The conversion paths of VRSCTEST, as the node client gives them.
export const PATHS = {
  [TOKEN]: [
    {destination: definitions[TOKEN], via: definitions[BASKET2], price: 1.5},
    {destination: definitions[TOKEN], via: definitions[BASKET], price: 2},
  ],
  [BASKET]: [{destination: definitions[BASKET], price: 4}],
};
