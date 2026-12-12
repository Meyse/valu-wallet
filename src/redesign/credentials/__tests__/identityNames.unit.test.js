jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);
import {__resetIdentityNamesForTests, knownIdentityName, lookupIdentityName, rememberIdentityName} from '../identityNames';
import {leafValueKind, plainTypeWord} from '../credentialFormat';

jest.mock('../../../utils/fullyqualifiedname', () => ({convertFqnToDisplayFormat: v => v}));
// The rules of the names (when a name is kept, changed, dropped) against an in-memory store per
// account hash. The real store (an encrypted AsyncStorage record per account) is tested in
// issuerNameCache.unit.test.js.
const mockStored = new Map(); // account hash -> {key: {name, at}}
const mockRead = {gate: null}; // a promise: the read of the record waits for it
jest.mock('../identityNameStore', () => ({
  readStoredNames: async hash => {
    // The record as it was when the read started; the answer comes when the gate opens.
    const snapshot = {...(mockStored.get(hash) || {})};
    if (mockRead.gate) await mockRead.gate;
    return snapshot;
  },
  changeStoredNames: async (hash, changes) => {
    const next = {...(mockStored.get(hash) || {})};
    for (const [key, e] of Object.entries(changes)) {
      if (e === null) delete next[key];
      else next[key] = e;
    }
    mockStored.set(hash, next);
  },
  removeStoredNames: async hash => {
    mockStored.delete(hash);
  },
  dropPlainStoredNames: async () => {},
  __resetPlainCleanupForTests: () => {},
}));
// The account's record, or null when it holds no name.
const storedRecord = hash => (Object.keys(mockStored.get(hash) || {}).length ? mockStored.get(hash) : null);

const SYS = 'iJhCezBExJHvtyH3fGhNnt2NhU4Ztkf2yq';
const ID = 'iQa13cLx5a4bB9nnd8EZPigrqLTsn75VrF';

describe('identity names', () => {
  beforeEach(() => __resetIdentityNamesForTests());

  it('looks a name up once and keeps it in memory', async () => {
    const lookup = jest.fn(async () => 'test2.VRSCTEST@');
    expect(await lookupIdentityName(SYS, ID, lookup)).toBe('test2.VRSCTEST@');
    expect(await lookupIdentityName(SYS, ID, lookup)).toBe('test2.VRSCTEST@');
    expect(lookup).toHaveBeenCalledTimes(1);
    expect(knownIdentityName(SYS, ID)).toBe('test2.VRSCTEST@');
  });

  it('gives null when the lookup fails, and tries again later', async () => {
    const failing = jest.fn(async () => {
      throw new Error('offline');
    });
    expect(await lookupIdentityName(SYS, ID, failing)).toBeNull();
    expect(knownIdentityName(SYS, ID)).toBeNull();
    const ok = jest.fn(async () => 'test2.VRSCTEST@');
    expect(await lookupIdentityName(SYS, ID, ok)).toBe('test2.VRSCTEST@');
  });

  it('does not look up a value that is not an i-address', async () => {
    const lookup = jest.fn();
    expect(await lookupIdentityName(SYS, 'test2.VRSCTEST@', lookup)).toBeNull();
    expect(lookup).not.toHaveBeenCalled();
  });

  it('keeps a checked name, never an i-address as a name', () => {
    rememberIdentityName(SYS, ID, ID);
    expect(knownIdentityName(SYS, ID)).toBeNull();
    rememberIdentityName(SYS, ID, 'test2.VRSCTEST@');
    expect(knownIdentityName(SYS, ID)).toBe('test2.VRSCTEST@');
  });
});

