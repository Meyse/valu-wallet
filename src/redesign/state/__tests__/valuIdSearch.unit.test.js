// Getting the Valu ID back after a restore (Max, 2026-12-18, direction B): the chain search of a
// restored or recovered profile's free Valu IDs (state/valuIdSearch.js). The address index and the
// identity reads are mocked at the RPC boundary; discoverLinkableIdentities, the claim's rule
// (idRegistration), the derived address (freeIdAddress) and the ID record are real.
let mockState;
const mockGetIdentitiesWithAddress = jest.fn();
const mockGetInfo = jest.fn();
const mockGetParent = jest.fn();
const mockReadStored = jest.fn();
const mockLinkVerusId = jest.fn();

jest.mock('@react-navigation/native', () => {
  const {useEffect} = jest.requireActual('react');
  return {useFocusEffect: effect => useEffect(effect, [effect])};
});
jest.mock('../../../store', () => ({__esModule: true, default: {getState: () => mockState, dispatch: () => {}}}));
jest.mock('../../../utils/vrpc/vrpcInterface', () => ({
  __esModule: true,
  default: {
    getEndpoint: jest.fn(() => ({
      getIdentitiesWithAddress: (...a) => mockGetIdentitiesWithAddress(...a),
      getInfo: (...a) => mockGetInfo(...a),
      getIdentityHistory: jest.fn(() => Promise.reject(new Error('not in these tests'))),
    })),
  },
}));
jest.mock('../../../utils/CoinData/CoinDirectory', () => ({
  CoinDirectory: {findCoinObj: chain => (chain === 'VRSCTEST' ? mockTestCoin : mockMainCoin)},
}));
jest.mock('../../../utils/api/channels/verusid/requests/getIdentity', () => ({getIdentity: (...a) => mockGetParent(...a)}));
jest.mock('../../../utils/auth/authBox', () => ({requestServiceStoredData: (...a) => mockReadStored(...a)}));
jest.mock('../../../actions/actions/services/dispatchers/verusid/verusid', () => ({linkVerusId: (...a) => mockLinkVerusId(...a), deleteProvisionedIds: jest.fn()}));
jest.mock('../../../actions/actions/channels/verusid/dispatchers/VerusidWalletReduxManager', () => ({updatePendingVerusIds: jest.fn(), updateVerusIdWallet: jest.fn()}));
jest.mock('../../../actions/actions/notifications/dispatchers/notifications', () => ({dispatchRemoveNotification: jest.fn()}));
// The Valu server (ValuApi): the status read of the signed-in wallet's account, on the network of the
// open profile (ValuApi networkContext). Default: no ID and no request (provisioning null).
const mockAttestationStatus = jest.fn();
// Whether the open profile has a Valu session now (a read that needs no new sign-in).
const mockHasSession = jest.fn();
let mockValuNetwork = null;
jest.mock('../../../utils/services/ValuProvider', () => ({
  checkAttestationStatus: (...a) => mockAttestationStatus(...a),
  hasSession: (...a) => mockHasSession(...a),
  get network() {
    if (mockValuNetwork) return mockValuNetwork;
    return Object.keys(mockState?.authentication?.activeAccount?.testnetOverrides ?? {}).length > 0 ? 'VRSCTEST' : 'VRSC';
  },
}));
jest.mock('../../../utils/api/channels/verusid/callCreators', () => ({getIdentity: jest.fn(() => Promise.reject(new Error('use deps.getIdentity')))}));

const mockTestCoin = {id: 'VRSCTEST', system_id: 'iJhCezBExJHvtyH3fGhNnt2NhU4Ztkf2yq', currency_id: 'iJhCezBExJHvtyH3fGhNnt2NhU4Ztkf2yq', testnet: true};
const mockMainCoin = {id: 'VRSC', system_id: 'i5w5MuNik5NtLcYmNzcvaoixooEebB6MGV', currency_id: 'i5w5MuNik5NtLcYmNzcvaoixooEebB6MGV'};

import React from 'react';
import TestRenderer, {act} from 'react-test-renderer';
import {Provider} from 'react-redux';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {R_ADDR_VERSION, toBase58Check} from 'verus-typescript-primitives';
import {FREE_ID, freeIdAddress} from '../../credentials/freeValuId';
import {
  SEARCH,
  SERVER,
  SERVER_LIMIT_MS,
  OFFER_CHECK_FRESH_MS,
  OFFER_CHECK_WAIT_MS,
  MAKING_WINDOW_MS,
  RECHECK_GAP_MS,
  SEARCH_GAP_MS,
  SEARCH_LIMIT_MS,
  chooseValuId,
  findProfileValuIds,
  idFoundBeforeClaim,
  readySheetValuId,
  askServerForValuId,
  homeAnswer,
  resetValuIdSearch,
  runValuIdSearch,
  searchBeforeOffer,
  searchDue,
  useValuIdSearch,
  valuIdSearchOf,
} from '../valuIdSearch';
import {clearProfileLook, readProfileLook, readValuId, resetProfileLookCache, setValuIdOffer, writeValuId} from '../profileLook';
import {recordWalletMade} from '../welcomeState';
import {startValuIdClaim} from '../valuIdClaim';
import {homeValuIdRow, valuIdSearchRow} from '../../credentials/valuIdRow';

const WALLET = toBase58Check(Buffer.alloc(20, 1), R_ADDR_VERSION);
const OTHER_KEY = toBase58Check(Buffer.alloc(20, 3), R_ADDR_VERSION);
const OTHER_WALLET = toBase58Check(Buffer.alloc(20, 7), R_ADDR_VERSION);
const SYSTEM = mockTestCoin.system_id;
const PARENT = FREE_ID.parents.VRSCTEST;
const HASH = 'ab12cd34ef56';
const HASH_B = '99ff88ee77dd';

const account = (hash = HASH, {network = 'VRSCTEST', address = WALLET} = {}) => ({
  id: `Profile ${hash}`,
  accountHash: hash,
  testnetOverrides: network === 'VRSCTEST' ? {VRSC: 'VRSCTEST'} : {},
  keys: {[network]: {vrpc: {addresses: [address]}}},
});
const stateFor = (acc = account(), epoch = 1) => ({
  authentication: {activeAccount: acc, sessionEpoch: epoch, signedIn: true},
  coins: {activeCoinsForUser: [mockTestCoin, mockMainCoin], activeCoinList: []},
});
const getState = () => mockState;

// A free Valu ID of the profile, as the address index lists it.
const freeId = (label, extra = {}) => ({
  version: 3,
  identityaddress: freeIdAddress(label, 'VRSCTEST'),
  name: label,
  parent: PARENT,
  systemid: SYSTEM,
  primaryaddresses: [WALLET],
  minimumsignatures: 1,
  flags: 0,
  timelock: 0,
  txout: {txid: '11'.repeat(32), voutnum: 0},
  ...extra,
});
// The chain: the address index list, and getidentity per address (status, block height).
let listed = [];
let chain = new Map();
const onChain = (def, {status = 'active', blockheight = 1000} = {}) => chain.set(def.identityaddress, {def, status, blockheight});
const getIdentity = jest.fn(async (systemId, address) => {
  const entry = chain.get(address);
  if (!entry) return {error: {code: -5, message: 'Identity not found'}};
  return {result: {identity: entry.def, status: entry.status, blockheight: entry.blockheight, txid: 'aa', vout: 0}};
});
const history = new Map();
const identityHistory = jest.fn(async (systemId, address) => {
  if (!history.has(address)) throw new Error('no history');
  return {result: {history: [{height: history.get(address), identity: {identityaddress: address}}]}};
});
const finish = {readService: async () => ({}), deletePending: jest.fn(), updatePending: jest.fn(), refreshWallet: jest.fn()};
const deps = extra => ({getIdentity, identityHistory, findCoin: () => mockTestCoin, readWelcome: async () => welcome, ...finish, ...extra});
let welcome = {kind: 'restored', at: 1};
// A reply of the server's status read (checkAttestationStatus): the provisioning job and linked.
const serverSays = (provisioning, linked = false) => ({reply: {success: true, data: {identity: {provisioning, linked}}}, request: 'signed'});
const NOW = 1_800_000_000_000;

beforeEach(async () => {
  await AsyncStorage.clear();
  resetProfileLookCache();
  resetValuIdSearch();
  jest.clearAllMocks();
  mockState = stateFor();
  welcome = {kind: 'restored', at: 1};
  listed = [];
  chain = new Map();
  history.clear();
  mockGetInfo.mockImplementation(async () => ({result: {chainid: SYSTEM, blocks: 5000}}));
  mockGetIdentitiesWithAddress.mockImplementation(async () => ({result: listed}));
  mockGetParent.mockImplementation(async (systemId, address) =>
    address === PARENT ? {result: {identity: {identityaddress: PARENT}, fullyqualifiedname: 'ValuID.VRSCTEST@'}} : {error: {message: 'unknown parent'}},
  );
  mockReadStored.mockResolvedValue({linked_ids: {}});
  mockLinkVerusId.mockResolvedValue(undefined);
  mockAttestationStatus.mockImplementation(async () => serverSays(null));
  mockHasSession.mockReturnValue(false);
  mockValuNetwork = null;
});

const list = (...defs) => {
  listed = defs;
  defs.forEach(def => onChain(def, chainOpts.get(def.identityaddress)));
};
const chainOpts = new Map();

describe('findProfileValuIds: the result classes', () => {
  it('one: the profile\'s free Valu ID (active, ValuID@ of the network, its key the only primary, one signature)', async () => {
    list(freeId('bob_4821'));
    const {result, ids} = await findProfileValuIds({getState}, deps());
    expect(result).toBe(SEARCH.ONE);
    expect(ids).toEqual([{fqn: 'bob_4821.valuid@', label: 'bob_4821', identityAddress: freeIdAddress('bob_4821', 'VRSCTEST'), network: 'VRSCTEST', height: 1000}]);
    expect(mockGetIdentitiesWithAddress).toHaveBeenCalledWith({address: WALLET, unspent: true});
  });

  it('several: newest first by registration height (getidentityhistory), else the current block height', async () => {
    const a = freeId('alpha_1111');
    const b = freeId('beta_2222');
    const c = freeId('gamma_3333');
    listed = [a, b, c];
    onChain(a, {blockheight: 9000}); // updated later; registered first
    onChain(b, {blockheight: 3000});
    onChain(c, {blockheight: 4000});
    history.set(a.identityaddress, 1000);
    history.set(b.identityaddress, 3000);
    // c: no history read: its block height counts (4000).
    const {result, ids} = await findProfileValuIds({getState}, deps());
    expect(result).toBe(SEARCH.SEVERAL);
    expect(ids.map(i => [i.label, i.height])).toEqual([
      ['gamma_3333', 4000],
      ['beta_2222', 3000],
      ['alpha_1111', 1000],
    ]);
  });

  it('none: only when the chain answered with an empty list', async () => {
    list();
    expect(await findProfileValuIds({getState}, deps())).toEqual({result: SEARCH.NONE, ids: []});
  });

  it('none: a list with no matching ID; ignored are another parent, an extra primary address, revoked, locked, two signatures', async () => {
    const otherParent = {...freeId('root_1111'), identityaddress: require('verus-typescript-primitives').toIAddress('root_1111.VRSCTEST@'), parent: SYSTEM};
    const extraPrimary = freeId('extra_2222', {primaryaddresses: [WALLET, OTHER_KEY]});
    const revoked = freeId('revoked_3333', {flags: 0x8000});
    const locked = freeId('locked_4444', {flags: 2});
    const timelocked = freeId('timelock_5555', {timelock: 6000});
    const twoSigs = freeId('twosig_6666', {primaryaddresses: [WALLET, OTHER_KEY], minimumsignatures: 2});
    list(otherParent, extraPrimary, revoked, locked, timelocked, twoSigs);
    // The chain says revoked too (the index can lag).
    chain.get(revoked.identityaddress).status = 'revoked';
    expect(await findProfileValuIds({getState}, deps())).toEqual({result: SEARCH.NONE, ids: []});
  });

  it('a revoked ID that the index still lists as plain: the chain read (status revoked) leaves it out', async () => {
    const id = freeId('late_7777');
    list(id);
    chain.get(id.identityaddress).status = 'revoked';
    expect((await findProfileValuIds({getState}, deps())).result).toBe(SEARCH.NONE);
  });

  it('a matching ID next to one that does not: one', async () => {
    list(freeId('good_1234'), freeId('extra_2222', {primaryaddresses: [WALLET, OTHER_KEY]}));
    const {result, ids} = await findProfileValuIds({getState}, deps());
    expect(result).toBe(SEARCH.ONE);
    expect(ids[0].label).toBe('good_1234');
  });

  it.each([
    ['the address index fails', () => mockGetIdentitiesWithAddress.mockResolvedValue({error: {code: -1, message: 'timeout'}})],
    ['the server is offline', () => mockGetIdentitiesWithAddress.mockRejectedValue(new Error('Network Error'))],
    ['getinfo fails', () => mockGetInfo.mockRejectedValue(new Error('offline'))],
    ['the server is on another network', () => mockGetInfo.mockResolvedValue({result: {chainid: mockMainCoin.system_id, blocks: 5000}})],
    ['the list is no list', () => mockGetIdentitiesWithAddress.mockResolvedValue({result: {}})],
  ])('unknown, never none: %s', async (_, fail) => {
    list(freeId('bob_4821'));
    fail();
    expect(await findProfileValuIds({getState}, deps())).toEqual({result: SEARCH.UNKNOWN, ids: []});
  });

  it('unknown when the identity read of a candidate does not answer and no other was verified; a verified one is kept (last review)', async () => {
    list(freeId('ann_5555'), freeId('bob_4821'));
    const flaky = jest.fn(async (systemId, address) => (address === freeIdAddress('ann_5555', 'VRSCTEST') ? {error: {code: -1, message: 'timeout'}} : getIdentity(systemId, address)));
    expect(await findProfileValuIds({getState}, deps({getIdentity: flaky}))).toMatchObject({result: SEARCH.ONE, ids: [expect.objectContaining({label: 'bob_4821'})]});
    list(freeId('ann_5555'));
    expect((await findProfileValuIds({getState}, deps({getIdentity: flaky}))).result).toBe(SEARCH.UNKNOWN);
  });

  it('wrong network: a mainnet profile never takes a VRSCTEST ValuID (another derived address)', async () => {
    mockState = stateFor(account(HASH, {network: 'VRSC'}));
    mockGetInfo.mockResolvedValue({result: {chainid: mockMainCoin.system_id, blocks: 5000}});
    list(freeId('bob_4821'));
    expect((await findProfileValuIds({getState}, deps({findCoin: () => mockMainCoin}))).result).toBe(SEARCH.NONE);
  });
});

