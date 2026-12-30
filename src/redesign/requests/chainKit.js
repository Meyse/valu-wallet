/* eslint-env jest */
// For tests only (no app file imports it): a small chain for the "Connect app" tests, on top of testKit.js.
// Real: the whole engine (utils/appAuthorization), the client library, the request and response classes, the
// transactions, their funding checks and their signatures. Faked: the node (it keeps real transactions and
// puts them in a block with mine()), the profile's encrypted storage, and the native Sapling calls (a
// reversible stand-in: the ciphertext is the text and 16 more bytes).
// Use: the mocks of testKit.js, with these in place of its authBox:
//
//   jest.mock('../../../utils/auth/authBox', () => require('../chainKit').mockAuthBox);
//   jest.mock('../../../utils/asyncStore/serviceStoredDataStorage', () => require('../chainKit').mockServiceStorage);
//   jest.mock('react-native-verus', () => require('../chainKit').mockSapling);
import createHash from 'create-hash';
import {Buffer} from 'buffer';
import {address, ECPair, networks, Transaction, TransactionBuilder} from '@bitgo/utxo-lib';
import {
  BigNumber,
  ContentMultiMapRemove,
  ContentMultiMapRemoveKey,
  hashData,
  Identity,
  IdentityScript,
  ResponseURI,
  SaplingExtendedSpendingKey,
  SaplingExtendedViewingKey,
  SaplingPaymentAddress,
  toIAddress,
  VdxfUniValue,
} from 'verus-typescript-primitives';
import {HASH_TYPE_BLAKE2B} from 'verus-typescript-primitives/dist/constants/pbaas';
import {accountOf, contentNamed, mockStore, patchAuth, patchState, resetWorld, TESTNET, world} from './testKit';

// Real signatures and many reads: more time than the 5 s of a test, for a slow machine.
jest.setTimeout(30000);

const SERVICE = 'verusid_service';
const FEE = 10000;
const keyOf = n => ECPair.fromPrivateKeyBuffer(Buffer.alloc(32, n), networks.verustest);
export const KEYS = {user: keyOf(2), app: keyOf(11), phone: keyOf(12), otherPhone: keyOf(13), donor: keyOf(14), stranger: keyOf(15)};
export const rAddress = key => ECPair.fromPublicKeyBuffer(key.getPublicKeyBuffer(), networks.verus).getAddress();
export const WALLET = rAddress(KEYS.user);
const Z = n => new SaplingPaymentAddress({d: Buffer.alloc(11, n), pkD: Buffer.alloc(32, n)});
const WALLET_Z = Z(3).toAddressString();
export const REPLY_TO = Z(5);
const sha = text => createHash('sha256').update(text).digest('hex');
const nowSeconds = () => Math.floor(Date.now() / 1000);

const id = (name, parentName) => {
  const full = [name, parentName, 'VRSCTEST'].filter(Boolean).join('.');
  return {name, fqn: `${full}@`, iAddress: toIAddress(full, 'VRSCTEST'), parent: parentName ? toIAddress(`${parentName}.VRSCTEST`, 'VRSCTEST') : TESTNET};
};
export const VALUCHAT = id('valuchat');
export const PHONE = id('cara', 'valuchat');
export const PHONE2 = id('dora', 'valuchat');
export const PENNY = id('penelope');
export const MAYA = id('maya');
export const KEEPER = id('keeper');
export const STORE = id('store');
export const GIFTED = id('gifted');

// ---- The chain ---------------------------------------------------------------------------------------

export const chain = {};
const blockHash = height => sha(`block ${height} ${chain.fork ?? ''}`);
const outpoint = (txid, vout) => `${txid}:${vout}`;
const newTx = expiry => {
  const tx = new TransactionBuilder(networks.verus);
  tx.setVersion(4);
  tx.setVersionGroupId(0x892f2085);
  tx.setExpiryHeight(expiry);
  return tx;
};
const p2pkh = to => address.toOutputScript(to, networks.verus);

const identityIn = script => {
  try {
    const parsed = new IdentityScript();
    parsed.fromBuffer(Buffer.from(script));
    return parsed.getIdentity();
  } catch (e) {
    return null;
  }
};
const ownerOf = script => {
  try {
    return address.fromOutputScript(script, networks.verus);
  } catch (e) {
    return null;
  }
};