describe('share list values', () => {
  it('shows the attestation type as a plain word', () => {
    expect(plainTypeWord('pass/humanpass')).toBe('Pass');
    expect(plainTypeWord('credential/passport')).toBe('Credential');
    expect(plainTypeWord('')).toBe('');
  });
  it('marks the recipient as an identity', () => {
    const {IDENTITY_ATTESTATION_RECIPIENT, ATTESTATION_TYPE} = require('verus-typescript-primitives');
    expect(leafValueKind(IDENTITY_ATTESTATION_RECIPIENT.vdxfid)).toBe('identity');
    expect(leafValueKind(ATTESTATION_TYPE.vdxfid)).toBe('type');
    expect(leafValueKind('iSomethingElse')).toBe('plain');
  });
});

// Issuer names kept on the device (identityNameStore.js): display only, per account, checked again.
describe('stored issuer names', () => {
  const names = require('../identityNames');
  const ACCOUNT = 'accountA';
  const OTHER = 'accountB';
  const KEY = `${SYS}:${ID}`;
  const storedOf = async account => storedRecord(account);
  const settle = () => new Promise(r => setImmediate(r));

  beforeEach(async () => {
    names.__resetIdentityNamesForTests();
    mockStored.clear();
  });

  it('miss: nothing shown but the i-address until the lookup; then the name is kept for the account', async () => {
    await names.loadStoredIdentityNames(ACCOUNT);
    expect(names.knownIdentityName(SYS, ID)).toBeNull();
    await names.lookupIdentityName(SYS, ID, async () => ({name: 'test2.VRSCTEST@', revoked: false}), {persist: true});
    await settle();
    expect(await storedOf(ACCOUNT)).toEqual({[KEY]: {name: 'test2.VRSCTEST@', at: expect.any(Number)}});
  });

  it('hit: after a restart the stored name is there before any lookup, and is still looked up again', async () => {
    mockStored.set(ACCOUNT, {[KEY]: {name: 'test2.VRSCTEST@', at: 1}});
    await names.loadStoredIdentityNames(ACCOUNT);
    expect(names.knownIdentityName(SYS, ID)).toBe('test2.VRSCTEST@');
    const lookup = jest.fn(async () => ({name: 'test2.VRSCTEST@', revoked: false}));
    await names.lookupIdentityName(SYS, ID, lookup, {persist: true});
    expect(lookup).toHaveBeenCalledTimes(1);
    // A failed lookup keeps the stored name for display.
    names.__resetIdentityNamesForTests();
    await names.loadStoredIdentityNames(ACCOUNT);
    await names.lookupIdentityName(SYS, ID, async () => null, {persist: true});
    expect(names.knownIdentityName(SYS, ID)).toBe('test2.VRSCTEST@');
  });

  it('changed name: the live answer is shown and replaces the stored one', async () => {
    mockStored.set(ACCOUNT, {[KEY]: {name: 'old@', at: 1}});
    await names.loadStoredIdentityNames(ACCOUNT);
    await names.lookupIdentityName(SYS, ID, async () => ({name: 'new@', revoked: false}));
    await settle();
    expect(names.knownIdentityName(SYS, ID)).toBe('new@');
    expect((await storedOf(ACCOUNT))[KEY].name).toBe('new@');
  });

  it('no such identity: the i-address is shown and the stored name goes', async () => {
    mockStored.set(ACCOUNT, {[KEY]: {name: 'old@', at: 1}});
    await names.loadStoredIdentityNames(ACCOUNT);
    expect(await names.lookupIdentityName(SYS, ID, async () => ({name: null}))).toBeNull();
    await settle();
    expect(names.knownIdentityName(SYS, ID)).toBeNull();
    expect(await storedOf(ACCOUNT)).toBeNull();
  });

  it('revoked: shown as the live lookup gives it, never kept, and dropped from the store', async () => {
    mockStored.set(ACCOUNT, {[KEY]: {name: 'test2.VRSCTEST@', at: 1}});
    await names.loadStoredIdentityNames(ACCOUNT);
    await names.lookupIdentityName(SYS, ID, async () => ({name: 'test2.VRSCTEST@', revoked: true}), {persist: true});
    await settle();
    expect(await storedOf(ACCOUNT)).toBeNull();
    // A revoked identity looked up the first time is not kept either.
    names.__resetIdentityNamesForTests();
    await names.loadStoredIdentityNames(ACCOUNT);
    await names.lookupIdentityName(SYS, ID, async () => ({name: 'test2.VRSCTEST@', revoked: true}), {persist: true});
    await settle();
    expect(await storedOf(ACCOUNT)).toBeNull();
  });

  it('per account: another account does not show the names, and nothing is written after a removal', async () => {
    mockStored.set(ACCOUNT, {[KEY]: {name: 'a@', at: 1}});
    mockStored.set(OTHER, {[`${SYS}:${SYS}`]: {name: 'b@', at: 1}});
    await names.loadStoredIdentityNames(ACCOUNT);
    expect(names.knownIdentityName(SYS, ID)).toBe('a@');
    await names.loadStoredIdentityNames(OTHER);
    expect(names.knownIdentityName(SYS, ID)).toBeNull();
    await names.loadStoredIdentityNames(ACCOUNT);
    await names.forgetStoredIdentityNames(ACCOUNT);
    expect(names.knownIdentityName(SYS, ID)).toBeNull();
    // The record is deleted with the account.
    expect(storedRecord(ACCOUNT)).toBeNull();
    await names.lookupIdentityName(SYS, ID, async () => ({name: 'a@', revoked: false}), {persist: true});
    await settle();
    expect(storedRecord(ACCOUNT)).toBeNull();
    expect(storedRecord(OTHER)).toEqual({[`${SYS}:${SYS}`]: {name: 'b@', at: 1}});
  });
});