describe('runValuIdSearch: what each answer does', () => {
  it('one found: the record is written as registered + linked (found), the link uses the claim\'s link step; Home says "Valu ID found"', async () => {
    list(freeId('bob_4821'));
    expect(await runValuIdSearch({getState, now: () => NOW}, {reason: 'restore'}, deps())).toBe(SEARCH.ONE);
    const id = await readValuId(HASH);
    expect(id).toMatchObject({fqn: 'bob_4821.valuid@', label: 'bob_4821', identityAddress: freeIdAddress('bob_4821', 'VRSCTEST'), network: 'VRSCTEST', status: 'registered', linked: true, cleanup: false, found: true, readyAt: NOW, seen: false});
    expect(mockLinkVerusId).toHaveBeenCalledWith(freeIdAddress('bob_4821', 'VRSCTEST'), 'bob_4821.valuid@', 'VRSCTEST', {sessionScope: expect.objectContaining({accountHash: HASH, sessionEpoch: 1})});
    const look = await readProfileLook(HASH);
    expect(homeValuIdRow(look, NOW, null, valuIdSearchOf(HASH))).toMatchObject({title: 'Valu ID found', line: 'bob_4821.valuid@', state: 'ready'});
    // The ready sheet rule.
    expect(readySheetValuId(valuIdSearchOf(HASH), look.valuId)).toBe('bob_4821.valuid@');
  });

  it('one found, the link fails: the record stays registered and not linked (the chain re-check links it later)', async () => {
    list(freeId('bob_4821'));
    mockLinkVerusId.mockRejectedValue(new Error('storage'));
    expect(await runValuIdSearch({getState, now: () => NOW}, {}, deps())).toBe(SEARCH.ONE);
    expect(await readValuId(HASH)).toMatchObject({status: 'registered', linked: false, found: true});
  });

  it('several: no record, no link; Home offers the pick list; "Use this ID" writes and links the chosen one', async () => {
    const a = freeId('alpha_1111');
    const b = freeId('beta_2222');
    listed = [a, b];
    onChain(a, {blockheight: 100});
    onChain(b, {blockheight: 200});
    expect(await runValuIdSearch({getState, now: () => NOW}, {}, deps())).toBe(SEARCH.SEVERAL);
    expect(await readValuId(HASH)).toBeNull();
    expect(mockLinkVerusId).not.toHaveBeenCalled();
    const search = valuIdSearchOf(HASH);
    expect(search.ids.map(i => i.label)).toEqual(['beta_2222', 'alpha_1111']);
    expect(homeValuIdRow(null, NOW, null, search)).toMatchObject({title: 'Choose your Valu ID', line: 'We found 2. A profile uses one.'});
    expect(readySheetValuId(search, null)).toBeNull();
    // The older one is picked.
    expect(await chooseValuId({getState, now: () => NOW + 5}, a.identityaddress, deps())).toBe(SEARCH.ONE);
    expect(await readValuId(HASH)).toMatchObject({label: 'alpha_1111', status: 'registered', linked: true, found: true, readyAt: NOW + 5});
    expect(mockLinkVerusId).toHaveBeenCalledTimes(1);
    expect(mockLinkVerusId).toHaveBeenCalledWith(a.identityaddress, 'alpha_1111.valuid@', 'VRSCTEST', expect.anything());
  });

  it('"Use this ID" on an ID that no longer passes on the chain: nothing is linked, a new search runs', async () => {
    const a = freeId('alpha_1111');
    const b = freeId('beta_2222');
    list(a, b);
    await runValuIdSearch({getState}, {}, deps());
    chain.get(a.identityaddress).def = {...a, primaryaddresses: [OTHER_KEY]};
    expect(await chooseValuId({getState}, a.identityaddress, deps())).toBeNull();
    expect(mockLinkVerusId).not.toHaveBeenCalledWith(a.identityaddress, expect.anything(), expect.anything(), expect.anything());
    // The new search: only b passes now, so it is the one found.
    await new Promise(r => setTimeout(r, 20));
    expect(await readValuId(HASH)).toMatchObject({identityAddress: b.identityaddress, found: true, linked: true});
    expect(mockLinkVerusId).toHaveBeenCalledTimes(1);
  });

  it('"Use this ID" on an ID locked since the search (flags): not linked', async () => {
    const a = freeId('alpha_1111');
    const b = freeId('beta_2222');
    list(a, b);
    await runValuIdSearch({getState}, {}, deps());
    chain.get(a.identityaddress).def = {...a, flags: 2};
    chain.get(b.identityaddress).def = {...b, flags: 2};
    expect(await chooseValuId({getState}, a.identityaddress, deps())).toBeNull();
    await new Promise(r => setTimeout(r, 20));
    expect(mockLinkVerusId).not.toHaveBeenCalled();
    expect(await readValuId(HASH)).toBeNull();
  });

  it('"Use this ID" offline: the pick list stays (creation closed); "Try again" searches again, also after a quiet search', async () => {
    await setValuIdOffer(HASH, {from: 'search'});
    const a = freeId('alpha_1111');
    const b = freeId('beta_2222');
    list(a, b);
    expect(await runValuIdSearch({getState}, {reason: 'start'}, deps())).toBe(SEARCH.SEVERAL);
    const offline = jest.fn(async () => ({error: {code: -1, message: 'timeout'}}));
    expect(await chooseValuId({getState}, a.identityaddress, deps({getIdentity: offline}))).toBe(SEARCH.UNKNOWN);
    expect(homeValuIdRow(await readProfileLook(HASH), NOW, null, valuIdSearchOf(HASH))).toMatchObject({title: 'Choose your Valu ID'});
    expect(await searchBeforeOffer({getState}, deps({getIdentity: offline}))).toBe('found');
    expect(idFoundBeforeClaim({getState})).toBe(true);
    mockGetIdentitiesWithAddress.mockClear();
    expect(await runValuIdSearch({getState}, {reason: 'retry'}, deps())).toBe(SEARCH.SEVERAL);
    expect(mockGetIdentitiesWithAddress).toHaveBeenCalledTimes(1);
  });

  it('none: the offer of Skip is set (from the search); Home shows "Create your Valu ID"', async () => {
    list();
    expect(await runValuIdSearch({getState, now: () => NOW}, {}, deps())).toBe(SEARCH.NONE);
    const look = await readProfileLook(HASH);
    expect(look).toMatchObject({idOffer: true, idOfferFrom: 'search', valuId: null});
    expect(homeValuIdRow(look, NOW, null, valuIdSearchOf(HASH))).toMatchObject({state: 'offer', title: 'Create your Valu ID', line: 'Free. No more passwords.'});
  });

  it('none, then: not again within the gap; once more (silently) at the next app start, which can still find the ID', async () => {
    list();
    await runValuIdSearch({getState, now: () => NOW}, {}, deps());
    mockGetIdentitiesWithAddress.mockClear();
    // A Home focus within RECHECK_GAP_MS of the last search: no search (the quiet re-search has a gap).
    expect(await runValuIdSearch({getState, now: () => NOW + RECHECK_GAP_MS - 1}, {reason: 'focus'}, deps())).toBe(SEARCH.NONE);
    expect(mockGetIdentitiesWithAddress).not.toHaveBeenCalled();
    // The next app start: one quiet search. While it runs Home keeps the offer row.
    resetValuIdSearch();
    resetProfileLookCache();
    let release;
    mockGetIdentitiesWithAddress.mockImplementationOnce(() => new Promise(r => (release = () => r({result: [freeId('late_9999')]}))));
    onChain(freeId('late_9999'));
    const run = runValuIdSearch({getState, now: () => NOW}, {reason: 'start'}, deps());
    await new Promise(r => setTimeout(r, 20));
    expect(valuIdSearchOf(HASH)).toMatchObject({status: SEARCH.SEARCHING, quiet: true});
    expect(valuIdSearchRow(valuIdSearchOf(HASH))).toBeUndefined();
    expect(homeValuIdRow(await readProfileLook(HASH), NOW, null, valuIdSearchOf(HASH)).title).toBe('Create your Valu ID');
    release();
    expect(await run).toBe(SEARCH.ONE);
    expect(await readValuId(HASH)).toMatchObject({label: 'late_9999', found: true});
    // Only once per app start.
    resetValuIdSearch();
    await writeValuId(HASH, null);
    mockGetIdentitiesWithAddress.mockClear();
    await runValuIdSearch({getState}, {reason: 'start'}, deps());
    expect(mockGetIdentitiesWithAddress).toHaveBeenCalledTimes(1);
    await runValuIdSearch({getState}, {reason: 'start'}, deps());
    expect(mockGetIdentitiesWithAddress).toHaveBeenCalledTimes(1);
  });

  it('unknown: no offer, no record; Home says "Waiting for a connection."', async () => {
    mockGetIdentitiesWithAddress.mockRejectedValue(new Error('Network Error'));
    expect(await runValuIdSearch({getState, now: () => NOW}, {}, deps())).toBe(SEARCH.UNKNOWN);
    expect(await readValuId(HASH)).toBeNull();
    expect((await readProfileLook(HASH))?.idOffer ?? false).toBe(false);
    expect(homeValuIdRow(null, NOW, null, valuIdSearchOf(HASH))).toMatchObject({title: 'Looking for your Valu ID', line: 'Waiting for a connection.'});
  });

  it('retry timing (injected clock): a focus searches again only SEARCH_GAP_MS after the last search; the connection and "Try again" at once', async () => {
    let t = NOW;
    const now = () => t;
    mockGetIdentitiesWithAddress.mockRejectedValue(new Error('offline'));
    await runValuIdSearch({getState, now}, {reason: 'start'}, deps());
    expect(mockGetIdentitiesWithAddress).toHaveBeenCalledTimes(1);
    t = NOW + SEARCH_GAP_MS - 1;
    await runValuIdSearch({getState, now}, {reason: 'focus'}, deps());
    expect(mockGetIdentitiesWithAddress).toHaveBeenCalledTimes(1);
    t = NOW + SEARCH_GAP_MS;
    await runValuIdSearch({getState, now}, {reason: 'focus'}, deps());
    expect(mockGetIdentitiesWithAddress).toHaveBeenCalledTimes(2);
    t += 1000;
    await runValuIdSearch({getState, now}, {reason: 'online'}, deps());
    expect(mockGetIdentitiesWithAddress).toHaveBeenCalledTimes(3);
    t += 1000;
    await runValuIdSearch({getState, now}, {reason: 'retry'}, deps());
    expect(mockGetIdentitiesWithAddress).toHaveBeenCalledTimes(4);
    // Answered: no more searches in this app run.
    mockGetIdentitiesWithAddress.mockImplementation(async () => ({result: []}));
    await runValuIdSearch({getState, now}, {reason: 'retry'}, deps());
    t += SEARCH_GAP_MS * 2;
    await runValuIdSearch({getState, now}, {reason: 'focus'}, deps());
    expect(mockGetIdentitiesWithAddress).toHaveBeenCalledTimes(5);
    expect(searchDue(null, 'focus', t)).toBe(true);
    expect(searchDue({status: SEARCH.SEVERAL, at: 0}, 'retry', t)).toBe(false);
  });

  it('one search at a time per profile: a second caller gets the running one', async () => {
    list(freeId('bob_4821'));
    const [a, b] = await Promise.all([runValuIdSearch({getState}, {}, deps()), runValuIdSearch({getState}, {}, deps())]);
    expect([a, b]).toEqual([SEARCH.ONE, SEARCH.ONE]);
    expect(mockGetIdentitiesWithAddress).toHaveBeenCalledTimes(1);
    expect(mockLinkVerusId).toHaveBeenCalledTimes(1);
  });
});