// Applies a transaction that is in a block: spends its inputs, adds its outputs and identity revisions.
function apply(txid, height) {
  const tx = Transaction.fromHex(chain.txs.get(txid).hex, networks.verus);
  tx.ins.forEach(input => chain.unspent.delete(outpoint(Buffer.from(input.hash).reverse().toString('hex'), input.index)));
  tx.outs.forEach((out, vout) => {
    chain.unspent.set(outpoint(txid, vout), {txid, vout, value: out.value, script: out.script, height});
    const identity = identityIn(out.script);
    if (!identity) return;
    const iAddress = identity.getIdentityAddress('VRSCTEST');
    const revisions = chain.ids.get(iAddress) ?? [];
    const own = identity.toJson('VRSCTEST');
    // The effective content: the values of all revisions, without the removed ones.
    const content = {...(revisions[revisions.length - 1]?.content ?? {})};
    for (const [key, values] of identity.contentMultiMap.kvContent.entries()) {
      const name = key.toString();
      const bytes = values.map(v => (Buffer.isBuffer(v) ? v : v.toBuffer()));
      if (name === ContentMultiMapRemoveKey.vdxfid) {
        for (const value of bytes) {
          const parsed = new VdxfUniValue();
          parsed.fromBuffer(value);
          for (const entry of parsed.values) {
            const removal = entry[ContentMultiMapRemoveKey.vdxfid];
            const gone = new ContentMultiMapRemove(removal);
            content[gone.entryKey] = (content[gone.entryKey] ?? []).filter(hex => !hashData(Buffer.from(hex, 'hex'), HASH_TYPE_BLAKE2B.toNumber()).equals(gone.valueHash));
          }
        }
      }
    }
    for (const [key, values] of identity.contentMultiMap.kvContent.entries()) {
      const name = key.toString();
      if (name === ContentMultiMapRemoveKey.vdxfid) continue;
      content[name] = [...(content[name] ?? []), ...values.map(v => (Buffer.isBuffer(v) ? v : v.toBuffer()).toString('hex'))];
    }
    Object.keys(content).forEach(key => !content[key].length && delete content[key]);
    chain.ids.set(iAddress, [...revisions, {txid, vout, height, identity: own, content}]);
  });
}

const put = tx => {
  const built = tx.buildIncomplete();
  chain.txs.set(built.getId(), {hex: built.toHex(), height: chain.height});
  apply(built.getId(), chain.height);
  return built.getId();
};
const nonce = () => Buffer.from(sha(`in ${(chain.count = (chain.count ?? 0) + 1)}`), 'hex');

// An identity in its own transaction.
export function register(who, key, {revocation = who, recovery = who, z = null, more = {}, primary} = {}) {
  const identity = Identity.fromJson({
    version: 3,
    flags: 0,
    primaryaddresses: primary ?? [rAddress(key)],
    minimumsignatures: 1,
    name: who.name,
    parent: who.parent,
    systemid: TESTNET,
    contentmap: {},
    contentmultimap: {},
    revocationauthority: revocation.iAddress,
    recoveryauthority: recovery.iAddress,
    ...(z ? {privateaddress: z} : null),
    timelock: 0,
    ...more,
  });
  const tx = newTx(0);
  tx.addInput(nonce(), 0);
  tx.addOutput(IdentityScript.fromIdentity(identity).toBuffer(), 0);
  return put(tx);
}
export function pay(to, satoshis) {
  const tx = newTx(0);
  tx.addInput(nonce(), 0);
  tx.addOutput(p2pkh(to), satoshis);
  return put(tx);
}
// The next block: every waiting transaction is in it.
export function mine(blocks = 1) {
  for (let i = 0; i < blocks; i++) {
    chain.height += 1;
    for (const txid of chain.waiting.splice(0)) {
      chain.txs.get(txid).height = chain.height;
      apply(txid, chain.height);
    }
  }
}
export const spendable = to => [...chain.unspent.values()].filter(u => ownerOf(u.script) === to).reduce((sum, u) => sum + u.value, 0);

