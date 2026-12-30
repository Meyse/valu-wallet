/* eslint-env jest */
// For tests only (no app file imports it): a small world for the request sheets. Real: the request and
// response classes, the signing library, the checks, the delivery. Faked: the RPC server, the server
// that gets the answer, the keys, the profile's file. Use, at the top of a test file:
//
//   jest.mock('axios', () => require('../testKit').mockAxios);
//   jest.mock('../../../store', () => ({__esModule: true, default: require('../testKit').mockStore}));
//   jest.mock('../../../utils/auth/authBox', () => require('../testKit').mockAuthBox);
//   jest.mock('../../../utils/nativeStore/attestationDataStorage', () => require('../testKit').mockFileStore);
//   jest.mock('../../../utils/seedCrypt', () => ({decryptkey: (pw, text) => text}));
//   jest.mock('../../../actions/actions/attestations/dispatchers/attestations', () => require('../testKit').mockAttestations);
//   jest.mock('../../components/Sheet', () => require('../testKit').mockSheet);
//   (and Layout, Icon and the safe area, as __tests__/signIn.unit.test.js does)
import {ECPair, networks} from '@bitgo/utxo-lib';
import createHash from 'create-hash';
import {
  AuthenticationRequestDetails,
  AuthenticationRequestOrdinalVDXFObject,
  BigNumber,
  CompactAddressObject,
  CompactIAddressObject,
  GenericRequest,
  GenericResponse,
  RecipientConstraint,
  ResponseURI,
  toIAddress,
  VerifiableSignatureData,
} from 'verus-typescript-primitives';

export const TESTNET = 'iJhCezBExJHvtyH3fGhNnt2NhU4Ztkf2yq';
export const RPC_URL = 'https://api.verustest.net';
export const HEIGHT = 5000;
const keyOf = n => ECPair.fromPrivateKeyBuffer(Buffer.alloc(32, n), networks.verustest);
export const KEYS = {app: keyOf(1), user: keyOf(2)};
export const USER_ADDRESS = KEYS.user.getAddress();

export const idOf = (name, key, parent = TESTNET) => ({name, fqn: `${name}.VRSCTEST@`, iAddress: toIAddress(`${name}.VRSCTEST`, 'VRSCTEST'), key, parent});
// The app that asks, and three IDs with the user's key. SUB has another parent.
export const APP = idOf('kaffee', KEYS.app);
export const ALICE = idOf('alice', KEYS.user);
export const BOB = idOf('bob', KEYS.user);
export const PARENT = idOf('club', KEYS.app);
export const SUB = {name: 'member', fqn: 'member.club.VRSCTEST@', iAddress: toIAddress('member.club.VRSCTEST', 'VRSCTEST'), key: KEYS.user, parent: PARENT.iAddress};
const IDENTITIES = [APP, ALICE, BOB, PARENT, SUB];

export const world = {};
const nowSeconds = () => Math.floor(Date.now() / 1000);

export const identityResult = id => ({
  fullyqualifiedname: id.fqn,
  friendlyname: id.fqn,
  status: 'active',
  blockheight: 10,
  txid: createHash('sha256').update(id.iAddress).digest('hex'),
  vout: 0,
  identity: {
    version: 3,
    flags: 0,
    // also: a second key that can sign with it.
    primaryaddresses: [id.key, id.also].filter(Boolean).map(k => k.getAddress()),
    minimumsignatures: 1,
    name: id.name,
    identityaddress: id.iAddress,
    parent: id.parent,
    systemid: TESTNET,
    contentmap: {},
    contentmultimap: {},
    revocationauthority: id.iAddress,
    recoveryauthority: id.iAddress,
    timelock: 0,
  },
});

// getidentitycontent, as the node: the name of an ID under a namespace comes without the chain, and there is no friendlyname.
export const contentNamed = ({friendlyname, ...result}) => ({...result, fullyqualifiedname: result.fullyqualifiedname.replace(/(\..+)\.VRSCTEST@$/, '$1@')});