describe('never the wrong profile, never against the new-user claim', () => {
  it('an answer belongs to its wallet: a removed profile\'s name used again for another wallet does not inherit it', async () => {
    const a = freeId('alpha_1111');
    const b = freeId('beta_2222');
    list(a, b);
    expect(await runValuIdSearch({getState}, {}, deps())).toBe(SEARCH.SEVERAL);
    // Same hash (same name), another wallet: the old answer is not shown and a new search runs.
    mockState = stateFor(account(HASH, {address: OTHER_WALLET}), 2);
    const wallet = `VRSCTEST|${OTHER_WALLET}`;
    expect(valuIdSearchOf(HASH, wallet)).toBeNull();
    expect(await chooseValuId({getState}, a.identityaddress, deps())).toBeNull();
    listed = [];
    expect(await runValuIdSearch({getState}, {reason: 'focus'}, deps())).toBe(SEARCH.NONE);
    expect(mockGetIdentitiesWithAddress).toHaveBeenLastCalledWith({address: OTHER_WALLET, unspent: true});
    expect(mockLinkVerusId).not.toHaveBeenCalled();
  });

  it('a quiet search (after "none") that gets no answer shows "Waiting for a connection." (no Create row) and tries again on the next focus', async () => {
    await setValuIdOffer(HASH, {from: 'search'});
    let t = NOW;
    mockGetIdentitiesWithAddress.mockRejectedValue(new Error('offline'));
    expect(await runValuIdSearch({getState, now: () => t}, {reason: 'start'}, deps())).toBe(SEARCH.UNKNOWN);
    expect(homeValuIdRow(await readProfileLook(HASH), t, null, valuIdSearchOf(HASH))).toMatchObject({title: 'Looking for your Valu ID', line: 'Waiting for a connection.'});
    t += SEARCH_GAP_MS;
    mockGetIdentitiesWithAddress.mockImplementation(async () => ({result: listed}));
    list(freeId('late_9999'));
    expect(await runValuIdSearch({getState, now: () => t}, {reason: 'focus'}, deps())).toBe(SEARCH.ONE);
    expect(await readValuId(HASH)).toMatchObject({label: 'late_9999', found: true});
  });

  it('while the found ID is linked, the claim re-check waits for it and does not link it a second time', async () => {
    const {recheckValuId} = require('../valuIdClaim');
    list(freeId('bob_4821'));
    let releaseLink;
    mockLinkVerusId.mockImplementationOnce(() => new Promise(r => (releaseLink = r)));
    const run = runValuIdSearch({getState}, {}, deps());
    await new Promise(r => setTimeout(r, 20));
    expect(await readValuId(HASH)).toMatchObject({status: 'registered', linked: false, found: true});
    const registration = jest.fn(async () => 'registered');
    const check = recheckValuId({getState}, {registration, link: mockLinkVerusId, ...finish});
    releaseLink();
    expect(await run).toBe(SEARCH.ONE);
    expect(await check).toBeNull();
    expect(registration).not.toHaveBeenCalled();
    expect(mockLinkVerusId).toHaveBeenCalledTimes(1);
    expect(await readValuId(HASH)).toMatchObject({linked: true});
  });

  it('a profile switch during the address index read: the result is dropped (no record, no link, no offer, for either profile)', async () => {
    let release;
    mockGetIdentitiesWithAddress.mockImplementation(() => new Promise(r => (release = () => r({result: [freeId('bob_4821')]}))));
    onChain(freeId('bob_4821'));
    const run = runValuIdSearch({getState}, {}, deps());
    await new Promise(r => setTimeout(r, 20));
    mockState = stateFor(account(HASH_B, {address: OTHER_WALLET}), 2);
    release();
    expect(await run).toBeNull();
    expect(await readValuId(HASH)).toBeNull();
    expect(await readValuId(HASH_B)).toBeNull();
    expect(await readProfileLook(HASH_B)).toBeNull();
    expect(mockLinkVerusId).not.toHaveBeenCalled();
    expect(valuIdSearchOf(HASH)).toBeNull();
  });

  it('a profile switch after the chain check (before the write): no write, no link', async () => {
    list(freeId('bob_4821'));
    const switching = jest.fn(async (systemId, address) => {
      const res = await getIdentity(systemId, address);
      mockState = stateFor(account(HASH_B, {address: OTHER_WALLET}), 2);
      return res;
    });
    expect(await runValuIdSearch({getState}, {}, deps({getIdentity: switching}))).toBeNull();
    expect(await readValuId(HASH)).toBeNull();
    expect(await readValuId(HASH_B)).toBeNull();
    expect(mockLinkVerusId).not.toHaveBeenCalled();
  });

  it('a lock and unlock of the same profile (a new session) during the search: dropped', async () => {
    list();
    let release;
    mockGetIdentitiesWithAddress.mockImplementation(() => new Promise(r => (release = () => r({result: []}))));
    const run = runValuIdSearch({getState}, {}, deps());
    await new Promise(r => setTimeout(r, 20));
    mockState = stateFor(account(), 2);
    mockGetIdentitiesWithAddress.mockImplementation(async () => ({result: []}));
    release();
    expect(await run).toBeNull();
    // The open session (same profile) gets its own search at once.
    await new Promise(r => setTimeout(r, 30));
    expect(mockGetIdentitiesWithAddress).toHaveBeenCalledTimes(2);
    expect(valuIdSearchOf(HASH)).toMatchObject({status: SEARCH.NONE});
    expect(await readProfileLook(HASH)).toMatchObject({idOffer: true, idOfferFrom: 'search'});
  });

  it('a "none" after a switch sets no offer on either profile', async () => {
    let release;
    mockGetIdentitiesWithAddress.mockImplementation(() => new Promise(r => (release = () => r({result: []}))));
    const run = runValuIdSearch({getState}, {}, deps({capture: () => ({chain: 'VRSCTEST', systemId: SYSTEM}), discover: () => new Promise(r => (release = () => r([])))}));
    await new Promise(r => setTimeout(r, 20));
    mockState = stateFor(account(HASH_B), 1);
    release();
    expect(await run).toBeNull();
    expect(await readProfileLook(HASH)).toBeNull();
    expect(await readProfileLook(HASH_B)).toBeNull();
  });

  it('never runs for a new-user profile (welcome "created"), a profile with an ID record in any state, or a Skip offer', async () => {
    list(freeId('bob_4821'));
    welcome = {kind: 'created', at: 1};
    expect(await runValuIdSearch({getState}, {}, deps())).toBeNull();
    welcome = {kind: 'imported', at: 1};
    for (const status of ['claiming', 'registering', 'refused', 'failed']) {
      await writeValuId(HASH, {fqn: 'x_1234.valuid@', label: 'x_1234', identityAddress: 'iX', network: 'VRSCTEST', status});
      expect(await runValuIdSearch({getState}, {}, deps())).toBeNull();
    }
    await writeValuId(HASH, null);
    await setValuIdOffer(HASH);
    expect(await runValuIdSearch({getState}, {}, deps())).toBeNull();
    expect(mockGetIdentitiesWithAddress).not.toHaveBeenCalled();
    expect(mockLinkVerusId).not.toHaveBeenCalled();
  });

  it('a claim that writes its record while the search runs wins: the search writes nothing and links nothing', async () => {
    let release;
    mockGetIdentitiesWithAddress.mockImplementation(() => new Promise(r => (release = () => r({result: [freeId('bob_4821')]}))));
    onChain(freeId('bob_4821'));
    const run = runValuIdSearch({getState}, {}, deps());
    await new Promise(r => setTimeout(r, 20));
    await writeValuId(HASH, {fqn: 'new_5555.valuid@', label: 'new_5555', identityAddress: 'iNew', network: 'VRSCTEST', status: 'claiming', sent: true});
    release();
    expect(await run).toBeNull();
    expect(await readValuId(HASH)).toMatchObject({label: 'new_5555', status: 'claiming'});
    expect(mockLinkVerusId).not.toHaveBeenCalled();
  });

  it('a found ID blocks a later claim (one record, one writer)', async () => {
    list(freeId('bob_4821'));
    await runValuIdSearch({getState}, {}, deps());
    expect(await startValuIdClaim('other_1234', {getState}, {check: jest.fn(), claim: jest.fn()})).toBeNull();
    expect(await readValuId(HASH)).toMatchObject({label: 'bob_4821', found: true});
  });

  it('an old profile (no welcome record, no ID record, no offer) is searched as well', async () => {
    welcome = null;
    list(freeId('bob_4821'));
    expect(await runValuIdSearch({getState}, {reason: 'start'}, deps())).toBe(SEARCH.ONE);
  });
});

describe('readySheetValuId: the "Your profile is ready" sheet shows the ID only when exactly one is already found', () => {
  const one = {status: SEARCH.ONE, ids: [{fqn: 'bob_4821.valuid@'}]};
  it.each([
    ['searching', {status: SEARCH.SEARCHING, ids: []}, null, null],
    ['unknown', {status: SEARCH.UNKNOWN, ids: []}, null, null],
    ['none', {status: SEARCH.NONE, ids: []}, null, null],
    ['several', {status: SEARCH.SEVERAL, ids: [{fqn: 'a.valuid@'}, {fqn: 'b.valuid@'}]}, null, null],
    ['no search', null, null, null],
    ['one, record not written yet', one, null, 'bob_4821.valuid@'],
    ['one, record written', one, {status: 'registered', found: true, fqn: 'bob_4821.valuid@'}, 'bob_4821.valuid@'],
    ['a claimed ID (not found by the search)', null, {status: 'registered', found: false, fqn: 'c_1.valuid@'}, null],
  ])('%s', (_, search, valuId, expected) => {
    expect(readySheetValuId(search, valuId)).toBe(expected);
  });
});


