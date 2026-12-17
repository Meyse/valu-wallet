// Onboarding asks no name (Max, 2026-12-17): the app names a new profile "Profile 1" or the next
// free number, and the user renames it on the Profile tab. A rename changes only the shown name (the
// look); the stored name (account.id) and its hash key every record of the profile, so after a
// rename the profile still opens with its password and every per-profile record is still found.
// Only storage is mocked (AsyncStorage of debug/setupJest.js, the memory keychain and files of the
// account fixtures); the account, look, Valu ID and backup modules are the real ones.
import AsyncStorage from '@react-native-async-storage/async-storage';
import {accountPasswordMatches, readStoredAccounts} from '../../../utils/asyncStore/authDataStorage';
import {checkPinForUser} from '../../../utils/asyncStore/asyncStore';
import {P1, hashOf, passwordOfAccount, seedAccounts, seedOf, storedUsers} from '../../../tests/helpers/accountFixtures';
import {AUTO_PROFILE_NAME, PROFILE_NAME_MAX, checkProfileRename, nextProfileName} from '../../logic/profileName';
import {readProfileLook, renameProfileLook as renameProfileLookForTest, resetProfileLookCache, setValuIdOffer, writeValuId} from '../../state/profileLook';
import {readBackup, recordNeedsBackup} from '../../state/backupState';
import {freeProfileName, oneCreationAtATime} from '../../onboarding/createWallet';
import {renameProfile, saveProfileEdit} from '../profileRename';

jest.setTimeout(60000);

describe('the name of a new profile (no name step)', () => {
  it('is "Profile 1" on an empty phone, else the next free number', () => {
    expect(AUTO_PROFILE_NAME).toBe('Profile');
    expect(nextProfileName([])).toBe('Profile 1');
    expect(nextProfileName(['Profile 1'])).toBe('Profile 2');
    expect(nextProfileName(['Profile 1', 'Profile 2', 'Main'])).toBe('Profile 3');
    // A gap is used again: the first free number.
    expect(nextProfileName(['Profile 2'])).toBe('Profile 1');
  });

  it('counts a name as taken whatever its case and outer spaces; ignores empty entries', () => {
    expect(nextProfileName(['profile 1', ' PROFILE 2 ', null, undefined, ''])).toBe('Profile 3');
  });
});

describe('the rename rule', () => {
  it('cuts the spaces at both ends; 1 to 16 characters; not the shown name of another profile', () => {
    expect(checkProfileRename('  Bob  ', ['Main'], 'Profile 1')).toEqual({name: 'Bob', status: 'valid'});
    expect(checkProfileRename('   ', [], 'Profile 1').status).toBe('empty');
    expect(checkProfileRename('', [], 'Profile 1').status).toBe('empty');
    expect(checkProfileRename('a'.repeat(PROFILE_NAME_MAX), [], 'x').status).toBe('valid');
    expect(checkProfileRename('a'.repeat(PROFILE_NAME_MAX + 1), [], 'x').status).toBe('tooLong');
    expect(PROFILE_NAME_MAX).toBe(16);
    expect(checkProfileRename('Wedding week pot', [], 'Profile 1').status).toBe('valid');
    expect(checkProfileRename('Wedding week pots', [], 'Profile 1').status).toBe('tooLong');
    expect(checkProfileRename('Main', ['Main'], 'Profile 1').status).toBe('duplicate');
    // The rule of the old name step: "Main" and "main" are two names.
    expect(checkProfileRename('main', ['Main'], 'Profile 1').status).toBe('valid');
    expect(checkProfileRename(' Profile 1 ', ['Main'], 'Profile 1').status).toBe('same');
  });
});