const at = (iAddress, height) => {
  const revisions = (chain.ids.get(iAddress) ?? []).filter(r => !height || r.height <= height);
  if (!revisions.length) throw new Error('Identity not found');
  return revisions[revisions.length - 1];
};
const fqnOf = iAddress => [VALUCHAT, PHONE, PHONE2, PENNY, MAYA, KEEPER, STORE, GIFTED].find(i => i.iAddress === iAddress)?.fqn ?? `${iAddress}@`;
const addressOf = name => [VALUCHAT, PHONE, PHONE2, PENNY, MAYA, KEEPER, STORE, GIFTED].find(i => i.fqn === name || i.iAddress === name)?.iAddress ?? name;
const view = (iAddress, r, contentmultimap) => ({
  fullyqualifiedname: fqnOf(iAddress),
  friendlyname: fqnOf(iAddress),
  status: r.identity.flags & 32768 ? 'revoked' : 'active',
  canspendfor: false,
  cansignfor: false,
  blockheight: r.height,
  txid: r.txid,
  vout: r.vout,
  identity: {...r.identity, contentmultimap},
});
const confirmed = txid => {
  const tx = chain.txs.get(txid);
  if (!tx) throw Object.assign(new Error('No information available about transaction'), {code: -5});
  return tx;
};
const pointOf = input => outpoint(Buffer.from(input.hash).reverse().toString('hex'), input.index);
const spentByWaiting = point => chain.waiting.some(txid => Transaction.fromHex(chain.txs.get(txid).hex, networks.verus).ins.some(input => pointOf(input) === point));
const NODE = {
  getinfo: () => ({chainid: TESTNET, name: 'VRSCTEST', blocks: chain.height, longestchain: chain.height, version: 1020000, protocolversion: 170010}),
  // As strict as the node of the wallet's server: the height is text, the verbosity is no number.
  getblock: ([which, verbosity]) => {
    if (typeof which !== 'string' || typeof verbosity === 'number') throw new Error('JSON value is not of the expected type');
    const height = /^\d+$/.test(String(which)) ? Number(which) : chain.height;
    return {height, hash: blockHash(height), confirmations: chain.height - height + 1, time: nowSeconds() - 60};
  },
  getblockhash: ([height]) => blockHash(height),
  getidentity: ([name, height]) => {
    const iAddress = addressOf(name);
    const r = at(iAddress, height);
    return view(iAddress, r, r.identity.contentmultimap ?? {});
  },
  getidentitycontent: ([name, from, to]) => {
    const iAddress = addressOf(name);
    const r = at(iAddress, to);
    return {...contentNamed(view(iAddress, r, r.content)), fromheight: from, toheight: to};
  },
  getrawtransaction: ([txid, verbose]) => {
    const tx = confirmed(txid);
    if (!verbose) return tx.hex;
    return {txid, hex: tx.hex, ...(tx.height ? {height: tx.height, blockhash: blockHash(tx.height), confirmations: chain.height - tx.height + 1} : {confirmations: 0})};
  },
  gettxout: ([txid, vout, mempool]) => {
    const out = chain.unspent.get(outpoint(txid, vout));
    return out && !(mempool && spentByWaiting(outpoint(txid, vout))) ? {confirmations: chain.height - out.height + 1, value: out.value / 1e8, coinbase: false} : null;
  },
  getaddressutxos: ([{addresses}]) =>
    [...chain.unspent.values()]
      .filter(u => addresses.includes(ownerOf(u.script)))
      .map(u => ({address: ownerOf(u.script), txid: u.txid, outputIndex: u.vout, script: Buffer.from(u.script).toString('hex'), satoshis: u.value, height: u.height, isspendable: 1, blocktime: nowSeconds() - 60})),
  getaddressbalance: ([{addresses}]) => ({balance: addresses.reduce((sum, a) => sum + spendable(a), 0), received: 0, currencybalance: {}}),
  getidentitieswithaddress: ([{address: to}]) =>
    [...chain.ids.keys()].filter(i => at(i).identity.primaryaddresses.includes(to)).map(i => ({...at(i).identity, txout: {txid: at(i).txid, voutnum: at(i).vout}})),
  getaddressmempool: () => [],
  getaddressdeltas: () => [],
  fundrawtransaction: ([hex, utxos, change]) => {
    const tx = Transaction.fromHex(hex, networks.verus);
    let sum = 0;
    const fee = chain.fee ?? FEE;
    for (const u of utxos) {
      if (sum >= fee) break;
      const own = chain.unspent.get(outpoint(u.txid, u.voutnum));
      tx.addInput(Buffer.from(u.txid, 'hex').reverse(), u.voutnum);
      sum += own.value;
    }
    if (sum < fee) throw Object.assign(new Error('Insufficient funds'), {code: -4});
    if (sum > fee) tx.addOutput(p2pkh(change), sum - fee);
    return {hex: tx.toHex(), changepos: tx.outs.length - 1, fee: fee / 1e8};
  },
  sendrawtransaction: ([hex]) => {
    const tx = Transaction.fromHex(hex, networks.verus);
    const txid = tx.getId();
    chain.sent.push(txid);
    if (chain.refuse) throw Object.assign(new Error('16: bad-txns'), {code: -26});
    if (tx.ins.some(input => spentByWaiting(pointOf(input)) || !chain.unspent.has(pointOf(input)))) throw Object.assign(new Error('18: txn-mempool-conflict'), {code: -26});
    chain.txs.set(txid, {hex: tx.toHex(), height: 0});
    chain.waiting.push(txid);
    // The app stops right after the hand-off: it writes nothing down.
    if (chain.stopAfterSend) chain.storageFails = true;
    // The answer of the node is lost, the transaction is not.
    if (chain.loseAnswer) throw Object.assign(new Error('Network Error'), {code: -32603});
    return txid;
  },
};

