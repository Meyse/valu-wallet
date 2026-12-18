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
jest.mock('../../../utils/services/ValuProvider', () => ({checkAttestationStatus: jest.fn(() => Promise.reject(new Error('offline')))}));
jest.mock('../../../utils/api/channels/verusid/callCreators', () => ({getIdentity: jest.fn(() => Promise.reject(new Error('use deps.getIdentity')))}));

const mockTestCoin = {id: 'VRSCTEST', system_id: 'iJhCezBExJHvtyH3fGhNnt2NhU4Ztkf2yq', currency_id: 'iJhCezBExJHvtyH3fGhNnt2NhU4Ztkf2yq', testnet: true};
const mockMainCoin = {id: 'VRSC', system_id: 'i5w5MuNik5NtLcYmNzcvaoixooEebB6MGV', currency_id: 'i5w5MuNik5NtLcYmNzcvaoixooEebB6MGV'};

import AsyncStorage from '@react-native-async-storage/async-storage';
import {R_ADDR_VERSION, toBase58Check} from 'verus-typescript-primitives';
import {FREE_ID, freeIdAddress} from '../../credentials/freeValuId';
import {
  SEARCH,
  SEARCH_GAP_MS,
  chooseValuId,
  findProfileValuIds,
  readySheetValuId,
  resetValuIdSearch,
  runValuIdSearch,
  searchDue,
  valuIdSearchOf,
} from '../valuIdSearch';
import {readProfileLook, readValuId, resetProfileLookCache, setValuIdOffer, writeValuId} from '../profileLook';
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

  it('unknown when the identity read of a candidate does not answer (the count is not known)', async () => {
    list(freeId('bob_4821'), freeId('ann_5555'));
    const flaky = jest.fn(async (systemId, address) => (address === freeIdAddress('ann_5555', 'VRSCTEST') ? {error: {code: -1, message: 'timeout'}} : getIdentity(systemId, address)));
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

  it('"Use this ID" offline: waiting for a connection; "Try again" searches again, also after a quiet search', async () => {
    await setValuIdOffer(HASH, {from: 'search'});
    const a = freeId('alpha_1111');
    const b = freeId('beta_2222');
    list(a, b);
    expect(await runValuIdSearch({getState}, {reason: 'start'}, deps())).toBe(SEARCH.SEVERAL);
    const offline = jest.fn(async () => ({error: {code: -1, message: 'timeout'}}));
    expect(await chooseValuId({getState}, a.identityaddress, deps({getIdentity: offline}))).toBe(SEARCH.UNKNOWN);
    mockGetIdentitiesWithAddress.mockClear();
    expect(await runValuIdSearch({getState}, {reason: 'retry'}, deps())).toBe(SEARCH.SEVERAL);
    expect(mockGetIdentitiesWithAddress).toHaveBeenCalledTimes(1);
  });

  it('none: the offer of Skip is set (from the search); Home shows "Create your Valu ID"', async () => {
    list();
    expect(await runValuIdSearch({getState, now: () => NOW}, {}, deps())).toBe(SEARCH.NONE);
    const look = await readProfileLook(HASH);
    expect(look).toMatchObject({idOffer: true, idOfferFrom: 'search', valuId: null});
    expect(homeValuIdRow(look, NOW, null, valuIdSearchOf(HASH))).toMatchObject({state: 'offer', title: 'Create your Valu ID', line: 'Choose your address any time.'});
  });

  it('none, then: not again in this app run; once more (silently) at the next app start, which can still find the ID', async () => {
    list();
    await runValuIdSearch({getState, now: () => NOW}, {}, deps());
    mockGetIdentitiesWithAddress.mockClear();
    expect(await runValuIdSearch({getState, now: () => NOW + SEARCH_GAP_MS * 10}, {reason: 'focus'}, deps())).toBe(SEARCH.NONE);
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

  it('a quiet search (after "none") that gets no answer keeps the offer row and tries again on the next focus', async () => {
    await setValuIdOffer(HASH, {from: 'search'});
    let t = NOW;
    mockGetIdentitiesWithAddress.mockRejectedValue(new Error('offline'));
    expect(await runValuIdSearch({getState, now: () => t}, {reason: 'start'}, deps())).toBe(SEARCH.UNKNOWN);
    expect(homeValuIdRow(await readProfileLook(HASH), t, null, valuIdSearchOf(HASH)).title).toBe('Create your Valu ID');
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