// A Valu ID registered late (Max, 2026-12-18, device test): the user restored while the free ID was
// still being made (about 5 minutes on the chain). The search answered "none"; the ID appears later.
describe('a Valu ID registered after "none": quiet searches again, without an app restart', () => {
  const lateId = () => {
    mockGetIdentitiesWithAddress.mockImplementation(async () => ({result: listed}));
    list(freeId('late_9999'));
  };

  it('none, then the ID appears on the chain, then a Home focus: found, written, linked', async () => {
    list();
    expect(await runValuIdSearch({getState, now: () => NOW}, {reason: 'restore'}, deps())).toBe(SEARCH.NONE);
    expect(await readProfileLook(HASH)).toMatchObject({idOffer: true, idOfferFrom: 'search', valuId: null});
    lateId();
    mockGetIdentitiesWithAddress.mockClear();
    // Home gets focus again (the same app run, no restart), after the gap.
    expect(await runValuIdSearch({getState, now: () => NOW + RECHECK_GAP_MS}, {reason: 'focus'}, deps())).toBe(SEARCH.ONE);
    expect(mockGetIdentitiesWithAddress).toHaveBeenCalledTimes(1);
    expect(await readValuId(HASH)).toMatchObject({label: 'late_9999', status: 'registered', found: true});
    expect(mockLinkVerusId).toHaveBeenCalledTimes(1);
    // The row now says "Valu ID found".
    expect(homeValuIdRow(await readProfileLook(HASH), NOW, null, valuIdSearchOf(HASH))).toMatchObject({state: 'ready', title: 'Valu ID found', fqn: 'late_9999.valuid@'});
  });

  it('the app comes back to the foreground: the same quiet search', async () => {
    list();
    await runValuIdSearch({getState, now: () => NOW}, {reason: 'restore'}, deps());
    lateId();
    expect(await runValuIdSearch({getState, now: () => NOW + RECHECK_GAP_MS}, {reason: 'foreground'}, deps())).toBe(SEARCH.ONE);
    expect(await readValuId(HASH)).toMatchObject({label: 'late_9999', found: true});
  });

  it('the gap: no search before RECHECK_GAP_MS (2 minutes) after the last one; the clock restarts after each search', async () => {
    expect(RECHECK_GAP_MS).toBe(2 * 60 * 1000);
    list();
    await runValuIdSearch({getState, now: () => NOW}, {reason: 'restore'}, deps());
    mockGetIdentitiesWithAddress.mockClear();
    for (const reason of ['focus', 'foreground', 'start']) {
      await runValuIdSearch({getState, now: () => NOW + RECHECK_GAP_MS - 1}, {reason}, deps());
    }
    expect(mockGetIdentitiesWithAddress).not.toHaveBeenCalled();
    // Still none: one search, and the next one waits a full gap from it.
    expect(await runValuIdSearch({getState, now: () => NOW + RECHECK_GAP_MS}, {reason: 'focus'}, deps())).toBe(SEARCH.NONE);
    expect(mockGetIdentitiesWithAddress).toHaveBeenCalledTimes(1);
    await runValuIdSearch({getState, now: () => NOW + RECHECK_GAP_MS * 2 - 1}, {reason: 'foreground'}, deps());
    expect(mockGetIdentitiesWithAddress).toHaveBeenCalledTimes(1);
    await runValuIdSearch({getState, now: () => NOW + RECHECK_GAP_MS * 2}, {reason: 'foreground'}, deps());
    expect(mockGetIdentitiesWithAddress).toHaveBeenCalledTimes(2);
  });

  it('quiet: while it runs Home keeps "Create your Valu ID" (no "Looking" row); an unknown answer shows "Waiting for a connection." (no Create row)', async () => {
    list();
    await runValuIdSearch({getState, now: () => NOW}, {reason: 'restore'}, deps());
    let release;
    mockGetIdentitiesWithAddress.mockImplementationOnce(() => new Promise(r => (release = () => r({result: []}))));
    const run = runValuIdSearch({getState, now: () => NOW + RECHECK_GAP_MS}, {reason: 'focus'}, deps());
    await new Promise(r => setTimeout(r, 20));
    expect(valuIdSearchOf(HASH)).toMatchObject({status: SEARCH.SEARCHING, quiet: true});
    expect(valuIdSearchRow(valuIdSearchOf(HASH))).toBeUndefined();
    expect(homeValuIdRow(await readProfileLook(HASH), NOW, null, valuIdSearchOf(HASH)).title).toBe('Create your Valu ID');
    release();
    expect(await run).toBe(SEARCH.NONE);
    // Offline on the next one: no Create row (review 2026-12-18).
    mockGetIdentitiesWithAddress.mockRejectedValue(new Error('offline'));
    expect(await runValuIdSearch({getState, now: () => NOW + RECHECK_GAP_MS * 2}, {reason: 'focus'}, deps())).toBe(SEARCH.UNKNOWN);
    expect(homeValuIdRow(await readProfileLook(HASH), NOW, null, valuIdSearchOf(HASH))).toMatchObject({title: 'Looking for your Valu ID', line: 'Waiting for a connection.'});
  });

  it('a new user (never restored), a Skip offer and a profile with an ID record are not searched, on focus or foreground', async () => {
    lateId();
    welcome = {kind: 'created', at: 1};
    for (const reason of ['focus', 'foreground']) expect(await runValuIdSearch({getState, now: () => NOW}, {reason}, deps())).toBeNull();
    welcome = {kind: 'restored', at: 1};
    await setValuIdOffer(HASH); // Skip: not "from the search"
    for (const reason of ['focus', 'foreground']) expect(await runValuIdSearch({getState, now: () => NOW}, {reason}, deps())).toBeNull();
    expect(mockGetIdentitiesWithAddress).not.toHaveBeenCalled();
    // An ID record (any state) after a "none": no search, and the search state is dropped.
    resetValuIdSearch();
    await setValuIdOffer(HASH, {from: 'search'});
    await writeValuId(HASH, {fqn: 'x_1234.valuid@', label: 'x_1234', identityAddress: 'iX', network: 'VRSCTEST', status: 'registering', claimedAt: NOW});
    for (const reason of ['focus', 'foreground']) expect(await runValuIdSearch({getState, now: () => NOW + RECHECK_GAP_MS}, {reason}, deps())).toBeNull();
    expect(mockGetIdentitiesWithAddress).not.toHaveBeenCalled();
  });

  it('a foreground with no search state yet starts nothing (the first Home focus does that)', async () => {
    lateId();
    expect(await runValuIdSearch({getState, now: () => NOW}, {reason: 'foreground'}, deps())).toBeNull();
    expect(mockGetIdentitiesWithAddress).not.toHaveBeenCalled();
  });

  it('the rules stay: bound to the wallet, one search at a time, a profile switch drops the result', async () => {
    list();
    await runValuIdSearch({getState, now: () => NOW}, {reason: 'restore'}, deps());
    lateId();
    mockGetIdentitiesWithAddress.mockClear();
    const at = {getState, now: () => NOW + RECHECK_GAP_MS};
    const [a, b] = await Promise.all([runValuIdSearch(at, {reason: 'focus'}, deps()), runValuIdSearch(at, {reason: 'foreground'}, deps())]);
    expect([a, b]).toEqual([SEARCH.ONE, SEARCH.ONE]);
    expect(mockGetIdentitiesWithAddress).toHaveBeenCalledTimes(1);
    expect(mockLinkVerusId).toHaveBeenCalledTimes(1);
    expect(mockGetIdentitiesWithAddress).toHaveBeenCalledWith({address: WALLET, unspent: true});
  });

  it('a profile switch during the quiet search: nothing written or linked for either profile', async () => {
    list();
    await runValuIdSearch({getState, now: () => NOW}, {reason: 'restore'}, deps());
    onChain(freeId('late_9999'));
    let release;
    mockGetIdentitiesWithAddress.mockImplementationOnce(() => new Promise(r => (release = () => r({result: [freeId('late_9999')]}))));
    const run = runValuIdSearch({getState, now: () => NOW + RECHECK_GAP_MS}, {reason: 'focus'}, deps());
    await new Promise(r => setTimeout(r, 20));
    mockState = stateFor(account(HASH_B, {address: OTHER_WALLET}));
    release();
    expect(await run).toBeNull();
    expect(await readValuId(HASH)).toBeNull();
    expect(await readValuId(HASH_B)).toBeNull();
    expect(mockLinkVerusId).not.toHaveBeenCalled();
  });
});

// Review of the quiet search (2026-12-18): a user who has a Valu ID on the chain is never led to
// create a second one.
describe('review: a found Valu ID is never lost before the user creates another', () => {
  const ID_KEY = `valu.redesign.valuid.${HASH}`;
  const afterNone = async () => {
    list();
    expect(await runValuIdSearch({getState, now: () => NOW}, {reason: 'restore'}, deps())).toBe(SEARCH.NONE);
    mockGetIdentitiesWithAddress.mockClear();
  };
  const idAppears = (...labels) => {
    mockGetIdentitiesWithAddress.mockImplementation(async () => ({result: listed}));
    list(...(labels.length ? labels : ['late_9999']).map(l => freeId(l)));
  };
  // The ID record cannot be stored (a storage failure); other writes work. Returns the undo.
  const failIdWrites = () => {
    const realSet = AsyncStorage.setItem;
    AsyncStorage.setItem = (k, v) => (k === ID_KEY ? Promise.reject(new Error('storage full')) : realSet.call(AsyncStorage, k, v));
    return () => (AsyncStorage.setItem = realSet);
  };

  it('a profile switch during a quiet search, then back: the next Home focus searches again, and the press waits for it', async () => {
    await afterNone();
    onChain(freeId('late_9999'));
    let release;
    mockGetIdentitiesWithAddress.mockImplementationOnce(() => new Promise(r => (release = () => r({result: [freeId('late_9999')]}))));
    const run = runValuIdSearch({getState, now: () => NOW + RECHECK_GAP_MS}, {reason: 'focus'}, deps());
    await new Promise(r => setTimeout(r, 20));
    mockState = stateFor(account(HASH_B, {address: OTHER_WALLET}));
    release();
    expect(await run).toBeNull();
    // Back to the first profile: Home gets focus, and the user presses "Create your Valu ID".
    mockState = stateFor();
    idAppears();
    let answer;
    mockGetIdentitiesWithAddress.mockImplementationOnce(() => new Promise(r => (answer = () => r({result: listed}))));
    const at = {getState, now: () => NOW + RECHECK_GAP_MS + 1000};
    const focus = runValuIdSearch(at, {reason: 'focus'}, deps());
    await new Promise(r => setTimeout(r, 20));
    const press = searchBeforeOffer(at, deps());
    answer();
    expect(await press).toBe('found');
    expect(await focus).toBe(SEARCH.ONE);
    expect(await readValuId(HASH)).toMatchObject({label: 'late_9999', status: 'registered', found: true});
  });

  it('found, but the record cannot be stored: the answer stays, the press does not open creation, the next trigger stores it', async () => {
    await afterNone();
    idAppears();
    const undo = failIdWrites();
    try {
      expect(await runValuIdSearch({getState, now: () => NOW + RECHECK_GAP_MS}, {reason: 'focus'}, deps())).toBe(SEARCH.ONE);
      expect(valuIdSearchOf(HASH)).toMatchObject({status: SEARCH.ONE, ids: [expect.objectContaining({label: 'late_9999'})]});
      expect(await readValuId(HASH)).toBeNull();
      // The press searches again (still not stored): the Valu ID step does not open.
      expect(await searchBeforeOffer({getState, now: () => NOW + RECHECK_GAP_MS + 1000}, deps())).toBe('found');
      expect(mockGetIdentitiesWithAddress).toHaveBeenCalledTimes(2);
      // A fresh claim from the Valu ID step would not go on either.
      expect(idFoundBeforeClaim({getState})).toBe(true);
    } finally {
      undo();
    }
    // Storage works again: the next Home focus (after the short gap) stores and links it.
    expect(await runValuIdSearch({getState, now: () => NOW + RECHECK_GAP_MS + 1000 + SEARCH_GAP_MS}, {reason: 'focus'}, deps())).toBe(SEARCH.ONE);
    expect(await readValuId(HASH)).toMatchObject({label: 'late_9999', status: 'registered', found: true});
    expect(mockLinkVerusId).toHaveBeenCalledTimes(1);
  });

  it('the press times out, then the search finds several IDs before Continue: no fresh claim (the pick list shows on Home)', async () => {
    await afterNone();
    jest.useFakeTimers();
    let release;
    try {
      mockGetIdentitiesWithAddress.mockImplementationOnce(() => new Promise(r => (release = r)));
      const check = searchBeforeOffer({getState, now: () => NOW + RECHECK_GAP_MS}, deps());
      await jest.advanceTimersByTimeAsync(OFFER_CHECK_WAIT_MS + 10);
      expect(await check).toBe('go');
      // Still searching when the step opens: nothing found yet, the claim may go on.
      expect(idFoundBeforeClaim({getState})).toBe(false);
    } finally {
      jest.useRealTimers();
    }
    list(freeId('late_9999'), freeId('late_8888'));
    release({result: listed});
    await new Promise(r => setTimeout(r, 20));
    expect(valuIdSearchOf(HASH)).toMatchObject({status: SEARCH.SEVERAL});
    expect(await readValuId(HASH)).toBeNull();
    expect(idFoundBeforeClaim({getState})).toBe(true);
  });

  it('a new user (never searched) and a profile whose search found none: the claim goes on at once', async () => {
    expect(idFoundBeforeClaim({getState})).toBe(false);
    await afterNone();
    expect(idFoundBeforeClaim({getState})).toBe(false);
  });

  it('IDs found for one wallet do not hold the claim of another wallet under the same name', async () => {
    list(freeId('alpha_1111'), freeId('beta_2222'));
    expect(await runValuIdSearch({getState, now: () => NOW}, {reason: 'restore'}, deps())).toBe(SEARCH.SEVERAL);
    expect(idFoundBeforeClaim({getState})).toBe(true);
    // Same hash (same name), another wallet: the found answer is not this wallet's.
    mockState = stateFor(account(HASH, {address: OTHER_WALLET}), 2);
    expect(idFoundBeforeClaim({getState})).toBe(false);
  });

  it('found and stored within the time limit, but the link takes longer: the press says found', async () => {
    await afterNone();
    idAppears();
    let linked;
    mockLinkVerusId.mockImplementation(() => new Promise(r => (linked = r)));
    jest.useFakeTimers();
    try {
      const check = searchBeforeOffer({getState, now: () => NOW + RECHECK_GAP_MS}, deps());
      let answer = null;
      check.then(a => (answer = a));
      await jest.advanceTimersByTimeAsync(OFFER_CHECK_WAIT_MS + 10);
      expect(await readValuId(HASH)).toMatchObject({label: 'late_9999', status: 'registered', found: true});
      expect(answer).toBe('found');
    } finally {
      jest.useRealTimers();
      linked?.();
      await new Promise(r => setTimeout(r, 20));
    }
  });
});