// ---- The phone -------------------------------------------------------------------------------------

const EXTSK = '07'.repeat(169);
// The BIP39 test vectors (public, no funds).
export const WORDS = `${'abandon '.repeat(23)}art`;
export const WORDS_12 = `${'abandon '.repeat(11)}about`;
export const OTHER_Z = Z(8).toAddressString();
export {WALLET_Z};
// For the private address step (privateAddress/), in place of utils/asyncStore/authDataStorage: the saved profile records.
export const mockUserStorage = {
  updateUsers: async updater => {
    if (chain.seedFails) throw new Error('disk full');
    const {accounts, activeAccount} = mockStore.getState().authentication;
    const before = accounts.map(a => ({...a, encryptedKeys: a.encryptedKeys ?? activeAccount.seeds}));
    const after = await updater(before);
    if (after !== before) chain.savedSeeds.push('dlight_private');
    return after;
  },
};
export const putPrivate = (who, z) => register(who, KEYS.user, {z});
export const identityNow = who => at(who.iAddress);
export const mockServiceStorage = {
  loadServiceStoredDataForUser: async accountHash => ({...(chain.services?.[accountHash] ?? {})}),
  storeServiceStoredDataForUser: async (data, accountHash) => {
    if (chain.storageFails) throw new Error('disk full');
    chain.services[accountHash] = {...data};
    return data;
  },
  deleteServiceStoredDataForUser: async accountHash => {
    delete chain.services[accountHash];
    return {};
  },
};
export const serviceData = (accountHash = 'A') => JSON.parse(chain.services[accountHash]?.[SERVICE] ?? '{}');
export const setServiceData = (data, accountHash = 'A') => {
  chain.services[accountHash] = {...chain.services[accountHash], [SERVICE]: JSON.stringify(data)};
  patchState({services: {stored: chain.services[accountHash]}});
};
export const mockAuthBox = {
  requestPrivKey: async (coin, channel) => {
    chain.keyReads += 1;
    return channel === 'dlight_private' ? EXTSK : KEYS.user.toWIF();
  },
  requestPassword: async () => 'pw',
  // The seeds of the account in the store: seedCrypt is mocked, so they are readable there.
  requestSeeds: async () => {
    const {seeds} = mockStore.getState().authentication.activeAccount;
    return {electrum: seeds.electrum ?? null, dlight_private: seeds.dlight_private ?? null};
  },
  requestServiceStoredData: async () => serviceData(mockStore.getState().authentication.activeAccount.accountHash),
};
const saplingAddress = seed => new SaplingPaymentAddress({d: Buffer.from(sha(`d${seed}`), 'hex').subarray(0, 11), pkD: Buffer.from(sha(`p${seed}`), 'hex')}).toAddressString();
export const mockSapling = {
  Tools: {
    deriveShieldedAddress: async () => WALLET_Z,
    deriveSaplingSpendingKey: async () => ({extsk: EXTSK}),
    deriveViewingKey: async () => 'viewing key',
    getVerusEncryptionAddress: async params => {
      const seed = JSON.stringify([params.extsk, params.fromId, params.toId, params.hdIndex, params.encryptionIndex]);
      return {
        address: saplingAddress(seed),
        ivk: sha(`ivk${seed}`),
        extfvk: new SaplingExtendedViewingKey({ak: Buffer.from(sha(`fvk${seed}`), 'hex')}).toKeyString(),
        ...(params.returnSecret ? {spendingKey: new SaplingExtendedSpendingKey({ask: Buffer.from(sha(`ask${seed}`), 'hex')}).toKeyString()} : null),
      };
    },
    encryptVerusData: async (to, hex) => ({encryptedData: hex + '00'.repeat(16), ephemeralPublicKey: sha(to)}),
    decryptVerusData: async (ivk, epk, hex) => hex.slice(0, -32),
  },
};

