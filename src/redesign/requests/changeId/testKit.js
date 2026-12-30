/* eslint-env jest */
// For the change ID tests only (no app file imports it): ../testKit.js with a small chain under it. Real:
// identities in real transactions, the library that builds, checks and signs an update, and every check
// of the wallet. Faked: the RPC server and its unspent outputs. Mock axios and the store with
// mockChainAxios and mockChainStore instead of testKit's own.
import {ECPair, networks, script as scripts, smarttxs, Transaction, TransactionBuilder} from '@bitgo/utxo-lib';
import {
  DEST_ID,
  DEST_PKH,
  fromBase58Check,
  Identity,
  IdentityScript,
  IdentityUpdateRequestDetails,
  IdentityUpdateRequestOrdinalVDXFObject,
  TransferDestination,
} from 'verus-typescript-primitives';
import {ALICE, APP, BOB, contentNamed, find, mockAxios, mockStore, PARENT, press, problemIn, resetWorld, signedRequest, TESTNET, until, world} from '../testKit';

export const FEE = 10000;
const COINBASE_FREE = 200;
const addressOf = n => ECPair.fromPrivateKeyBuffer(Buffer.alloc(32, n), networks.verustest).getAddress();
export const MINE = addressOf(2); // the key of the profile in ../testKit.js
export const OTHER = addressOf(7);
export const OTHER2 = addressOf(8);
export const GUARD = PARENT; // an ID with the key of the app
export const Z1 = 'zs1e0r2fuxpn6kymwa656trkwk8mpwzj03ucpw6kpvje5gjl6mgtjgdvafcgl54su2uclwgw6v24em';
export const Z2 = 'zs1h0exdrt2lemtxh6866shf2ezagaqex9kqdcseulmy3c52esxmq55lrly886qftcp2t2k7ffa6xq';

export const chain = {};
const builder = () => {
  const tx = new TransactionBuilder(networks.verus);
  tx.setVersion(4);
  tx.setVersionGroupId(0x892f2085);
  tx.setExpiryHeight(6000);
  return tx;
};
let salt = 0;
const txWith = (output, value) => {
  const b = builder();
  salt += 1;
  b.addInput(Buffer.alloc(32, 1 + (salt % 250)), salt);
  b.addOutput(output, value);
  const tx = b.buildIncomplete();
  chain.txs.set(tx.getId(), tx);
  return tx;
};
const identityOf = (id, more = {}) =>
  Identity.fromJson({
    version: 3,
    flags: 0,
    timelock: 0,
    name: id.name,
    parent: id.parent,
    systemid: TESTNET,
    primaryaddresses: [id.key.getAddress()],
    minimumsignatures: 1,
    recoveryauthority: id.iAddress,
    revocationauthority: id.iAddress,
    contentmap: {},
    contentmultimap: {},
    ...more,
  });

// Puts an ID on the chain (a new transaction each time). content: all content it has gathered.
export function putIdentity(id, more, content = {}) {
  const tx = txWith(IdentityScript.fromIdentity(identityOf(id, more)).toBuffer(), 0);
  chain.ids.set(id.iAddress, {id, txid: tx.getId(), vout: 0, content});
}
// The output that pays an address: an R-address, or an ID (the library's own payment output).
const payTo = (address, value) =>
  address.startsWith('i')
    ? Buffer.from(Transaction.fromHex(smarttxs.createUnfundedCurrencyTransfer(TESTNET, [{currency: TESTNET, satoshis: String(value), address: new TransferDestination({type: DEST_ID, destinationBytes: fromBase58Check(address).hash})}], networks.verus, 6000), networks.verus).outs[0].script)
    : scripts.pubKeyHash.output.encode(fromBase58Check(address).hash);
// The output that pays an R-address the native coin and OTHER_CURRENCY, both in one output.
export const OTHER_CURRENCY = BOB.iAddress;
const mixedTo = address =>
  Buffer.from(Transaction.fromHex(smarttxs.createUnfundedCurrencyTransfer(TESTNET, [{currency: OTHER_CURRENCY, satoshis: '700000000', address: new TransferDestination({type: DEST_PKH, destinationBytes: fromBase58Check(address).hash})}], networks.verus, 6000), networks.verus).outs[0].script);