const RPC = {
  getidentity: ([name]) => {
    const id = [...IDENTITIES, ...world.chain].find(i => i.iAddress === name || i.fqn === name);
    if (!id) throw new Error('Identity not found');
    return identityResult(id);
  },
  getinfo: () => ({chainid: TESTNET, longestchain: HEIGHT, blocks: HEIGHT, name: 'VRSCTEST'}),
  getblock: () => ({time: nowSeconds() - 60, height: HEIGHT, hash: '0b'.repeat(32), confirmations: 1}),
};
world.identity = RPC.getidentity;
// world.node: more methods for one test, or others in place of these ({method: params => result}).
async function answerOf(body) {
  world.rpc.push(body.method);
  await world.rpcHold?.(body);
  try {
    const method = world.node?.[body.method] ?? RPC[body.method];
    if (!method) throw new Error(`No fake for ${body.method}`);
    return {id: body.id, result: await method(body.params ?? []), error: null};
  } catch (e) {
    // A reply that was lost on the way.
    if (e.isAxiosError) throw e;
    return {id: body.id, result: null, error: {code: e.code ?? -5, message: e.message}};
  }
}
// One call, or a group of calls in one message.
async function rpc(url, body) {
  if (world.offline) throw Object.assign(new Error('Network Error'), {isAxiosError: true, code: 'ERR_NETWORK'});
  return {status: 200, data: Array.isArray(body) ? await Promise.all(body.map(answerOf)) : await answerOf(body)};
}
// An instance of axios is a function with properties.
const instanceOf = defaults => Object.assign(() => {}, {defaults, post: (url, body) => rpc(url, body), interceptors: {request: {use: () => {}}, response: {use: () => {}}}});
const axios = {
  create: (config = {}) => instanceOf({...config}),
  isAxiosError: e => e?.isAxiosError === true,
  get: async url => ({status: 200, data: await world.onGet?.(url)}),
  // The server that gets the answer.
  post: async (url, body, options) => {
    if (url.startsWith(RPC_URL)) return rpc(url, body);
    // A signed answer is bytes; an older login and an order for a new ID are objects.
    world.posts.push({url, body: body instanceof Uint8Array ? Buffer.from(body) : body, options});
    const data = await world.onPost?.(world.posts.length, {url, body});
    return {status: 200, data: data ?? {}};
  },
};
export const mockAxios = {__esModule: true, default: axios, ...axios};

let state;
const subscribers = new Set();
const setState = next => {
  state = next;
  subscribers.forEach(l => l());
};
export const patchAuth = patch => setState({...state, authentication: {...state.authentication, ...patch}});
export const patchState = patch => setState({...state, ...patch});
export const patchDeeplink = patch => setState({...state, deeplink: {...state.deeplink, ...patch}});
export const mockStore = {
  getState: () => state,
  subscribe: l => {
    subscribers.add(l);
    return () => subscribers.delete(l);
  },
  dispatch: action => {
    if (action?.type === 'ADD_VRPC_ENDPOINT') {
      const {endpointId, endpoint} = action.payload;
      setState({...state, channelStore_vrpc: {vrpcEndpoints: {...state.channelStore_vrpc.vrpcEndpoints, [endpointId]: endpoint}}});
    }
    world.actions.push(action);
    world.onDispatch?.(action);
    return action;
  },
};

export const mockAuthBox = {
  requestPrivKey: async () => KEYS.user.toWIF(),
  requestPassword: async () => 'pw',
  requestServiceStoredData: async () => ({linked_ids: {VRSCTEST: Object.fromEntries(world.linked.map(i => [i.iAddress, i.fqn]))}}),
};
export const mockFileStore = {
  loadAttestationData: async () => world.file,
};
export const mockAttestations = {
  updateAttestationTypeForUser: async (accountHash, type, build) => {
    if (world.fileFails) throw new Error('unreadable');
    world.onFile?.();
    const entry = (world.file[accountHash] = world.file[accountHash] ?? {});
    entry[type] = JSON.stringify(build(entry[type] ? JSON.parse(entry[type]) : {}));
    return entry[type];
  },
};

const account = (accountHash, testnet = true) => ({
  id: accountHash,
  accountHash,
  testnetOverrides: testnet ? {VRSC: 'VRSCTEST'} : {},
  keys: {VRSCTEST: {vrpc: {encryptedPrivKey: 'x', pubKey: KEYS.user.getPublicKeyBuffer().toString('hex'), addresses: [KEYS.user.getAddress()]}}},
});
export const accountOf = account;

// world.chain: more IDs on the fake chain (idOf), for example one that a requester made meanwhile.
// A new world: signed in on a testnet profile with ALICE. Returns the scope of the profile's session, as
// Home binds it (bindKeptRequests).
export function resetWorld({linked = [ALICE]} = {}) {
  Object.assign(world, {rpc: [], posts: [], actions: [], linked, file: {}, offline: false, fileFails: false, onPost: null, onGet: null, onFile: null, rpcHold: null, onDispatch: null, chain: [], node: null});
  setState({
    authentication: {signedIn: true, activeAccount: account('A'), accounts: [account('A')], sessionEpoch: 1},
    deeplink: {id: null, data: null, url: null, parsingUrl: false, requestId: 1, passthrough: null},
    channelStore_vrpc: {vrpcEndpoints: state?.channelStore_vrpc?.vrpcEndpoints ?? {}},
    settings: {generalWalletSettings: {}},
    coins: {activeCoinList: [], activeCoinsForUser: []},
    services: {stored: {}},
    attestation: {},
  });
  return {accountHash: 'A', sessionEpoch: 1, getState: () => state};
}