// Second review (2026-12-18): a search state counts only for the wallet and the run that made it,
// and a found answer is replaced only by a definitive chain answer.
describe('second review: search states that outlive their run', () => {
  const ID_KEY = `valu.redesign.valuid.${HASH}`;
  const afterNone = async () => {
    list();
    expect(await runValuIdSearch({getState, now: () => NOW}, {reason: 'restore'}, deps())).toBe(SEARCH.NONE);
    mockGetIdentitiesWithAddress.mockClear();
  };
  const idAppears = (...labels) => {
    mockGetIdentitiesWithAddress.mockImplementation(async () => ({result: listed}));
    list(...(labels.length ? labels : ['late_9999']).map(l => freeId(l)));
  };
  const failIdWrites = () => {
    const realSet = AsyncStorage.setItem;
    AsyncStorage.setItem = (k, v) => (k === ID_KEY ? Promise.reject(new Error('storage full')) : realSet.call(AsyncStorage, k, v));
    return () => (AsyncStorage.setItem = realSet);
  };

  it('a found ID that could not be stored is kept when the next search gets no answer: the press and Continue stay closed', async () => {
    await afterNone();
    idAppears();
    const undo = failIdWrites();
    try {
      expect(await runValuIdSearch({getState, now: () => NOW + RECHECK_GAP_MS}, {reason: 'focus'}, deps())).toBe(SEARCH.ONE);
      // Offline now: the next search gets no answer.
      mockGetIdentitiesWithAddress.mockRejectedValue(new Error('offline'));
      await runValuIdSearch({getState, now: () => NOW + RECHECK_GAP_MS + SEARCH_GAP_MS}, {reason: 'focus'}, deps());
      expect(mockGetIdentitiesWithAddress).toHaveBeenCalledTimes(2);
      expect(valuIdSearchOf(HASH)).toMatchObject({status: SEARCH.ONE, ids: [expect.objectContaining({label: 'late_9999'})]});
      expect(await searchBeforeOffer({getState, now: () => NOW + RECHECK_GAP_MS + SEARCH_GAP_MS + 1000}, deps())).toBe('found');
      expect(idFoundBeforeClaim({getState})).toBe(true);
    } finally {
      undo();
    }
    // A definitive answer replaces it: online again, the ID is stored.
    mockGetIdentitiesWithAddress.mockImplementation(async () => ({result: listed}));
    expect(await runValuIdSearch({getState, now: () => NOW + RECHECK_GAP_MS + SEARCH_GAP_MS * 3}, {reason: 'retry'}, deps())).toBe(SEARCH.ONE);
    expect(await readValuId(HASH)).toMatchObject({label: 'late_9999', status: 'registered', found: true});
  });

  it.each([
    ['a quiet search after "none" (Home focus)', 'focus'],
    ['the first quiet search of the app run (app start)', 'start'],
  ])('a profile switch and back while %s of the earlier session still runs: the press searches again, creation stays closed', async (_, reason) => {
    if (reason === 'focus') await afterNone();
    else await setValuIdOffer(HASH, {from: 'search'});
    const at = reason === 'focus' ? NOW + RECHECK_GAP_MS : NOW;
    // The search of session 1 hangs.
    mockGetIdentitiesWithAddress.mockImplementationOnce(() => new Promise(() => {}));
    runValuIdSearch({getState, now: () => at}, {reason}, deps());
    await new Promise(r => setTimeout(r, 20));
    expect(valuIdSearchOf(HASH)).toMatchObject({status: SEARCH.SEARCHING});
    // Another profile (session 2), then back (session 3). The ID is on the chain by now.
    mockState = stateFor(account(HASH_B, {address: OTHER_WALLET}), 2);
    mockState = stateFor(account(), 3);
    idAppears();
    expect(await searchBeforeOffer({getState, now: () => at + 1000}, deps())).toBe('found');
    expect(await readValuId(HASH)).toMatchObject({label: 'late_9999', status: 'registered', found: true});
  });

  it('a first search that hangs ends after SEARCH_LIMIT_MS: "Waiting for a connection." with "Try again", which searches again', async () => {
    expect(SEARCH_LIMIT_MS).toBe(20000);
    jest.useFakeTimers();
    try {
      mockGetIdentitiesWithAddress.mockImplementationOnce(() => new Promise(() => {}));
      const run = runValuIdSearch({getState, now: () => NOW}, {reason: 'restore'}, deps());
      let answer = null;
      run.then(a => (answer = a));
      await jest.advanceTimersByTimeAsync(SEARCH_LIMIT_MS - 100);
      expect(answer).toBeNull();
      expect(homeValuIdRow(null, NOW, null, valuIdSearchOf(HASH))).toMatchObject({title: 'Looking for your Valu ID', line: 'This takes a few seconds.'});
      await jest.advanceTimersByTimeAsync(200);
      expect(answer).toBe(SEARCH.UNKNOWN);
    } finally {
      jest.useRealTimers();
    }
    const row = homeValuIdRow(await readProfileLook(HASH), NOW, null, valuIdSearchOf(HASH));
    expect(row).toMatchObject({title: 'Looking for your Valu ID', line: 'Waiting for a connection.'});
    expect(row.sheet.primary).toEqual({label: 'Try again', action: 'retry'});
    // "Try again": the chain answers now.
    list();
    expect(await runValuIdSearch({getState, now: () => NOW + 1000}, {reason: 'retry'}, deps())).toBe(SEARCH.NONE);
    expect(await readProfileLook(HASH)).toMatchObject({idOffer: true, idOfferFrom: 'search'});
  });

  it('a profile removed and restored (same wallet, same name) without an app restart: its ID is found and stored again', async () => {
    list(freeId('bob_4821'));
    expect(await runValuIdSearch({getState, now: () => NOW}, {reason: 'restore'}, deps())).toBe(SEARCH.ONE);
    expect(await readValuId(HASH)).toMatchObject({label: 'bob_4821', found: true});
    // Removal clears the profile's records; the same wallet is restored under the same name.
    await clearProfileLook(HASH);
    expect(await readValuId(HASH)).toBeNull();
    mockState = stateFor(account(), 2);
    mockGetIdentitiesWithAddress.mockClear();
    mockLinkVerusId.mockClear();
    expect(await runValuIdSearch({getState, now: () => NOW + 1000}, {reason: 'restore'}, deps())).toBe(SEARCH.ONE);
    expect(mockGetIdentitiesWithAddress).toHaveBeenCalledTimes(1);
    expect(await readValuId(HASH)).toMatchObject({label: 'bob_4821', status: 'registered', found: true});
    expect(mockLinkVerusId).toHaveBeenCalledTimes(1);
  });
});

describe('searchBeforeOffer: the press on "Create your Valu ID" of a profile whose search found none', () => {
  const afterNone = async () => {
    list();
    await runValuIdSearch({getState, now: () => NOW}, {reason: 'restore'}, deps());
    mockGetIdentitiesWithAddress.mockClear();
  };
  const idAppears = () => {
    mockGetIdentitiesWithAddress.mockImplementation(async () => ({result: listed}));
    list(freeId('late_9999'));
  };

  it('the last search is older than 30 seconds and the ID has appeared: found, the Valu ID step does not open', async () => {
    await afterNone();
    idAppears();
    expect(OFFER_CHECK_FRESH_MS).toBe(30000);
    expect(await searchBeforeOffer({getState, now: () => NOW + OFFER_CHECK_FRESH_MS + 1}, deps())).toBe('found');
    expect(mockGetIdentitiesWithAddress).toHaveBeenCalledTimes(1);
    expect(await readValuId(HASH)).toMatchObject({label: 'late_9999', found: true});
    expect(mockLinkVerusId).toHaveBeenCalledTimes(1);
  });

  it('the ID is still not on the chain: go on to the Valu ID step (after one search)', async () => {
    await afterNone();
    expect(await searchBeforeOffer({getState, now: () => NOW + RECHECK_GAP_MS * 5}, deps())).toBe('go');
    expect(mockGetIdentitiesWithAddress).toHaveBeenCalledTimes(1);
    expect(await readValuId(HASH)).toBeNull();
  });

  it('the last search is younger than 30 seconds: no search, go on at once', async () => {
    await afterNone();
    idAppears();
    expect(await searchBeforeOffer({getState, now: () => NOW + OFFER_CHECK_FRESH_MS - 1}, deps())).toBe('go');
    expect(mockGetIdentitiesWithAddress).not.toHaveBeenCalled();
  });

  it('several IDs found: the pick list shows, the Valu ID step does not open', async () => {
    await afterNone();
    mockGetIdentitiesWithAddress.mockImplementation(async () => ({result: listed}));
    list(freeId('late_9999'), freeId('late_8888'));
    expect(await searchBeforeOffer({getState, now: () => NOW + RECHECK_GAP_MS}, deps())).toBe('found');
    expect(valuIdSearchOf(HASH)).toMatchObject({status: SEARCH.SEVERAL});
    expect(await readValuId(HASH)).toBeNull();
  });

  it('no answer (offline): go on', async () => {
    await afterNone();
    mockGetIdentitiesWithAddress.mockRejectedValue(new Error('offline'));
    expect(await searchBeforeOffer({getState, now: () => NOW + RECHECK_GAP_MS}, deps())).toBe('go');
  });

  it('a search that does not answer within the time limit (8 seconds): go on', async () => {
    await afterNone();
    jest.useFakeTimers();
    try {
      mockGetIdentitiesWithAddress.mockImplementation(() => new Promise(() => {}));
      expect(OFFER_CHECK_WAIT_MS).toBe(8000);
      const check = searchBeforeOffer({getState, now: () => NOW + RECHECK_GAP_MS}, deps());
      let answer = null;
      check.then(a => (answer = a));
      await jest.advanceTimersByTimeAsync(OFFER_CHECK_WAIT_MS - 100);
      expect(answer).toBeNull();
      await jest.advanceTimersByTimeAsync(200);
      expect(answer).toBe('go');
    } finally {
      jest.useRealTimers();
    }
  });

  it('a search already running (a focus a moment ago): the press waits for it instead of starting another', async () => {
    await afterNone();
    idAppears();
    let release;
    mockGetIdentitiesWithAddress.mockImplementationOnce(() => new Promise(r => (release = () => r({result: [freeId('late_9999')]}))));
    const at = {getState, now: () => NOW + RECHECK_GAP_MS};
    const focus = runValuIdSearch(at, {reason: 'focus'}, deps());
    await new Promise(r => setTimeout(r, 20));
    const press = searchBeforeOffer(at, deps());
    release();
    expect(await press).toBe('found');
    await focus;
    expect(mockGetIdentitiesWithAddress).toHaveBeenCalledTimes(1);
  });

  it('no search state (a new user, a Skip offer, a profile that was not searched): go on at once, nothing searched', async () => {
    idAppears();
    expect(await searchBeforeOffer({getState, now: () => NOW}, deps())).toBe('go');
    welcome = {kind: 'created', at: 1};
    await setValuIdOffer(HASH);
    expect(await searchBeforeOffer({getState, now: () => NOW + RECHECK_GAP_MS}, deps())).toBe('go');
    expect(mockGetIdentitiesWithAddress).not.toHaveBeenCalled();
  });

  it('a profile with an ID record is not searched', async () => {
    await afterNone();
    idAppears();
    await writeValuId(HASH, {fqn: 'x_1234.valuid@', label: 'x_1234', identityAddress: 'iX', network: 'VRSCTEST', status: 'registering', claimedAt: NOW});
    expect(await searchBeforeOffer({getState, now: () => NOW + RECHECK_GAP_MS}, deps())).toBe('go');
    expect(mockGetIdentitiesWithAddress).not.toHaveBeenCalled();
  });
});

describe('useValuIdSearch (Home): the focus and the foreground start the quiet search', () => {
  let clock;
  let appStateHandler;
  let renderer;
  const appState = {addEventListener: (type, fn) => ((appStateHandler = fn), {remove: () => (appStateHandler = null)})};
  const netInfo = {addEventListener: () => () => {}};
  const Probe = () => {
    useValuIdSearch({appState, netInfo});
    return null;
  };
  const mount = async () => {
    const store = {getState: () => mockState, subscribe: () => () => {}, dispatch: () => {}};
    await act(async () => {
      renderer = TestRenderer.create(
        <Provider store={store}>
          <Probe />
        </Provider>,
      );
    });
  };
  const settle = () => act(async () => new Promise(r => setTimeout(r, 50)));

  beforeEach(() => {
    clock = NOW;
    jest.spyOn(Date, 'now').mockImplementation(() => clock);
  });
  afterEach(() => {
    if (renderer) act(() => renderer.unmount());
    renderer = null;
    jest.restoreAllMocks();
  });

  it('after "none": the app comes back to the front after the gap and the ID found meanwhile shows up (no timer, no restart)', async () => {
    await recordWalletMade(HASH, 'restored');
    list();
    await runValuIdSearch({getState, now: () => clock}, {reason: 'restore'}, deps());
    await mount();
    await settle();
    // The first focus is inside the gap: no search.
    expect(mockGetIdentitiesWithAddress).toHaveBeenCalledTimes(1);
    mockGetIdentitiesWithAddress.mockImplementation(async () => ({result: listed}));
    list(freeId('late_9999'));
    // Back to the front inside the gap: still none.
    clock = NOW + RECHECK_GAP_MS - 1;
    await act(async () => appStateHandler('active'));
    await settle();
    expect(mockGetIdentitiesWithAddress).toHaveBeenCalledTimes(1);
    // Going to the background searches nothing; back in front after the gap does.
    await act(async () => appStateHandler('background'));
    clock = NOW + RECHECK_GAP_MS;
    await act(async () => appStateHandler('active'));
    await settle();
    // The second search ran (the hook has no injected chain reads; the result is tested above).
    expect(mockGetIdentitiesWithAddress).toHaveBeenCalledTimes(2);
  });

  it('a new user (welcome "created"): focus and foreground search nothing', async () => {
    await recordWalletMade(HASH, 'created');
    list(freeId('late_9999'));
    await mount();
    await act(async () => appStateHandler('active'));
    clock = NOW + RECHECK_GAP_MS * 3;
    await act(async () => appStateHandler('active'));
    await settle();
    expect(mockGetIdentitiesWithAddress).not.toHaveBeenCalled();
    expect(await readValuId(HASH)).toBeNull();
  });
});