describe('rename at the storage boundary', () => {
  const NEW = 'Profile 1';
  const OLD = 'Main savings';
  const newHash = hashOf(NEW);
  const oldHash = hashOf(OLD);
  const ICON = {emoji: '🦊', color: '#FF8A3D'};
  const PHOTO = `${newHash}-1700000000000.jpg`;
  const ID = {
    fqn: 'bob_4821.valuid@',
    label: 'bob_4821',
    identityAddress: 'iFixtureIdentityAddressNotReal000',
    network: 'VRSCTEST',
    status: 'registering',
    claimedAt: 1,
  };

  beforeEach(async () => {
    // A profile of the new onboarding (named by the app, with a look, a Valu ID and a backup
    // record) and an old profile with a typed name and no look.
    await seedAccounts([
      {name: NEW, password: P1},
      {name: OLD, password: P1},
    ]);
    resetProfileLookCache();
    await AsyncStorage.setItem(`valu.redesign.profile.${newHash}`, JSON.stringify({name: NEW, icon: ICON, photo: PHOTO}));
    await setValuIdOffer(newHash);
    await writeValuId(newHash, ID);
    await recordNeedsBackup(newHash);
  });

  it('keeps the stored name, the hash, the keys, the credentials and every record; only the shown name changes', async () => {
    const usersBefore = await storedUsers();
    const result = await renameProfile(newHash, '  Bob  ');
    expect(result).toEqual({name: 'Bob', status: 'valid'});

    // The account record is not written at all: same names, hashes, keys, order.
    expect(await storedUsers()).toEqual(usersBefore);
    // The profile still opens with its password (keys, personal and service data under its hash).
    expect(await accountPasswordMatches(newHash, P1)).toBe(true);
    expect(await passwordOfAccount(NEW)).toBe(P1);
    expect((await checkPinForUser(P1, NEW, false)).electrum).toBe(seedOf(NEW));

    // After an app restart: the new name, the same icon, colour, photo, Valu ID and offer.
    resetProfileLookCache();
    const look = await readProfileLook(newHash);
    expect(look.name).toBe('Bob');
    expect(look.icon).toEqual(ICON);
    expect(look.photo).toMatch(new RegExp(`/profilePhotos/${PHOTO}$`));
    expect(look.valuId).toMatchObject({fqn: ID.fqn, label: ID.label, status: 'registering'});
    expect(look.idOffer).toBe(true);
    expect((await readBackup(newHash)).needsBackup).toBe(true);
  });

  it('an old profile (typed name, no look) is renamed the same way and still opens', async () => {
    expect(await readProfileLook(oldHash)).toBeNull();
    expect(await renameProfile(oldHash, 'Travel')).toEqual({name: 'Travel', status: 'valid'});
    resetProfileLookCache();
    const look = await readProfileLook(oldHash);
    expect(look).toMatchObject({name: 'Travel', icon: null, photo: null, valuId: null});
    expect((await readStoredAccounts()).find(a => a.accountHash === oldHash).id).toBe(OLD);
    expect(await passwordOfAccount(OLD)).toBe(P1);
  });

  it('refuses an empty, too long or duplicate name and writes nothing', async () => {
    const lookBefore = await AsyncStorage.getItem(`valu.redesign.profile.${newHash}`);
    expect((await renameProfile(newHash, '  ')).status).toBe('empty');
    expect((await renameProfile(newHash, 'x'.repeat(PROFILE_NAME_MAX + 1))).status).toBe('tooLong');
    // The shown name of the old profile is its stored name.
    expect((await renameProfile(newHash, OLD)).status).toBe('duplicate');
    expect(await AsyncStorage.getItem(`valu.redesign.profile.${newHash}`)).toBe(lookBefore);
    // A shown name taken by a rename counts too.
    await renameProfile(oldHash, 'Bob');
    expect((await renameProfile(newHash, 'Bob')).status).toBe('duplicate');
  });

  it('Edit profile: a rename, a new icon and Remove photo keep the stored account id, the keys and every record', async () => {
    const usersBefore = await storedUsers();
    const fox = {emoji: '🚀', color: '#899BFF'};
    expect(await saveProfileEdit(newHash, 'Wedding week pot', {icon: fox, photo: null})).toEqual({name: 'Wedding week pot', status: 'valid'});
    expect(await storedUsers()).toEqual(usersBefore);
    expect((await readStoredAccounts()).find(a => a.accountHash === newHash).id).toBe(NEW);
    expect(await accountPasswordMatches(newHash, P1)).toBe(true);
    resetProfileLookCache();
    const look = await readProfileLook(newHash);
    // No photo: the letter placeholder shows (AccountUi.js ProfilePhoto).
    expect(look).toMatchObject({name: 'Wedding week pot', icon: fox, photo: null, idOffer: true});
    expect(look.valuId).toMatchObject({fqn: ID.fqn, status: 'registering'});
  });

  it('Edit profile: an unchanged name is not written; a taken or too long name saves nothing', async () => {
    const before = await AsyncStorage.getItem(`valu.redesign.profile.${newHash}`);
    expect((await saveProfileEdit(newHash, OLD, {icon: {emoji: '🚀', color: '#899BFF'}})).status).toBe('duplicate');
    expect((await saveProfileEdit(newHash, 'x'.repeat(PROFILE_NAME_MAX + 1), {photo: null})).status).toBe('tooLong');
    expect(await AsyncStorage.getItem(`valu.redesign.profile.${newHash}`)).toBe(before);
    // A name of the older 50 character rule stays as it is when only the icon changes.
    await renameProfileLookForTest(oldHash, 'A name from the older longer rule');
    expect((await saveProfileEdit(oldHash, ' A name from the older longer rule ', {icon: {emoji: '🚀', color: '#899BFF'}})).status).toBe('same');
    resetProfileLookCache();
    expect(await readProfileLook(oldHash)).toMatchObject({name: 'A name from the older longer rule', icon: {emoji: '🚀', color: '#899BFF'}});
  });

  it('refuses a profile that is not on the phone', async () => {
    await expect(renameProfile('0'.repeat(64), 'Bob')).rejects.toMatchObject({code: 'ACCOUNT_NOT_FOUND'});
  });

  it('the next new profile skips both the stored names and the shown names', async () => {
    expect(await freeProfileName()).toBe('Profile 2');
    // "Profile 1" renamed: its stored name still keys its records, so the number stays taken.
    await renameProfile(newHash, 'Bob');
    expect(await freeProfileName()).toBe('Profile 2');
    // A profile shown as "Profile 2" takes that number too.
    await renameProfile(oldHash, 'Profile 2');
    expect(await freeProfileName()).toBe('Profile 3');
  });

  it('a look that does not read fails the rename (never a check against the stored name); nothing is written', async () => {
    await renameProfile(oldHash, 'Bob');
    // The storage mock's own read (getItem is a jest.fn already: spying on it would call itself).
    const getItem = AsyncStorage.getItem.getMockImplementation();
    AsyncStorage.getItem.mockImplementation(key =>
      key === `valu.redesign.profile.${oldHash}` ? Promise.reject(new Error('read failed')) : getItem(key),
    );
    try {
      await expect(renameProfile(newHash, 'Bob')).rejects.toThrow('read failed');
      await expect(freeProfileName()).rejects.toThrow('read failed');
    } finally {
      AsyncStorage.getItem.mockImplementation(getItem);
    }
    resetProfileLookCache();
    expect((await readProfileLook(newHash)).name).toBe(NEW);
  });
});

describe('one creation at a time', () => {
  it('the next creation starts only after the one before ended, also after a failure', async () => {
    const order = [];
    let endFirst;
    const first = oneCreationAtATime(
      () =>
        new Promise((resolve, reject) => {
          order.push('first start');
          endFirst = () => {
            order.push('first end');
            reject(new Error('failed'));
          };
        }),
    );
    const second = oneCreationAtATime(async () => order.push('second start'));
    await Promise.resolve();
    expect(order).toEqual(['first start']);
    endFirst();
    await expect(first).rejects.toThrow('failed');
    await second;
    expect(order).toEqual(['first start', 'first end', 'second start']);
  });
});