const {coinsList: {VRSCTEST}} = require('../../utils/CoinData/CoinsList');
const walletCard = {id: 'MAIN_WALLET', name: 'Main wallet', network: TESTNET, channel: `vrpc.${WALLET}.${TESTNET}`, api_channels: {send: `vrpc.${WALLET}.${TESTNET}`}};
// A new chain and a testnet profile "A" with PENNY linked, 1 VRSCTEST at the wallet's address, and the app
// valuchat@ with its phone cara.valuchat@.
// seeds: the words of the profile; ownSeed: its private seed, when that is another one. coins: the
// coin and its wallet card are in the store, as an ID update needs them.
export function resetChain({linked = [PENNY], funds = 100000000, privateKeys = true, words = WORDS, ownSeed = null, coins = false} = {}) {
  const scope = resetWorld();
  Object.keys(chain).forEach(key => delete chain[key]);
  Object.assign(chain, {height: 5000, txs: new Map(), unspent: new Map(), ids: new Map(), waiting: [], sent: [], services: {}, keyReads: 0, fee: FEE, savedSeeds: []});
  world.node = NODE;
  register(VALUCHAT, KEYS.app);
  register(PHONE, KEYS.phone);
  register(PHONE2, KEYS.otherPhone);
  for (const who of [PENNY, MAYA, KEEPER]) register(who, KEYS.user, {z: WALLET_Z});
  register(STORE, KEYS.user, {revocation: PENNY, recovery: PENNY, z: WALLET_Z});
  if (funds) pay(WALLET, funds);
  const account = accountOf('A');
  if (privateKeys) account.keys.VRSCTEST.dlight_private = {encryptedPrivKey: 'z', pubKey: '', addresses: [WALLET_Z]};
  account.seeds = {electrum: words, ...(privateKeys ? {dlight_private: ownSeed ?? words} : null)};
  patchAuth({activeAccount: account, accounts: [account]});
  world.onDispatch = action => {
    const auth = mockStore.getState().authentication;
    if (action?.type === 'SET_ACCOUNTS') patchAuth({accounts: action.payload.accounts});
    if (action?.type === 'UPDATE_ACCOUNT_KEYS') patchAuth(require('../../reducers/authentication').authentication(auth, action));
    if (action?.type === 'SET_APP_AUTHORIZATION_JOBS') patchState({channelStore_verusid: {...mockStore.getState().channelStore_verusid, ...action.payload}});
    if (action?.type === 'SET_SERVICE_STORED_DATA') patchState({services: {stored: action.payload.data}});
  };
  patchState({channelStore_verusid: {authorizationJobs: {}}, coins: {activeCoinsForUser: coins ? [VRSCTEST] : [], activeCoinList: coins ? [VRSCTEST] : []}, coinMenus: {allSubWallets: {VRSCTEST: [walletCard]}}, updates: {coinUpdateIntervals: {}, serviceUpdateIntervals: {}}});
  setServiceData({linked_ids: {VRSCTEST: Object.fromEntries(linked.map(i => [i.iAddress, i.fqn]))}});
  chain.height += 10;
  return scope;
}