// Money on an address. mixed: another currency is in the same output.
export function fund(address, value, {mixed = false} = {}) {
  const tx = txWith(mixed ? mixedTo(address) : payTo(address, value), value);
  chain.coins.push({txid: tx.getId(), outputIndex: 0, address, satoshis: value, mixed});
}
export const identityNow = id => {
  const at = chain.ids.get(id.iAddress);
  const s = new IdentityScript();
  s.fromBuffer(Buffer.from(chain.txs.get(at.txid).outs[at.vout].script));
  return s.getIdentity();
};
// The sent transactions get their block: the IDs in them change.
export function mine() {
  chain.height += 1;
  for (const hex of chain.sent.slice(chain.mined)) {
    const tx = Transaction.fromHex(hex, networks.verus);
    chain.txs.set(tx.getId(), tx);
    tx.outs.forEach((out, vout) => {
      try {
        const s = new IdentityScript();
        s.fromBuffer(Buffer.from(out.script));
        const at = chain.ids.get(s.getIdentity().getIdentityAddress());
        Object.assign(at, {txid: tx.getId(), vout});
      } catch (e) {
        // Change.
      }
    });
  }
  chain.mined = chain.sent.length;
}
export const sentIdentity = (n = 0) => {
  for (const out of Transaction.fromHex(chain.sent[n], networks.verus).outs) {
    try {
      const s = new IdentityScript();
      s.fromBuffer(Buffer.from(out.script));
      return s.getIdentity();
    } catch (e) {
      // Change.
    }
  }
  return null;
};
export const sentId = (n = 0) => Transaction.fromHex(chain.sent[n], networks.verus).getId();

const fail = (message, code = -5) => {
  throw Object.assign(new Error(message), {rpc: code});
};
const found = name => {
  const at = [...chain.ids.values()].find(({id}) => id.iAddress === name || id.fqn === name);
  return at ?? fail('Identity not found');
};
const answerOf = (at, content) => {
  const json = identityNow(at.id).toJson();
  const revoked = json.flags & 0x8000; // eslint-disable-line no-bitwise
  return {
    fullyqualifiedname: at.id.fqn,
    friendlyname: at.id.fqn,
    status: revoked ? 'revoked' : 'active',
    blockheight: 10,
    txid: at.txid,
    vout: at.vout,
    identity: {...json, contentmultimap: content ?? json.contentmultimap ?? {}, ...chain.lies[at.id.iAddress]},
  };
};
const RPC = {
  getinfo: () => ({chainid: TESTNET, longestchain: chain.height, blocks: chain.height, name: 'VRSCTEST'}),
  getidentity: ([name]) => answerOf(found(name)),
  getidentitycontent: ([name]) => contentNamed(answerOf(found(name), found(name).content)),
  getrawtransaction: ([txid]) => (chain.txs.get(txid) ?? fail('No such transaction')).toHex(),
  getaddressutxos: ([{addresses}]) =>
    (addresses.includes(chain.noUtxos) ? fail('Loading block index', -1) : chain.coins)
      .filter(c => addresses.includes(c.address))
      .map(c => ({...c, height: 20, isspendable: 1, script: chain.txs.get(c.txid).outs[0].script.toString('hex')})),
  gettxout: ([txid, n]) => (chain.spent.has(`${txid}:${n}`) ? null : {confirmations: COINBASE_FREE, coinbase: false}),
  fundrawtransaction: ([hex, utxos, change]) => {
    if (chain.noFund) fail('Method not found', -32601);
    const tx = Transaction.fromHex(hex, networks.verus);
    const coin = chain.coins.find(c => c.satoshis > FEE && utxos.some(u => u.txid === c.txid && u.voutnum === c.outputIndex));
    if (!coin) fail('Insufficient funds', -4);
    tx.addInput(Buffer.from(coin.txid, 'hex').reverse(), coin.outputIndex);
    // chain.keeps: the server leaves the other currency out of the change.
    tx.addOutput(coin.mixed && !chain.keeps ? mixedTo(chain.changeTo ?? change) : payTo(change, coin.satoshis - FEE), coin.satoshis - FEE);
    return {hex: tx.toHex(), fee: FEE / 1e8, changepos: 1};
  },
  sendrawtransaction: async ([hex]) => {
    chain.sends += 1;
    await chain.onSend?.(hex);
    const tx = Transaction.fromHex(hex, networks.verus);
    chain.sent.push(hex);
    tx.ins.forEach(i => chain.spent.add(`${Buffer.from(i.hash).reverse().toString('hex')}:${i.index}`));
    return tx.getId();
  },
};
async function rpc(base, url, body) {
  // Calls that the app sends as one group.
  if (Array.isArray(body) && !world.offline) return {status: 200, data: (await Promise.all(body.map(b => rpc(base, url, b)))).map(r => r.data)};
  const fn = RPC[body.method];
  if (!fn || world.offline) return base(url, body);
  world.rpc.push(body.method);
  await world.rpcHold?.(body);
  if (chain.broken === body.method) return {status: 200, data: {id: body.id, result: null, error: {code: -1, message: chain.brokenWords ?? 'Loading block index'}}};
  try {
    return {status: 200, data: {id: body.id, result: await fn(body.params), error: null}};
  } catch (e) {
    if (e.isAxiosError) throw e;
    return {status: 200, data: {id: body.id, result: null, error: {code: e.rpc ?? -1, message: e.message}}};
  }
}
const base = mockAxios.default;
const axios = {
  ...base,
  create: () => {
    const instance = base.create();
    return {...instance, post: (url, body) => rpc(instance.post, url, body)};
  },
  post: (url, body, options) => (body?.method ? rpc(base.post, url, body) : base.post(url, body, options)),
};
export const mockChainAxios = {__esModule: true, default: axios, ...axios};