describe('last review: a found ID survives a later failure of its run; no dead row; "none" only with a saved offer', () => {
  const ID_KEY = `valu.redesign.valuid.${HASH}`;
  const failIdWrites = () => {
    const realSet = AsyncStorage.setItem;
    AsyncStorage.setItem = (k, v) => (k === ID_KEY ? Promise.reject(new Error('storage full')) : realSet.call(AsyncStorage, k, v));
    return () => (AsyncStorage.setItem = realSet);
  };

  it('one ID verified, then the identity read of another fails: the verified ID is found and stored, never unknown', async () => {
    list(freeId('bob_4821'), freeId('ann_5555'));
    const flaky = jest.fn(async (systemId, address) => (address === freeIdAddress('ann_5555', 'VRSCTEST') ? {error: {code: -1, message: 'timeout'}} : getIdentity(systemId, address)));
    expect(await runValuIdSearch({getState, now: () => NOW}, {reason: 'restore'}, deps({getIdentity: flaky}))).toBe(SEARCH.ONE);
    expect(await readValuId(HASH)).toMatchObject({label: 'bob_4821', status: 'registered', found: true});
    expect(await readProfileLook(HASH)).not.toMatchObject({idOffer: true});
  });

  it('two IDs verified, then the history read for "newest" hangs: after SEARCH_LIMIT_MS the pick list shows, ordered by the known heights', async () => {
    const a = freeId('alpha_1111');
    const b = freeId('beta_2222');
    listed = [a, b];
    onChain(a, {blockheight: 3000});
    onChain(b, {blockheight: 4000});
    jest.useFakeTimers();
    try {
      const run = runValuIdSearch({getState, now: () => NOW}, {reason: 'restore'}, deps({identityHistory: () => new Promise(() => {})}));
      let answer = null;
      run.then(x => (answer = x));
      await jest.advanceTimersByTimeAsync(SEARCH_LIMIT_MS + 100);
      expect(answer).toBe(SEARCH.SEVERAL);
    } finally {
      jest.useRealTimers();
    }
    expect(valuIdSearchOf(HASH).ids.map(i => i.label)).toEqual(['beta_2222', 'alpha_1111']);
    expect(homeValuIdRow(await readProfileLook(HASH), NOW, null, valuIdSearchOf(HASH))).toMatchObject({title: 'Choose your Valu ID'});
    expect(idFoundBeforeClaim({getState})).toBe(true);
  });

  it('after a restore the found ID cannot be stored: Home shows a row the user can press to try again (not a busy row); creation stays closed', async () => {
    list(freeId('bob_4821'));
    const undo = failIdWrites();
    try {
      expect(await runValuIdSearch({getState, now: () => NOW}, {reason: 'restore'}, deps())).toBe(SEARCH.ONE);
      const row = homeValuIdRow(await readProfileLook(HASH), NOW, null, valuIdSearchOf(HASH));
      expect(row.busy).not.toBe(true);
      expect(row).toMatchObject({title: 'Valu ID found'});
      expect(row.sheet.primary).toEqual({label: 'Try again', action: 'retry'});
      expect(idFoundBeforeClaim({getState})).toBe(true);
    } finally {
      undo();
    }
    // "Try again" with storage working: stored.
    expect(await runValuIdSearch({getState, now: () => NOW + 1000}, {reason: 'retry'}, deps())).toBe(SEARCH.ONE);
    expect(await readValuId(HASH)).toMatchObject({label: 'bob_4821', status: 'registered', found: true});
  });

  it('a profile switch while the first "Create your Valu ID" offer is written: no "none" is kept; back on the profile the next focus searches again and the Create row shows', async () => {
    const B_ID_KEY = `valu.redesign.valuid.${HASH_B}`;
    const realGet = AsyncStorage.getItem;
    let releaseB;
    // Another write of the profile records holds the queue while the switch happens.
    AsyncStorage.getItem = k =>
      k === B_ID_KEY ? new Promise(r => (releaseB = () => r(realGet.call(AsyncStorage, k)))) : realGet.call(AsyncStorage, k);
    const capture = () => ({chain: 'VRSCTEST', systemId: SYSTEM});
    const discover = async () => {
      writeValuId(HASH_B, () => undefined).catch(() => {});
      return [];
    };
    try {
      const run = runValuIdSearch({getState, now: () => NOW}, {reason: 'restore'}, deps({capture, discover}));
      await new Promise(r => setTimeout(r, 20));
      mockState = stateFor(account(HASH_B, {address: OTHER_WALLET}), 2);
      releaseB();
      await run;
    } finally {
      AsyncStorage.getItem = realGet;
    }
    expect(await readProfileLook(HASH)).toBeNull();
    // Back on the first profile: Home gets focus a moment later.
    mockState = stateFor(account(), 3);
    list();
    expect(await runValuIdSearch({getState, now: () => NOW + 1000}, {reason: 'focus'}, deps())).toBe(SEARCH.NONE);
    expect(mockGetIdentitiesWithAddress).toHaveBeenCalledTimes(1);
    expect(homeValuIdRow(await readProfileLook(HASH), NOW + 1000, null, valuIdSearchOf(HASH))).toMatchObject({title: 'Create your Valu ID'});
  });
});