// The engine looks again for a block after a minute: that timer must not keep the test process alive.
const setTimer = global.setTimeout;
global.setTimeout = (fn, ms, ...args) => {
  const timer = setTimer(fn, ms, ...args);
  if (ms >= 60000) timer?.unref?.();
  return timer;
};

// ---- A gift: a key that spends --------------------------------------------------------------------------

// password: the gift is locked with it. Returns the details for the request and the R-address of the key.
export async function makeGift({funds = 5000000, identity = null, password = null} = {}) {
  const {SpendableKeyDetails} = require('verus-typescript-primitives');
  const {entropyToMnemonic} = require('bip39');
  const {deriveKeyPair} = require('../../utils/keys');
  const {CoinDirectory} = require('../../utils/CoinData/CoinDirectory');
  const entropy = Buffer.from(sha('gift'), 'hex');
  const mnemonic = entropyToMnemonic(entropy.toString('hex'));
  const pair = await deriveKeyPair(mnemonic, CoinDirectory.getBasicCoinObj('VRSCTEST'), 'vrpc');
  const to = pair.addresses[0];
  if (funds) pay(to, funds);
  if (identity) register(identity, null, {primary: [to], z: Z(9).toAddressString()});
  const {buildSeedDetails} = require('../../utils/seedDetails/seedDetails');
  return {gift: await buildSeedDetails({SeedDetailsClass: SpendableKeyDetails, mnemonic, ...(password ? {password} : null)}), to};
}

// ---- The app that asks -----------------------------------------------------------------------------

// What the phone cara.valuchat@ signs for the app valuchat@. options: those of createAppAuthorizationRequest.
export async function connectRequest({phone = PHONE, key = KEYS.phone, uri = 'https://chat.example/answer', uriType = ResponseURI.TYPE_POST, expires = nowSeconds() + 3600, ...options} = {}) {
  const {createAppAuthorizationRequest} = require('verusid-ts-client');
  const request = createAppAuthorizationRequest({
    appID: VALUCHAT.iAddress,
    delegate: {identityID: phone.iAddress, systemID: TESTNET},
    requestID: toIAddress(`request${(chain.asked = (chain.asked ?? 0) + 1)}`, 'VRSCTEST'),
    createdAt: new BigNumber(nowSeconds() - 30),
    expiryTime: new BigNumber(expires),
    encryptResponseToAddress: REPLY_TO,
    isTestnet: true,
    appEncryption: false,
    ...(uri ? {responseURIs: [ResponseURI.fromUriString(uri, uriType)]} : null),
    ...options,
  });
  return signAs(request, phone, key);
}
// A sign-in that a phone of the app signs, after the app is connected. storage: it asks for the storage list.
// signatureVersion: the version of the signature data; the library leaves 0 when a requester gives none.
export async function appSignIn({phone = PHONE, key = KEYS.phone, storage = false, expires = nowSeconds() + 600, details, uri = 'https://chat.example/answer', signatureVersion = 1} = {}) {
  const {AuthenticationRequestDetails, AuthenticationRequestOrdinalVDXFObject, CompactIAddressObject, GenericRequest, VerifiableSignatureData} = require('verus-typescript-primitives');
  const requestID = CompactIAddressObject.fromAddress(toIAddress(`login${(chain.asked = (chain.asked ?? 0) + 1)}`, 'VRSCTEST'));
  const authentication = new AuthenticationRequestDetails({
    ...(storage ? {flags: AuthenticationRequestDetails.FLAG_RETURN_STORAGE_IDENTITIES} : null),
    requestID,
    expiryTime: new BigNumber(expires),
  });
  const request = new GenericRequest({
    details: [new AuthenticationRequestOrdinalVDXFObject({data: authentication}), ...(details ?? [])],
    requestID,
    createdAt: new BigNumber(nowSeconds() - 30),
    appOrDelegatorID: CompactIAddressObject.fromAddress(VALUCHAT.iAddress),
    responseURIs: [ResponseURI.fromUriString(uri, ResponseURI.TYPE_POST)],
    ...(storage ? {encryptResponseToAddress: REPLY_TO} : null),
    signature: new VerifiableSignatureData({
      version: new BigNumber(signatureVersion),
      systemID: CompactIAddressObject.fromAddress(TESTNET),
      identityID: CompactIAddressObject.fromAddress(phone.iAddress),
      isTestnet: true,
    }),
  });
  request.setIsTestnet();
  return signAs(request, phone, key);
}
export async function signAs(request, who, key) {
  const {VerusIdInterface} = require('verusid-ts-client');
  const sdk = new VerusIdInterface(TESTNET, 'https://api.verustest.net');
  request.setFlags?.();
  await sdk.signGenericRequest(request, key.toWIF(), NODE.getidentity([who.iAddress]), chain.height);
  return request;
}