export const card = (address, name = 'Main wallet') => ({
  id: `SUBWALLET_${address}`,
  name,
  network: TESTNET,
  channel: `vrpc.${address}.${TESTNET}`,
  api_channels: {get_balances: `vrpc.${address}.${TESTNET}`, send: `vrpc.${address}.${TESTNET}`},
});
export const wallet = {};
export const mockChainStore = {
  ...mockStore,
  getState: () => ({
    ...mockStore.getState(),
    coins: {activeCoinsForUser: wallet.coins},
    coinMenus: {allSubWallets: {VRSCTEST: wallet.cards}},
  }),
};

// The app reuses a chain height for one second (vrpcCachePolicy.js). The next read is a real one.
const forgetHeight = () => require('../../../utils/vrpc/vrpcInterface').default.lastNetworkResponseTimes.clear();
export function moreBlocks(n) {
  chain.height += n;
  forgetHeight();
}

// A new world: ALICE, BOB and GUARD on the chain, ALICE in the profile, 1 coin on the profile's address.
export function resetChain(options) {
  const scope = resetWorld(options);
  forgetHeight();
  Object.assign(chain, {txs: new Map(), ids: new Map(), coins: [], sent: [], mined: 0, sends: 0, spent: new Set(), height: 5000, onSend: null, lies: {}, broken: null, brokenWords: null, noUtxos: null, noFund: false, keeps: false, changeTo: null});
  Object.assign(wallet, {coins: [{id: 'VRSCTEST', currency_id: TESTNET, system_id: TESTNET, testnet: true, display_ticker: 'VRSCTEST'}], cards: [card(MINE)]});
  for (const id of [APP, ALICE, BOB, GUARD]) putIdentity(id);
  fund(MINE, 100000000);
  return {...scope, getState: mockChainStore.getState};
}

export const changeDetail = (json = {}, more = null) => {
  const {name = 'alice', parent = TESTNET, ...rest} = json;
  const data = IdentityUpdateRequestDetails.fromCLIJson({name, parent, ...rest}, more ?? undefined);
  return new IdentityUpdateRequestOrdinalVDXFObject({data});
};
export const changeRequest = (json, options = {}) => signedRequest({details: [changeDetail(json, options.details)], ...options.request});

// ---- The sheet -----------------------------------------------------------------------------------

// The rows of the page: {label: {value, word}}.
export const rowsIn = tree =>
  Object.fromEntries(
    tree.root
      .findAllByType(require('../parts').InfoRow)
      .map(n => n.props)
      .filter(r => /^change-(?!value|fee)/.test(r.testID))
      .map(r => [r.label, r.word ? `${r.value} [${r.word}]` : r.value]),
  );
// The page of one row: its values and notes. It goes back to the first page after.
export async function pageOf(tree, id) {
  await press(tree, `change-${id}`);
  const {InfoRow, Notice} = require('../parts');
  const out = {
    values: tree.root.findAllByType(InfoRow).map(n => [n.props.label, n.props.value, n.props.sub].filter(Boolean)),
    notes: tree.root.findAllByType(Notice).map(n => n.props.text),
  };
  await require('react-test-renderer').act(async () => tree.root.findByType(require('../../credentials/SheetScreen').default).props.onBack());
  return out;
}
export const confirmIn = tree => {
  const sheet = find(tree, 'request-confirm-sheet')?.props;
  if (!sheet) return null;
  return {title: sheet.title, body: sheet.body, facts: find(tree, 'request-confirm-facts').props.rows?.filter(Boolean)};
};
// find() gives no sheet that is closed.
export const doneIn = tree => find(tree, 'request-done')?.props ?? null;
export const settled = tree => until(() => doneIn(tree) || problemIn(tree) || find(tree, 'request-error'));
export async function approve(tree) {
  await press(tree, 'request-confirm');
  await press(tree, 'request-confirm-send');
  await settled(tree);
}