describe('stored issuer names after review', () => {
  const names = require('../identityNames');
  const KEY = `${SYS}:${ID}`;
  const settle = () => new Promise(r => setImmediate(r));
  beforeEach(async () => {
    names.__resetIdentityNamesForTests();
    mockStored.clear();
  });

  it('a lookup that ends after an account switch writes nothing into the other account', async () => {
    await names.loadStoredIdentityNames('accountA');
    let answer;
    const slow = names.lookupIdentityName(SYS, ID, () => new Promise(r => (answer = r)), {persist: true});
    await settle();
    await names.loadStoredIdentityNames('accountB');
    answer({name: 'a@', revoked: false});
    await slow;
    await settle();
    expect(storedRecord('accountA')).toBeNull();
    expect(storedRecord('accountB')).toBeNull();
  });

  it('"no identity" or "revoked" before the stored names are read still removes the stored name', async () => {
    for (const answer of [{name: null}, {name: 'a@', revoked: true}]) {
      names.__resetIdentityNamesForTests();
      mockStored.set('accountA', {[KEY]: {name: 'a@', at: 1}});
      let open;
      mockRead.gate = new Promise(r => (open = r));
      const load = names.loadStoredIdentityNames('accountA');
      await names.lookupIdentityName(SYS, ID, async () => answer, {persist: true});
      open();
      await load;
      mockRead.gate = null;
      await settle();
      expect(storedRecord('accountA')).toBeNull();
    }
    // The older read does not bring the name back: a later live answer of the same name is kept.
    names.__resetIdentityNamesForTests();
    mockStored.set('accountA', {[KEY]: {name: 'a@', at: 1}});
    let open;
    mockRead.gate = new Promise(r => (open = r));
    const load = names.loadStoredIdentityNames('accountA');
    await names.lookupIdentityName(SYS, ID, async () => ({name: null}), {persist: true});
    open();
    await load;
    mockRead.gate = null;
    await settle();
    expect(storedRecord('accountA')).toBeNull();
    await names.lookupIdentityName(SYS, ID, async () => ({name: 'a@', revoked: false}), {persist: true});
    await settle();
    expect(storedRecord('accountA')).toEqual({[KEY]: {name: 'a@', at: expect.any(Number)}});
  });

  it('a name remembered from a signature check does not stop the live check of a stored name', async () => {
    mockStored.set('accountA', {[KEY]: {name: 'a@', at: 1}});
    await names.loadStoredIdentityNames('accountA');
    names.rememberIdentityName(SYS, ID, 'a@');
    const lookup = jest.fn(async () => ({name: 'a@', revoked: true}));
    await names.lookupIdentityName(SYS, ID, lookup, {persist: true});
    await settle();
    expect(lookup).toHaveBeenCalledTimes(1);
    expect(storedRecord('accountA')).toBeNull();
  });

  it('a name remembered under one account is checked live again when the next account has it stored', async () => {
    await names.loadStoredIdentityNames('accountA');
    names.rememberIdentityName(SYS, ID, 'a@');
    mockStored.set('accountB', {[KEY]: {name: 'a@', at: 1}});
    await names.loadStoredIdentityNames('accountB');
    const lookup = jest.fn(async () => ({name: 'a@', revoked: true}));
    await names.lookupIdentityName(SYS, ID, lookup, {persist: true});
    await settle();
    expect(lookup).toHaveBeenCalledTimes(1);
    expect(storedRecord('accountB')).toBeNull();
  });

  it('an issuer first looked up for display only is kept when an issuer screen asks', async () => {
    await names.loadStoredIdentityNames('accountA');
    await names.lookupIdentityName(SYS, ID, async () => ({name: 'a@', revoked: false}));
    await settle();
    expect(storedRecord('accountA')).toBeNull();
    await names.lookupIdentityName(SYS, ID, jest.fn(), {persist: true});
    await settle();
    expect(storedRecord('accountA')[KEY].name).toBe('a@');
  });
});