// Owner rule (2026-12-18): one wallet never gets a second free Valu ID, and a user who has one (or
// one being made) never sees "Create your Valu ID". The search of a restored or recovered profile
// also asks the Valu server (the status read of the claim, checkAttestationStatus) for the account
// of the signed-in wallet; Home follows the table (homeAnswer).
describe('the server answer: "Create your Valu ID" only when the server says no ID and no request and the chain says none', () => {
  const rowOf = async (at = NOW) => homeValuIdRow(await readProfileLook(HASH), at, null, valuIdSearchOf(HASH));
  const noOffer = async () => expect((await readProfileLook(HASH))?.idOffer ?? false).toBe(false);
  const chainOffline = () => mockGetIdentitiesWithAddress.mockRejectedValue(new Error('Network Error'));
  const serverOffline = () => mockAttestationStatus.mockRejectedValue(new Error('Network Error'));
  const restore = (at = NOW) => runValuIdSearch({getState, now: () => at}, {reason: 'restore'}, deps());
  const WAITING = {state: 'waiting', title: 'Looking for your Valu ID', line: 'Waiting for a connection.'};
  const MAKING = {state: 'registering', title: 'Making your Valu ID', line: 'It usually takes about 5 minutes.', fqn: null};
  const HAS = {state: 'takingLonger', title: 'Your Valu ID is taking longer', line: 'No action needed.', fqn: null};

  it('the table in one place (homeAnswer)', () => {
    expect(homeAnswer(SEARCH.ONE, SERVER.NONE)).toBe(SEARCH.ONE);
    expect(homeAnswer(SEARCH.SEVERAL, SERVER.UNKNOWN)).toBe(SEARCH.SEVERAL);
    expect(homeAnswer(SEARCH.NONE, SERVER.HAS)).toBe(SEARCH.HAS);
    expect(homeAnswer(SEARCH.UNKNOWN, SERVER.HAS)).toBe(SEARCH.HAS);
    expect(homeAnswer(SEARCH.NONE, SERVER.HAS, {since: 0, now: MAKING_WINDOW_MS - 1})).toBe(SEARCH.MAKING);
    expect(homeAnswer(SEARCH.UNKNOWN, SERVER.HAS, {since: 0, now: MAKING_WINDOW_MS - 1})).toBe(SEARCH.MAKING);
    expect(homeAnswer(SEARCH.NONE, SERVER.HAS, {since: 0, now: MAKING_WINDOW_MS})).toBe(SEARCH.HAS);
    expect(homeAnswer(SEARCH.ONE, SERVER.HAS, {since: 0, now: 1})).toBe(SEARCH.ONE);
    expect(homeAnswer(SEARCH.NONE, SERVER.MAKING)).toBe(SEARCH.MAKING);
    expect(homeAnswer(SEARCH.NONE, SERVER.NONE)).toBe(SEARCH.NONE);
    expect(homeAnswer(SEARCH.NONE, SERVER.UNKNOWN)).toBe(SEARCH.UNKNOWN);
    expect(homeAnswer(SEARCH.UNKNOWN, SERVER.UNKNOWN)).toBe(SEARCH.UNKNOWN);
    expect(homeAnswer(SEARCH.UNKNOWN, SERVER.NONE)).toBe(SEARCH.UNKNOWN);
  });

  it('registered or linked, the chain finds one or several: as today ("Valu ID found" / "Choose your Valu ID")', async () => {
    mockAttestationStatus.mockImplementation(async () => serverSays('registered', true));
    list(freeId('bob_4821'));
    expect(await restore()).toBe(SEARCH.ONE);
    expect(await rowOf()).toMatchObject({state: 'ready', title: 'Valu ID found', fqn: 'bob_4821.valuid@'});
    await clearProfileLook(HASH);
    resetValuIdSearch();
    mockAttestationStatus.mockImplementation(async () => serverSays(null, true));
    list(freeId('bob_4821'), freeId('ann_1111'));
    expect(await restore()).toBe(SEARCH.SEVERAL);
    expect(await rowOf()).toMatchObject({state: 'choose', title: 'Choose your Valu ID'});
  });

  it('registered or linked, the chain says none: no offer, no Create row; "Your Valu ID is taking longer" / "No action needed."; the quiet search goes on and keeps the row', async () => {
    for (const reply of [serverSays('registered'), serverSays(null, true), serverSays('failed', true)]) {
      await clearProfileLook(HASH);
      resetValuIdSearch();
      mockAttestationStatus.mockImplementation(async () => reply);
      list();
      expect(await restore()).toBe(SEARCH.HAS);
      await noOffer();
      const row = await rowOf();
      expect(row).toMatchObject(HAS);
      expect(row.sheet).toEqual({title: 'Taking longer than usual', body: 'We keep trying. You can close the app.'});
    }
    // The quiet search: after RECHECK_GAP_MS, the row stays while it runs (no "Looking" row).
    mockGetIdentitiesWithAddress.mockClear();
    expect(await runValuIdSearch({getState, now: () => NOW + RECHECK_GAP_MS - 1}, {reason: 'focus'}, deps())).toBe(SEARCH.HAS);
    expect(mockGetIdentitiesWithAddress).not.toHaveBeenCalled();
    let release;
    mockGetIdentitiesWithAddress.mockImplementationOnce(() => new Promise(r => (release = () => r({result: []}))));
    const run = runValuIdSearch({getState, now: () => NOW + RECHECK_GAP_MS}, {reason: 'focus'}, deps());
    await new Promise(r => setTimeout(r, 20));
    expect(await rowOf()).toMatchObject(HAS);
    release();
    expect(await run).toBe(SEARCH.HAS);
    expect(mockGetIdentitiesWithAddress).toHaveBeenCalledTimes(1);
    await noOffer();
  });

  it('registered or linked, the chain says none: in the first MAKING_WINDOW_MS after the restore "Making your Valu ID", after it "Your Valu ID is taking longer"; the chain finding it wins at any time', async () => {
    const MIN = 60 * 1000;
    welcome = {kind: 'restored', at: NOW};
    mockAttestationStatus.mockImplementation(async () => serverSays('registered'));
    list();
    expect(await restore(NOW + 3 * MIN)).toBe(SEARCH.MAKING);
    const row = await rowOf(NOW + 3 * MIN);
    expect(row).toMatchObject(MAKING);
    expect(row.sheet).toMatchObject({title: 'Making your Valu ID'});
    await noOffer();
    // The quiet search 16 minutes in: the server answer is kept, the chain still shows none.
    expect(await runValuIdSearch({getState, now: () => NOW + 16 * MIN}, {reason: 'focus'}, deps())).toBe(SEARCH.HAS);
    expect(await rowOf(NOW + 16 * MIN)).toMatchObject(HAS);
    // Found on the chain at any time (here 3 minutes in, a new profile state).
    await clearProfileLook(HASH);
    resetValuIdSearch();
    list(freeId('bob_4821'));
    expect(await restore(NOW + 3 * MIN)).toBe(SEARCH.ONE);
    expect(await rowOf(NOW + 3 * MIN)).toMatchObject({state: 'ready', title: 'Valu ID found'});
    // A welcome record with no time: counted from the first search of this run.
    await clearProfileLook(HASH);
    resetValuIdSearch();
    welcome = {kind: 'restored'};
    list();
    expect(await restore(NOW)).toBe(SEARCH.MAKING);
    expect(await runValuIdSearch({getState, now: () => NOW + 16 * MIN}, {reason: 'focus'}, deps())).toBe(SEARCH.HAS);
  });

  it('registered or linked, the chain does not answer: "Your Valu ID is taking longer" (the server answer is known); no Create row', async () => {
    for (const reply of [serverSays('registered'), serverSays(null, true)]) {
      await clearProfileLook(HASH);
      resetValuIdSearch();
      mockAttestationStatus.mockImplementation(async () => reply);
      chainOffline();
      expect(await restore()).toBe(SEARCH.HAS);
      expect(await rowOf()).toMatchObject(HAS);
      expect(idFoundBeforeClaim({getState})).toBe(true);
      await noOffer();
    }
  });

  it('committed, the chain has none yet: "Making your Valu ID" / "It usually takes about 5 minutes." (no name); no Create row', async () => {
    mockAttestationStatus.mockImplementation(async () => serverSays('committed'));
    list();
    expect(await restore()).toBe(SEARCH.MAKING);
    await noOffer();
    const row = await rowOf();
    expect(row).toMatchObject(MAKING);
    expect(row.sheet).toEqual({title: 'Making your Valu ID', body: 'It usually takes about 5 minutes. You can close the app.'});
    // The chain does not answer either: still being made.
    resetValuIdSearch();
    chainOffline();
    expect(await restore()).toBe(SEARCH.MAKING);
    expect(await rowOf()).toMatchObject(MAKING);
    await noOffer();
  });

  it('committed, then the chain has the ID on the next focus: "Valu ID found"', async () => {
    mockAttestationStatus.mockImplementation(async () => serverSays('committed'));
    list();
    expect(await restore()).toBe(SEARCH.MAKING);
    list(freeId('late_9999'));
    mockAttestationStatus.mockImplementation(async () => serverSays('registered'));
    expect(await runValuIdSearch({getState, now: () => NOW + RECHECK_GAP_MS}, {reason: 'focus'}, deps())).toBe(SEARCH.ONE);
    expect(await readValuId(HASH)).toMatchObject({label: 'late_9999', status: 'registered', found: true, linked: true});
    expect(await rowOf()).toMatchObject({state: 'ready', title: 'Valu ID found', fqn: 'late_9999.valuid@'});
    await noOffer();
  });

  it('null or failed, the chain says none: "Create your Valu ID", as today (the only way to the Create row)', async () => {
    for (const job of [null, 'failed']) {
      await clearProfileLook(HASH);
      resetValuIdSearch();
      mockAttestationStatus.mockImplementation(async () => serverSays(job));
      list();
      expect(await restore()).toBe(SEARCH.NONE);
      expect(await readProfileLook(HASH)).toMatchObject({idOffer: true, idOfferFrom: 'search'});
      expect(await rowOf()).toMatchObject({state: 'offer', title: 'Create your Valu ID'});
    }
  });

  it('null or failed, the chain finds one: found wins', async () => {
    mockAttestationStatus.mockImplementation(async () => serverSays('failed'));
    list(freeId('bob_4821'));
    expect(await restore()).toBe(SEARCH.ONE);
    expect(await rowOf()).toMatchObject({title: 'Valu ID found'});
  });

  it('no server answer, the chain finds one: found', async () => {
    serverOffline();
    list(freeId('bob_4821'));
    expect(await restore()).toBe(SEARCH.ONE);
    expect(await rowOf()).toMatchObject({title: 'Valu ID found'});
  });

  it('no server answer (offline, a refused read, an answer of another form), the chain says none or does not answer: "Waiting for a connection." with "Try again"; no Create row', async () => {
    const replies = [
      () => Promise.reject(new Error('Network Error')),
      async () => ({reply: {success: false, error: 'Something failed'}}),
      async () => ({reply: {success: true, data: {}}}),
      async () => ({reply: {success: true, data: {identity: {provisioning: 'queued', linked: false}}}}),
    ];
    for (const reply of replies) {
      for (const chainAnswers of [true, false]) {
        await clearProfileLook(HASH);
        resetValuIdSearch();
        mockAttestationStatus.mockImplementation(reply);
        if (chainAnswers) {
          mockGetIdentitiesWithAddress.mockImplementation(async () => ({result: listed}));
          list();
        } else chainOffline();
        expect(await restore()).toBe(SEARCH.UNKNOWN);
        const row = await rowOf();
        expect(row).toMatchObject(WAITING);
        expect(row.sheet.primary).toEqual({label: 'Try again', action: 'retry'});
        await noOffer();
      }
    }
    // "Try again" with the server back: the Create row.
    mockAttestationStatus.mockImplementation(async () => serverSays(null));
    mockGetIdentitiesWithAddress.mockImplementation(async () => ({result: listed}));
    list();
    expect(await runValuIdSearch({getState, now: () => NOW + 1000}, {reason: 'retry'}, deps())).toBe(SEARCH.NONE);
    expect(await rowOf()).toMatchObject({title: 'Create your Valu ID'});
  });

  it('HTTP 429 (too many sign-ins from this address) counts as no answer', async () => {
    const tooMany = Object.assign(new Error('Too many requests to the Valu server. Please wait a moment and try again.'), {response: {status: 429}});
    mockAttestationStatus.mockRejectedValue(tooMany);
    expect(await askServerForValuId({sessionScoped: true, accountHash: HASH, sessionEpoch: 1}, 'VRSCTEST')).toBe(SERVER.UNKNOWN);
    list();
    expect(await restore()).toBe(SEARCH.UNKNOWN);
    expect(await rowOf()).toMatchObject(WAITING);
    await noOffer();
  });

  it('a server read that hangs ends after SERVER_LIMIT_MS, inside the search limit: no answer', async () => {
    expect(SERVER_LIMIT_MS).toBeLessThan(SEARCH_LIMIT_MS);
    list();
    jest.useFakeTimers();
    try {
      mockAttestationStatus.mockImplementation(() => new Promise(() => {}));
      const run = restore();
      let answer = null;
      run.then(a => (answer = a));
      await jest.advanceTimersByTimeAsync(SERVER_LIMIT_MS - 100);
      expect(answer).toBeNull();
      await jest.advanceTimersByTimeAsync(200);
      expect(answer).toBe(SEARCH.UNKNOWN);
    } finally {
      jest.useRealTimers();
    }
    expect(await rowOf()).toMatchObject(WAITING);
    await noOffer();
  });

  it('a new user, a Skip offer and a profile with an ID record never trigger the server read', async () => {
    list();
    welcome = {kind: 'created', at: 1};
    expect(await restore()).toBeNull();
    welcome = {kind: 'restored', at: 1};
    await writeValuId(HASH, {fqn: 'x_1234.valuid@', label: 'x_1234', identityAddress: 'iX', network: 'VRSCTEST', status: 'registering'});
    expect(await restore()).toBeNull();
    await writeValuId(HASH, null);
    await setValuIdOffer(HASH);
    expect(await restore()).toBeNull();
    expect(mockAttestationStatus).not.toHaveBeenCalled();
  });

  it('the server is asked once per trigger, not on each quiet re-search while it says registered; none and committed again after the gap; no answer on the next trigger', async () => {
    // None: one read for two callers at once; again with the quiet re-search after RECHECK_GAP_MS
    // (review 2026-12-18), never within it; not on the press with no Valu session.
    list();
    const [a, b] = await Promise.all([restore(), runValuIdSearch({getState, now: () => NOW}, {reason: 'focus'}, deps())]);
    expect([a, b]).toEqual([SEARCH.NONE, SEARCH.NONE]);
    expect(mockAttestationStatus).toHaveBeenCalledTimes(1);
    await runValuIdSearch({getState, now: () => NOW + RECHECK_GAP_MS}, {reason: 'focus'}, deps());
    await runValuIdSearch({getState, now: () => NOW + RECHECK_GAP_MS * 2}, {reason: 'foreground'}, deps());
    expect(await searchBeforeOffer({getState, now: () => NOW + RECHECK_GAP_MS * 3}, deps())).toBe('go');
    expect(mockGetIdentitiesWithAddress).toHaveBeenCalledTimes(4);
    expect(mockAttestationStatus).toHaveBeenCalledTimes(3);
    // Registered: the same.
    await clearProfileLook(HASH);
    resetValuIdSearch();
    mockAttestationStatus.mockClear();
    mockAttestationStatus.mockImplementation(async () => serverSays('registered'));
    expect(await restore()).toBe(SEARCH.HAS);
    await runValuIdSearch({getState, now: () => NOW + RECHECK_GAP_MS}, {reason: 'focus'}, deps());
    await runValuIdSearch({getState, now: () => NOW + RECHECK_GAP_MS * 2}, {reason: 'foreground'}, deps());
    expect(mockAttestationStatus).toHaveBeenCalledTimes(1);
    // Committed: asked again with the quiet search, never within RECHECK_GAP_MS.
    await clearProfileLook(HASH);
    resetValuIdSearch();
    mockAttestationStatus.mockClear();
    mockAttestationStatus.mockImplementation(async () => serverSays('committed'));
    expect(await restore()).toBe(SEARCH.MAKING);
    for (const reason of ['focus', 'foreground', 'start', 'retry', 'online']) {
      await runValuIdSearch({getState, now: () => NOW + RECHECK_GAP_MS - 1}, {reason}, deps());
    }
    expect(mockAttestationStatus).toHaveBeenCalledTimes(1);
    expect(await runValuIdSearch({getState, now: () => NOW + RECHECK_GAP_MS}, {reason: 'focus'}, deps())).toBe(SEARCH.MAKING);
    expect(mockAttestationStatus).toHaveBeenCalledTimes(2);
    // No answer: the gaps of an unknown answer (a focus after SEARCH_GAP_MS; "Try again" at once).
    await clearProfileLook(HASH);
    resetValuIdSearch();
    mockAttestationStatus.mockClear();
    serverOffline();
    expect(await restore()).toBe(SEARCH.UNKNOWN);
    await runValuIdSearch({getState, now: () => NOW + SEARCH_GAP_MS - 1}, {reason: 'focus'}, deps());
    expect(mockAttestationStatus).toHaveBeenCalledTimes(1);
    await runValuIdSearch({getState, now: () => NOW + SEARCH_GAP_MS}, {reason: 'focus'}, deps());
    expect(mockAttestationStatus).toHaveBeenCalledTimes(2);
    await runValuIdSearch({getState, now: () => NOW + SEARCH_GAP_MS + 1}, {reason: 'retry'}, deps());
    expect(mockAttestationStatus).toHaveBeenCalledTimes(3);
  });

  it('a profile switch during the server read writes nothing; back on the profile, the next trigger asks again', async () => {
    list();
    let release;
    mockAttestationStatus.mockImplementationOnce(() => new Promise(r => (release = () => r(serverSays('committed')))));
    const run = restore();
    await new Promise(r => setTimeout(r, 20));
    mockState = stateFor(account(HASH_B, {address: OTHER_WALLET}), 2);
    release();
    expect(await run).toBeNull();
    expect(valuIdSearchOf(HASH)).toBeNull();
    expect(valuIdSearchOf(HASH_B)).toBeNull();
    expect(await readProfileLook(HASH)).toBeNull();
    expect(await readProfileLook(HASH_B)).toBeNull();
    mockState = stateFor(account(), 3);
    mockAttestationStatus.mockImplementation(async () => serverSays('committed'));
    expect(await runValuIdSearch({getState, now: () => NOW + 1000}, {reason: 'focus'}, deps())).toBe(SEARCH.MAKING);
    expect(mockAttestationStatus).toHaveBeenCalledTimes(2);
  });

  it('the network: the read is bound to the profile and session of the search; a server context of another network is not asked (no answer)', async () => {
    list();
    expect(await restore()).toBe(SEARCH.NONE);
    expect(mockAttestationStatus).toHaveBeenCalledWith({sessionScope: expect.objectContaining({sessionScoped: true, accountHash: HASH, sessionEpoch: 1})});
    await clearProfileLook(HASH);
    resetValuIdSearch();
    mockAttestationStatus.mockClear();
    mockValuNetwork = 'VRSC';
    expect(await restore()).toBe(SEARCH.UNKNOWN);
    expect(mockAttestationStatus).not.toHaveBeenCalled();
    expect(await rowOf()).toMatchObject(WAITING);
  });

  it('a wallet whose ID is being made or exists starts no claim: the press stays on Home, Continue starts nothing', async () => {
    for (const reply of [serverSays('committed'), serverSays('registered')]) {
      await clearProfileLook(HASH);
      resetValuIdSearch();
      mockAttestationStatus.mockImplementation(async () => reply);
      list();
      await restore();
      expect(idFoundBeforeClaim({getState})).toBe(true);
      expect(await searchBeforeOffer({getState, now: () => NOW + RECHECK_GAP_MS}, deps())).toBe('found');
    }
  });

  // Review of the server answer (2026-12-18).
  it('an offer row set earlier, then committed, then no server answer: no Create row comes back', async () => {
    list();
    expect(await restore()).toBe(SEARCH.NONE);
    expect(await rowOf()).toMatchObject({title: 'Create your Valu ID'});
    // A new app run: the server now says the ID is being made (a request from another phone).
    resetValuIdSearch();
    mockAttestationStatus.mockImplementation(async () => serverSays('committed'));
    expect(await runValuIdSearch({getState, now: () => NOW + 1000}, {reason: 'start'}, deps())).toBe(SEARCH.MAKING);
    expect(await rowOf()).toMatchObject(MAKING);
    // The next quiet search: the server does not answer.
    serverOffline();
    expect(await runValuIdSearch({getState, now: () => NOW + 1000 + RECHECK_GAP_MS}, {reason: 'focus'}, deps())).toBe(SEARCH.UNKNOWN);
    expect(await rowOf(NOW + 1000 + RECHECK_GAP_MS)).toMatchObject(WAITING);
    // The chain does not answer either, with a server "none" kept: still no Create row.
    resetValuIdSearch();
    mockAttestationStatus.mockImplementation(async () => serverSays(null));
    expect(await runValuIdSearch({getState, now: () => NOW + 2000}, {reason: 'start'}, deps())).toBe(SEARCH.NONE);
    chainOffline();
    expect(await runValuIdSearch({getState, now: () => NOW + 2000 + RECHECK_GAP_MS}, {reason: 'focus'}, deps())).toBe(SEARCH.UNKNOWN);
    expect(await rowOf()).toMatchObject(WAITING);
  });

  it('"none" only for linked false (with no job or a failed one); linked missing or of another form is no answer', async () => {
    const scope = {sessionScoped: true, accountHash: HASH, sessionEpoch: 1};
    const says = identity => async () => ({reply: {success: true, data: {identity}}});
    for (const [identity, answer] of [
      [{provisioning: null, linked: false}, SERVER.NONE],
      [{provisioning: 'failed', linked: false}, SERVER.NONE],
      [{provisioning: null}, SERVER.UNKNOWN],
      [{provisioning: 'failed'}, SERVER.UNKNOWN],
      [{provisioning: null, linked: 'false'}, SERVER.UNKNOWN],
      [{provisioning: null, linked: null}, SERVER.UNKNOWN],
      [{provisioning: null, linked: 0}, SERVER.UNKNOWN],
    ]) {
      mockAttestationStatus.mockImplementation(says(identity));
      expect([identity, await askServerForValuId(scope, 'VRSCTEST')]).toEqual([identity, answer]);
    }
    mockAttestationStatus.mockImplementation(says({provisioning: null}));
    list();
    expect(await restore()).toBe(SEARCH.UNKNOWN);
    expect(await rowOf()).toMatchObject(WAITING);
    await noOffer();
  });

  it('a lock during a search starts no second server read while signed out; no search starts while signed out', async () => {
    list();
    let release;
    mockAttestationStatus.mockImplementationOnce(() => new Promise(r => (release = () => r(serverSays(null)))));
    const run = restore();
    await new Promise(r => setTimeout(r, 20));
    // The lock: signed out, a new session; the account is still there during the teardown.
    mockState = {...mockState, authentication: {...mockState.authentication, signedIn: false, sessionEpoch: 2}};
    release();
    expect(await run).toBeNull();
    await new Promise(r => setTimeout(r, 20));
    expect(mockAttestationStatus).toHaveBeenCalledTimes(1);
    expect(mockGetIdentitiesWithAddress).toHaveBeenCalledTimes(1);
    for (const reason of ['start', 'focus', 'retry', 'online', 'restore']) {
      expect(await runValuIdSearch({getState, now: () => NOW + 1000}, {reason}, deps())).toBeNull();
    }
    expect(await searchBeforeOffer({getState, now: () => NOW + RECHECK_GAP_MS}, deps())).toBe('go');
    expect(mockAttestationStatus).toHaveBeenCalledTimes(1);
    expect(mockGetIdentitiesWithAddress).toHaveBeenCalledTimes(1);
    // Signed in again: the search runs.
    mockState = stateFor(account(), 3);
    expect(await runValuIdSearch({getState, now: () => NOW + 2000}, {reason: 'focus'}, deps())).toBe(SEARCH.NONE);
    expect(mockAttestationStatus).toHaveBeenCalledTimes(2);
  });

  it('a profile with no welcome record (a creation stopped before it was written) or another kind: the chain search only, no server read; none shows no row', async () => {
    list();
    let t = NOW;
    for (const record of [null, undefined, {}, {kind: 'something', at: 1}]) {
      resetValuIdSearch();
      welcome = record;
      t += 1000;
      expect(await runValuIdSearch({getState, now: () => t}, {reason: 'start'}, deps())).toBe(SEARCH.NONE);
      expect(await rowOf(t)).toBeNull();
      await noOffer();
      // The quiet re-search shows no busy row while it runs.
      let release;
      mockGetIdentitiesWithAddress.mockImplementationOnce(() => new Promise(r => (release = () => r({result: []}))));
      const run = runValuIdSearch({getState, now: () => t + RECHECK_GAP_MS}, {reason: 'focus'}, deps());
      await new Promise(r => setTimeout(r, 20));
      expect(await rowOf(t)).toBeNull();
      release();
      expect(await run).toBe(SEARCH.NONE);
      for (const reason of ['retry', 'online']) expect(await runValuIdSearch({getState, now: () => t + RECHECK_GAP_MS}, {reason}, deps())).toBe(SEARCH.NONE);
    }
    expect(mockAttestationStatus).not.toHaveBeenCalled();
    // Found on the chain: as for any profile.
    list(freeId('bob_4821'));
    expect(await runValuIdSearch({getState, now: () => t + RECHECK_GAP_MS * 2}, {reason: 'focus'}, deps())).toBe(SEARCH.ONE);
    expect(mockAttestationStatus).not.toHaveBeenCalled();
    // Imported: the server is asked.
    await clearProfileLook(HASH);
    resetValuIdSearch();
    list();
    welcome = {kind: 'imported', at: 1};
    expect(await restore()).toBe(SEARCH.NONE);
    expect(mockAttestationStatus).toHaveBeenCalledTimes(1);
  });

  it('a kept server "none" is asked again with the quiet re-search (at most every RECHECK_GAP_MS): a request made on another phone shows', async () => {
    list();
    expect(await restore()).toBe(SEARCH.NONE);
    expect(await rowOf()).toMatchObject({title: 'Create your Valu ID'});
    // Another phone starts a request.
    mockAttestationStatus.mockImplementation(async () => serverSays('committed'));
    for (const reason of ['start', 'focus', 'foreground']) {
      expect(await runValuIdSearch({getState, now: () => NOW + RECHECK_GAP_MS - 1}, {reason}, deps())).toBe(SEARCH.NONE);
    }
    expect(mockAttestationStatus).toHaveBeenCalledTimes(1);
    expect(await runValuIdSearch({getState, now: () => NOW + RECHECK_GAP_MS}, {reason: 'focus'}, deps())).toBe(SEARCH.MAKING);
    expect(mockAttestationStatus).toHaveBeenCalledTimes(2);
    expect(await rowOf()).toMatchObject(MAKING);
    expect(idFoundBeforeClaim({getState})).toBe(true);
  });

  it('the press on "Create your Valu ID" asks the server again only with a Valu session (no new sign-in)', async () => {
    list();
    expect(await restore()).toBe(SEARCH.NONE);
    mockAttestationStatus.mockImplementation(async () => serverSays('committed'));
    // No session: the chain alone, the step opens.
    expect(await searchBeforeOffer({getState, now: () => NOW + OFFER_CHECK_FRESH_MS}, deps())).toBe('go');
    expect(mockAttestationStatus).toHaveBeenCalledTimes(1);
    expect(mockGetIdentitiesWithAddress).toHaveBeenCalledTimes(2);
    // A session of this profile on its network: asked; being made: the step stays closed.
    mockHasSession.mockReturnValue(true);
    expect(await searchBeforeOffer({getState, now: () => NOW + OFFER_CHECK_FRESH_MS * 2}, deps())).toBe('found');
    expect(mockAttestationStatus).toHaveBeenCalledTimes(2);
    expect(mockHasSession).toHaveBeenCalledWith('VRSCTEST', expect.objectContaining({sessionScoped: true, accountHash: HASH, sessionEpoch: 1}));
    expect(await rowOf()).toMatchObject(MAKING);
  });
});