export const signInDetail = ({expires = nowSeconds() + 600, constraints, requestID = 'login', returnStorage = false} = {}) =>
  new AuthenticationRequestOrdinalVDXFObject({
    data: new AuthenticationRequestDetails({
      ...(returnStorage ? {flags: AuthenticationRequestDetails.FLAG_RETURN_STORAGE_IDENTITIES} : null),
      ...(requestID ? {requestID: CompactIAddressObject.fromFQN(`${requestID}@`, 'VRSCTEST')} : null),
      ...(expires ? {expiryTime: new BigNumber(expires)} : null),
      ...(constraints ? {recipientConstraints: constraints.map(([type, id]) => new RecipientConstraint({type, identity: CompactIAddressObject.fromIAddress(id)}))} : null),
    }),
  });

// A request signed by the app's ID on the fake chain, as a wallet link.
export async function signedRequest({details = [signInDetail()], uri = 'https://kaffee.example/answer', uriType = ResponseURI.TYPE_POST, signer = APP, testnet = true, ...extra} = {}) {
  const {VerusIdInterface} = require('verusid-ts-client');
  const request = new GenericRequest({
    details,
    createdAt: new BigNumber(nowSeconds() - 30),
    ...(uri ? {responseURIs: [ResponseURI.fromUriString(uri, uriType)]} : null),
    signature: new VerifiableSignatureData({
      systemID: CompactAddressObject.fromIAddress(TESTNET),
      identityID: CompactAddressObject.fromIAddress(signer.iAddress),
    }),
    ...extra,
  });
  if (testnet) request.setIsTestnet();
  request.setFlags();
  const sdk = new VerusIdInterface(TESTNET, RPC_URL);
  await sdk.signGenericRequest(request, signer.key.toWIF(), identityResult(signer), HEIGHT);
  return request;
}
export const hexOf = request => request.toBuffer().toString('hex');

// The answer of a POST, as the requester reads it: parsed, and its signature checked on the fake chain.
export async function readAnswer(bytes) {
  const {VerusIdInterface} = require('verusid-ts-client');
  const response = new GenericResponse();
  response.fromBuffer(Buffer.from(bytes), 0);
  const valid = await new VerusIdInterface(TESTNET, RPC_URL).verifyGenericResponse(response);
  return {response, valid, signer: response.signature.identityID.toIAddress()};
}

// ---- The sheet on the screen ----------------------------------------------------------------------

// The confirm and result sheets: their title, body and buttons.
export const mockSheet = ({visible, title, body, children, buttons = [], testID}) => {
  const React = require('react');
  const {View} = require('react-native');
  const ValuButton = require('../components/ValuButton').default;
  return visible ? React.createElement(View, {testID, title, body}, children, ...buttons.map(b => React.createElement(ValuButton, {key: b.testID, ...b}))) : null;
};

const renderer = () => require('react-test-renderer');
// A sheet that is not open is no match.
export const find = (tree, id) => tree.root.findAll(n => n.props.testID === id && n.props.visible !== false && typeof n.type !== 'string')[0];
export const textOf = tree => JSON.stringify(tree.toJSON());
// The page with a problem ({title, text}), or undefined.
export const problemIn = tree => tree.root.findAllByType(require('./parts').ProblemState)[0]?.props;
export const press = (tree, id) => renderer().act(async () => { find(tree, id).props.onPress(); });
// Waits until `check` holds (at most ms).
export async function until(check, ms = 8000) {
  const end = global.performance.now() + ms;
  while (!check()) {
    if (global.performance.now() > end) throw new Error('It did not happen.');
    await renderer().act(async () => { await new Promise(r => setTimeout(r, 5)); });
  }
}
// Loads the sheet before the first test of a file: on a busy machine that alone can take longer than the 5 s
// that jest gives one test.
beforeAll(() => {
  require('./RequestSheet');
}, 60000);
const trees = [];
// Opens the request sheet and waits for the end of its checks. leave(): the user leaves (X, a swipe).
export async function openSheet(hex, params = {}) {
  const React = require('react');
  const {Provider} = require('react-redux');
  const RequestSheet = require('./RequestSheet').default;
  const listeners = {};
  const navigation = {goBack: jest.fn(), setOptions: jest.fn(), addListener: (name, fn) => { listeners[name] = fn; return () => {}; }};
  let tree;
  await renderer().act(async () => {
    tree = renderer().create(React.createElement(Provider, {store: mockStore}, React.createElement(RequestSheet, {navigation, route: {params: {requestHex: hex, ...params}}})));
  });
  trees.push(tree);
  await until(() => !find(tree, 'request-loading'));
  return {tree, navigation, leave: () => renderer().act(async () => listeners.beforeRemove?.({}))};
}
export const closeSheets = () => renderer().act(async () => trees.splice(0).forEach(t => t.unmount()));