// The details of an encrypted answer, opened with the key of the app (the stand-in for Sapling).
export function openAnswer(response) {
  const {DataDescriptorKey, GenericResponse} = require('verus-typescript-primitives');
  const cipher = response.details[0].data.objectdata;
  const wrapped = new VdxfUniValue();
  wrapped.fromBuffer(cipher.subarray(0, cipher.length - 16));
  const plain = new GenericResponse(response);
  plain.flags = response.flags.xor(GenericResponse.FLAG_DETAILS_ARE_ENCRYPTED);
  plain.setDetailsFromBuffer(wrapped.values[0][DataDescriptorKey.vdxfid].objectdata);
  return plain;
}
// The answer as the app reads it: its signature checked on this chain, its details opened with the app's key,
// and the whole checked against the request by the client library.
export async function readConnectAnswer(bytes, request, who) {
  const {validateAppAuthorizationResponse, VerusIdInterface} = require('verusid-ts-client');
  const {AppAuthorizationOutcome, GenericResponse} = require('verus-typescript-primitives');
  const response = new GenericResponse({details: [], requestDelegateSystemID: TESTNET});
  const buffer = Buffer.from(bytes);
  if (response.fromBuffer(buffer) !== buffer.length) throw new Error('Extra bytes in the answer');
  const valid = await new VerusIdInterface(TESTNET, 'https://api.verustest.net').verifyGenericResponse(response);
  const encrypted = response.detailsAreEncrypted();
  const plain = openAnswer(response);
  const details = validateAppAuthorizationResponse(plain, request, {identityID: who.iAddress, systemID: TESTNET, parentID: who.parent});
  return {
    valid,
    encrypted,
    version: response.signature.version.toNumber(),
    signer: response.signature.identityID.toIAddress(),
    outcome: details.outcome === AppAuthorizationOutcome.SUCCESS ? 'success' : details.outcome,
    storage: (details.storageIDs || []).map(s => s.storageID.toIAddress()),
    details: plain.details,
  };
}

// ---- Short ways for tests that start after a connection ----------------------------------------------

const agree = {confirmFees: () => true};
export async function quickConnect(request, {who = PENNY, store = null} = {}) {
  const {createAuthorizationJob} = require('../../utils/appAuthorization/jobs');
  const workflow = require('../../utils/appAuthorization/workflow');
  const job = await createAuthorizationJob(request);
  await approveSaved(job.id, who, store);
  const {status} = await workflow.reconcileAuthorizationJob(job.id);
  if (status !== 'confirmed') throw new Error(`Not connected: ${status}`);
  return job;
}
// Approves a request that the wallet has, and puts it in a block.
export async function approveSaved(jobId, who = PENNY, store = null) {
  const workflow = require('../../utils/appAuthorization/workflow');
  const review = await workflow.loadAuthorizationReview(jobId);
  await workflow.approveAuthorization(
    jobId,
    {
      selectedIdentity: {identityID: who.iAddress, systemID: TESTNET},
      delegateRevision: review.delegateRevision,
      storageBindings: store ? [{storageIdentity: store.iAddress, revocationIdentity: who.iAddress, recoveryIdentity: who.iAddress}] : [],
    },
    agree,
  );
  mine();
}
export async function disconnect(who, phone = PHONE) {
  const {removeAccess} = require('../../utils/appAuthorization/storageManagement');
  const out = await removeAccess({identityID: who.iAddress, systemID: TESTNET}, {grant: {appID: VALUCHAT.iAddress, delegateID: phone.iAddress}}, agree);
  mine();
  return out;
}