// One free Valu ID and one identity check per app (review 2026-12-19): what the search learned that
// is not in an ID record is kept as two booleans per profile (state/oneIdMarks.js), so the rules of
// state/oneIdPerApp.js still count it after an app restart (the search state is memory only).
describe('the one-per-app marks of the search (state/oneIdMarks.js)', () => {
  const {readOneIdMarks, oneIdMarksKey} = require('../oneIdMarks');
  const {profilesHaveValuId} = require('../useOneIdPerApp');
  const restore = (at = NOW) => runValuIdSearch({getState, now: () => at}, {reason: 'restore'}, deps());
  const restart = () => resetValuIdSearch();
  const settle = () => new Promise(r => setTimeout(r, 0));
  const pending = {reviewStatus: 'pending', reviewAnswer: null, reviewRejectType: null, reasonCode: null};

  it('"making" or "has" from the server, or several IDs found and not chosen: kept after a restart; a real "none" removes it', async () => {
    for (const reply of [serverSays('committed'), serverSays('registered')]) {
      await AsyncStorage.clear();
      restart();
      mockAttestationStatus.mockImplementation(async () => reply);
      list();
      await restore();
      await settle();
      restart();
      expect(valuIdSearchOf(HASH)).toBeNull();
      expect(await readOneIdMarks(HASH)).toEqual({hasId: true, hasCheck: false});
      expect(await profilesHaveValuId([account(HASH)], 'VRSCTEST')).toBe(true);
      // Per network.
      expect(await profilesHaveValuId([account(HASH)], 'VRSC')).toBe(false);
    }
    await AsyncStorage.clear();
    restart();
    list(freeId('bob_4821'), freeId('ann_1111'));
    expect(await restore()).toBe(SEARCH.SEVERAL);
    await settle();
    restart();
    expect(await readOneIdMarks(HASH)).toMatchObject({hasId: true});
    // Then the chain and the server say none (the IDs were given away): the mark goes.
    list();
    mockAttestationStatus.mockImplementation(async () => serverSays(null));
    expect(await restore()).toBe(SEARCH.NONE);
    await settle();
    expect(await readOneIdMarks(HASH)).toEqual({hasId: false, hasCheck: false});
    expect(await AsyncStorage.getItem(oneIdMarksKey(HASH))).toBeNull();
  });

  it('no answer keeps the mark (never removed on a guess)', async () => {
    mockAttestationStatus.mockImplementation(async () => serverSays('committed'));
    list();
    await restore();
    await settle();
    restart();
    mockGetIdentitiesWithAddress.mockRejectedValue(new Error('Network Error'));
    mockAttestationStatus.mockRejectedValue(new Error('Network Error'));
    expect(await restore()).toBe(SEARCH.UNKNOWN);
    await settle();
    expect(await readOneIdMarks(HASH)).toMatchObject({hasId: true});
  });

  it('the identity check of the same server reply: kept as hasCheck (no other field); "not started" removes it; no extra server call', async () => {
    mockAttestationStatus.mockImplementation(async () => ({reply: {success: true, data: {identity: {provisioning: null, linked: false}, review: pending}}}));
    list();
    await restore();
    await settle();
    expect(mockAttestationStatus).toHaveBeenCalledTimes(1);
    restart();
    expect(await readOneIdMarks(HASH)).toEqual({hasId: false, hasCheck: true});
    expect(JSON.parse(await AsyncStorage.getItem(oneIdMarksKey(HASH)))).toEqual({hasId: false, hasCheck: true});
    // An approved check (the HumanPass) counts too.
    await AsyncStorage.clear();
    mockAttestationStatus.mockImplementation(async () => ({
      reply: {success: true, data: {identity: {provisioning: null, linked: false}, review: {...pending, reviewStatus: 'completed', reviewAnswer: 'GREEN'}}},
    }));
    await restore();
    await settle();
    expect(await readOneIdMarks(HASH)).toMatchObject({hasCheck: true});
    restart();
    mockAttestationStatus.mockImplementation(async () => ({reply: {success: true, data: {identity: {provisioning: null, linked: false}, review: null}}}));
    await restore();
    await settle();
    expect(await readOneIdMarks(HASH)).toMatchObject({hasCheck: false});
  });

  it('removed with the profile (clearProfileLook)', async () => {
    mockAttestationStatus.mockImplementation(async () => ({reply: {success: true, data: {identity: {provisioning: 'committed', linked: false}, review: pending}}}));
    list();
    await restore();
    await settle();
    expect(await readOneIdMarks(HASH)).toEqual({hasId: true, hasCheck: true});
    await clearProfileLook(HASH);
    expect(await AsyncStorage.getItem(oneIdMarksKey(HASH))).toBeNull();
  });
});