jest.mock('../../../utils/vrpc/vrpcInterface', () => ({__esModule: true, default: {initEndpoint: () => {}}}));
jest.mock('../../../utils/CoinData/CoinDirectory', () => ({CoinDirectory: {getBasicCoinObj: () => ({system_id: 'iJhCezBExJHvtyH3fGhNnt2NhU4Ztkf2yq', vrpc_endpoints: ['x']})}}));
jest.mock('../../../utils/CoinData/CoinData', () => ({getSystemNameFromSystemId: () => 'VRSCTEST'}));
const mockGetIdentity = jest.fn();
jest.mock('../../../utils/api/channels/verusid/callCreators', () => ({getIdentity: (...a) => mockGetIdentity(...a)}));

describe('the wallet lookup (getidentity)', () => {
  const names = require('../identityNames');
  const KEY = `${SYS}:${ID}`;
  const settle = () => new Promise(r => setImmediate(r));
  beforeEach(async () => {
    names.__resetIdentityNamesForTests();
    mockStored.clear();
    mockStored.set('accountA', {[KEY]: {name: 'a@', at: 1}});
    await names.loadStoredIdentityNames('accountA');
  });

  it('"identity not found" (-5) drops the stored name; a network error or an unbound reply keeps it', async () => {
    mockGetIdentity.mockResolvedValueOnce({error: {code: -8, message: 'timeout'}});
    await names.lookupIdentityName(SYS, ID, undefined, {persist: true});
    expect(names.knownIdentityName(SYS, ID)).toBe('a@');
    mockGetIdentity.mockResolvedValueOnce({error: {code: -1, message: 'Response is missing a identity address.'}});
    await names.lookupIdentityName(SYS, ID, undefined, {persist: true});
    expect(names.knownIdentityName(SYS, ID)).toBe('a@');
    mockGetIdentity.mockResolvedValueOnce({error: {code: -5, message: 'Identity not found'}});
    expect(await names.lookupIdentityName(SYS, ID, undefined, {persist: true})).toBeNull();
    await settle();
    expect(names.knownIdentityName(SYS, ID)).toBeNull();
    expect(storedRecord('accountA')).toBeNull();
  });

  it('a revoked identity (flag) is not kept', async () => {
    mockGetIdentity.mockResolvedValueOnce({result: {identity: {identityaddress: ID, flags: 0x8000}, fullyqualifiedname: 'a@', status: 'active'}});
    await names.lookupIdentityName(SYS, ID, undefined, {persist: true});
    await settle();
    expect(storedRecord('accountA')).toBeNull();
  });
});
