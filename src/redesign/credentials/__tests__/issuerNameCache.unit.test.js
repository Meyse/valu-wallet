// The issuer names kept for display are a cache in their own encrypted AsyncStorage record per
// account (never in the credential file). Real store, AsyncStorage mock, Keychain and the real
// cipher; the lookup is a test function.
jest.setTimeout(60000);

import AsyncStorage from '@react-native-async-storage/async-storage';
import {P1, P2, hashOf, seedAccounts, signInAs, store} from '../../../tests/helpers/accountFixtures';
import * as seedCrypt from '../../../utils/seedCrypt';
import * as attestationFile from '../../../utils/nativeStore/attestationDataStorage';
import * as names from '../identityNames';
import {cacheKeyFor, changeStoredNames, readStoredNames} from '../identityNameStore';
import {changePasswordForAll, clearAccountLeftovers} from '../../accounts/accountActions';
import {fakeAccountLoader} from '../../../tests/helpers/accountFixtures';

jest.mock('../../../utils/fullyqualifiedname', () => ({convertFqnToDisplayFormat: v => v}));

const SYS = 'iJhCezBExJHvtyH3fGhNnt2NhU4Ztkf2yq';
const ID = 'iQa13cLx5a4bB9nnd8EZPigrqLTsn75VrF';
const KEY = `${SYS}:${ID}`;
const NAME = 'issuer.VRSCTEST@';
const MAIN = 'Main wallet';
const DAILY = 'Daily';
const settle = () => new Promise(r => setTimeout(r, 0));
const answer = (name, revoked = false) => async () => ({name, revoked});
const sealedOf = async name => AsyncStorage.getItem(cacheKeyFor(hashOf(name)));
const openRecord = async (name, password) => JSON.parse(seedCrypt.decryptkey(password, await sealedOf(name)));

async function twoAccounts() {
  await seedAccounts([
    {name: MAIN, password: P1},
    {name: DAILY, password: P2},
  ]);
  await signInAs(MAIN, P1);
  names.__resetIdentityNamesForTests();
  await names.loadStoredIdentityNames(hashOf(MAIN));
}

// Looks NAME up as an issuer screen does, and waits for the write.
const lookUp = async (lookup = answer(NAME)) => {
  await names.lookupIdentityName(SYS, ID, lookup, {persist: true});
  await settle();
  await readStoredNames(hashOf(MAIN)); // queued after the write
};

// A restart: memory empty, the account unlocks again, Home loads the record.
const restart = async (name = MAIN, password = P1) => {
  names.__resetIdentityNamesForTests();
  await signInAs(name, password);
  await names.loadStoredIdentityNames(hashOf(name));
};

afterEach(() => jest.restoreAllMocks());

describe('issuer name cache', () => {
  it('miss: the i-address until the lookup, then the name is kept encrypted for the account', async () => {
    await twoAccounts();
    expect(names.knownIdentityName(SYS, ID)).toBeNull();
    expect(await sealedOf(MAIN)).toBeNull();
    await lookUp();
    expect(names.knownIdentityName(SYS, ID)).toBe(NAME);
    expect(await openRecord(MAIN, P1)).toEqual({[KEY]: {name: NAME, at: expect.any(Number)}});
  });

  it('hit: after a restart the name is there right after the load, before any lookup, and is checked live again', async () => {
    await twoAccounts();
    await lookUp();
    await restart();
    expect(names.knownIdentityName(SYS, ID)).toBe(NAME);
    const lookup = jest.fn(answer(NAME));
    await names.lookupIdentityName(SYS, ID, lookup, {persist: true});
    expect(lookup).toHaveBeenCalledTimes(1);
  });

  it('changed name: the live answer replaces the stored one', async () => {
    await twoAccounts();
    await lookUp();
    await restart();
    await lookUp(answer('renamed@'));
    expect(names.knownIdentityName(SYS, ID)).toBe('renamed@');
    expect((await openRecord(MAIN, P1))[KEY].name).toBe('renamed@');
  });

  it('not found: the i-address is shown and the entry goes', async () => {
    await twoAccounts();
    await lookUp();
    await restart();
    await lookUp(answer(null));
    expect(names.knownIdentityName(SYS, ID)).toBeNull();
    expect(await sealedOf(MAIN)).toBeNull();
    await restart();
    expect(names.knownIdentityName(SYS, ID)).toBeNull();
  });

  it('revoked: shown as the live lookup gives it, never stored, and removed when it was stored', async () => {
    await twoAccounts();
    await lookUp(answer(NAME, true));
    expect(await sealedOf(MAIN)).toBeNull();
    // Stored earlier, revoked now.
    names.__resetIdentityNamesForTests();
    await names.loadStoredIdentityNames(hashOf(MAIN));
    await lookUp();
    expect(await sealedOf(MAIN)).not.toBeNull();
    await restart();
    await lookUp(answer(NAME, true));
    expect(await sealedOf(MAIN)).toBeNull();
    await restart();
    expect(names.knownIdentityName(SYS, ID)).toBeNull();
  });

  it('a record sealed with another password, or damaged, counts as empty and is deleted', async () => {
    await twoAccounts();
    await AsyncStorage.setItem(cacheKeyFor(hashOf(MAIN)), await seedCrypt.encryptkey(P2, JSON.stringify({[KEY]: {name: NAME, at: 1}})));
    await restart();
    expect(names.knownIdentityName(SYS, ID)).toBeNull();
    expect(await sealedOf(MAIN)).toBeNull();

    for (const damaged of ['not a cipher text', '', '{"a":1}']) {
      await AsyncStorage.setItem(cacheKeyFor(hashOf(MAIN)), damaged);
      expect(await readStoredNames(hashOf(MAIN))).toEqual({});
      expect(await sealedOf(MAIN)).toBeNull();
    }
    // Sealed correctly but not a names object.
    await AsyncStorage.setItem(cacheKeyFor(hashOf(MAIN)), await seedCrypt.encryptkey(P1, '[1,2]'));
    expect(await readStoredNames(hashOf(MAIN))).toEqual({});
    expect(await sealedOf(MAIN)).toBeNull();
    // And the cache works again after that.
    await lookUp();
    expect((await openRecord(MAIN, P1))[KEY].name).toBe(NAME);
  });

  it('a failed write is ignored', async () => {
    await twoAccounts();
    jest.spyOn(AsyncStorage, 'setItem').mockRejectedValueOnce(new Error('disk full'));
    await expect(lookUp()).resolves.toBeUndefined();
    expect(names.knownIdentityName(SYS, ID)).toBe(NAME);
    expect(await sealedOf(MAIN)).toBeNull();
  });

  it('a password change deletes the record (no re-encryption); the issuer screen stores it again', async () => {
    await twoAccounts();
    await lookUp();
    const deps = {
      storeBiometricPassword: jest.fn(async () => {}),
      removeBiometricPassword: jest.fn(async () => {}),
      initializeAccountData: fakeAccountLoader(),
      clearActiveAccountLifecycles: jest.fn(async () => {}),
    };
    await changePasswordForAll(P1, 'fixture-password-three', {deps});
    expect(await sealedOf(MAIN)).toBeNull();
    // The name stays on screen; the next issuer lookup stores it under the new password.
    expect(names.knownIdentityName(SYS, ID)).toBe(NAME);
    await lookUp();
    expect((await openRecord(MAIN, 'fixture-password-three'))[KEY].name).toBe(NAME);
  });

  it('account removal deletes the record and stops writes for that account', async () => {
    await twoAccounts();
    await lookUp();
    await clearAccountLeftovers(hashOf(MAIN), MAIN);
    expect(await sealedOf(MAIN)).toBeNull();
    expect(names.knownIdentityName(SYS, ID)).toBe(NAME); // a live answer of this run stays in memory
    await names.lookupIdentityName(SYS, ID, answer('later@'), {persist: true});
    await settle();
    expect(await sealedOf(MAIN)).toBeNull();
  });

  it('account switch: another account never sees nor gets the names; a late lookup writes into neither', async () => {
    await twoAccounts();
    await lookUp();
    await restart(DAILY, P2);
    expect(names.knownIdentityName(SYS, ID)).toBeNull();
    expect(await readStoredNames(hashOf(MAIN))).toEqual({}); // not the open account
    expect(await sealedOf(MAIN)).not.toBeNull(); // and not deleted for that

    // A slow lookup of MAIN that ends after a switch to DAILY.
    await restart(MAIN, P1);
    names.__resetIdentityNamesForTests();
    await AsyncStorage.removeItem(cacheKeyFor(hashOf(MAIN)));
    await names.loadStoredIdentityNames(hashOf(MAIN));
    let reply;
    const slow = names.lookupIdentityName(SYS, ID, () => new Promise(r => (reply = r)), {persist: true});
    await settle();
    await signInAs(DAILY, P2);
    await names.loadStoredIdentityNames(hashOf(DAILY));
    reply({name: NAME, revoked: false});
    await slow;
    await settle();
    await readStoredNames(hashOf(DAILY));
    expect(await sealedOf(MAIN)).toBeNull();
    expect(await sealedOf(DAILY)).toBeNull();
    // The store write itself refuses an account that is not the open one.
    await changeStoredNames(hashOf(MAIN), {[KEY]: {name: NAME, at: 1}});
    expect(await sealedOf(MAIN)).toBeNull();
  });

  it('a write whose encryption ends after a lock and unlock of the same account writes nothing', async () => {
    await twoAccounts();
    let release;
    let entered;
    const inEncrypt = new Promise(r => (entered = r));
    const gate = new Promise(r => (release = r));
    const realEncrypt = seedCrypt.encryptkey;
    jest.spyOn(seedCrypt, 'encryptkey').mockImplementationOnce(async (...args) => {
      entered();
      await gate;
      return realEncrypt(...args);
    });
    const write = changeStoredNames(hashOf(MAIN), {[KEY]: {name: NAME, at: 1}});
    await inEncrypt;
    await signInAs(MAIN, P1);
    release();
    await write;
    expect(await sealedOf(MAIN)).toBeNull();
  });

  it('no AsyncStorage key or value holds a name or an i-address in clear', async () => {
    await twoAccounts();
    await lookUp();
    await restart(DAILY, P2);
    await lookUp(answer('daily.issuer@'));
    const pairs = await AsyncStorage.multiGet(await AsyncStorage.getAllKeys());
    expect(pairs.length).toBeGreaterThan(0);
    for (const [key, value] of pairs) {
      for (const secret of [NAME, 'daily.issuer@', ID, SYS]) {
        expect(key).not.toContain(secret);
        expect(String(value)).not.toContain(secret);
      }
    }
  });

  it('never reads or writes the credential (attestation) file', async () => {
    await twoAccounts();
    const calls = Object.keys(attestationFile)
      .filter(k => typeof attestationFile[k] === 'function')
      .map(k => jest.spyOn(attestationFile, k));
    await lookUp();
    await restart();
    await lookUp(answer(null));
    await names.forgetStoredIdentityNames(hashOf(MAIN));
    await names.dropStoredIdentityNames([hashOf(MAIN)]);
    for (const spy of calls) expect(spy).not.toHaveBeenCalled();
  });

  it('a password change also drops from memory the stored names no live lookup confirmed (no carry-over to the next account)', async () => {
    await twoAccounts();
    await lookUp();
    await restart(); // the name is only stored, not checked live yet
    expect(names.knownIdentityName(SYS, ID)).toBe(NAME);
    await names.dropStoredIdentityNames([hashOf(MAIN)]);
    expect(names.knownIdentityName(SYS, ID)).toBeNull();
    await signInAs(DAILY, P2);
    await names.loadStoredIdentityNames(hashOf(DAILY));
    expect(names.knownIdentityName(SYS, ID)).toBeNull();
  });

  it('a name from a signature check does not undo a live "not found"', async () => {
    await twoAccounts();
    await lookUp(answer(null));
    names.rememberIdentityName(SYS, ID, 'old.signature.name@');
    expect(names.knownIdentityName(SYS, ID)).toBeNull();
  });

  it('a failed delete at account removal stops clearAccountLeftovers (so account creation stops)', async () => {
    await twoAccounts();
    await lookUp();
    jest.spyOn(AsyncStorage, 'removeItem').mockRejectedValueOnce(new Error('disk error'));
    await expect(clearAccountLeftovers(hashOf(MAIN), MAIN)).rejects.toThrow('disk error');
  });

  it('a queued read for a session that is no longer open does not even fetch the record', async () => {
    await twoAccounts();
    await lookUp();
    // A write holds the queue (in its encryption) while the read waits behind it.
    let release;
    let entered;
    const inEncrypt = new Promise(r => (entered = r));
    const gate = new Promise(r => (release = r));
    const realEncrypt = seedCrypt.encryptkey;
    jest.spyOn(seedCrypt, 'encryptkey').mockImplementationOnce(async (...args) => {
      entered();
      await gate;
      return realEncrypt(...args);
    });
    const write = changeStoredNames(hashOf(MAIN), {[KEY]: {name: 'other@', at: 2}});
    await inEncrypt;
    const read = jest.spyOn(AsyncStorage, 'getItem');
    const before = read.mock.calls.length; // the storage mock's own jest.fn keeps older calls
    const pending = readStoredNames(hashOf(MAIN));
    await signInAs(DAILY, P2);
    release();
    await write;
    expect(await pending).toEqual({});
    expect(read.mock.calls.slice(before).filter(([key]) => key === cacheKeyFor(hashOf(MAIN)))).toEqual([]);
  });

  it('removes the plain record of the earlier test build at the first load', async () => {
    await twoAccounts();
    const plain = `valu.redesign.issuerNames.${hashOf(MAIN)}`;
    await AsyncStorage.setItem(plain, JSON.stringify({[KEY]: {name: NAME, at: 1}}));
    await restart();
    await settle();
    expect(await AsyncStorage.getItem(plain)).toBeNull();
    expect(names.knownIdentityName(SYS, ID)).toBeNull();
  });

  it('keeps only valid pairs: anything else in a record is dropped on read', async () => {
    await twoAccounts();
    const record = {[KEY]: {name: 'a@', at: 1, extra: 'x'}, notAKey: {name: 'b@', at: 1}, [`${SYS}:${SYS}`]: {name: SYS, at: 1}};
    await AsyncStorage.setItem(cacheKeyFor(hashOf(MAIN)), await seedCrypt.encryptkey(P1, JSON.stringify(record)));
    expect(await readStoredNames(hashOf(MAIN))).toEqual({[KEY]: {name: 'a@', at: 1}});
    expect(store.getState().authentication.signedIn).toBe(true);
  });
});
