// A profile restored from a cloud backup shows the name stored in the backup (restored 2026-12-17:
// the onboarding has no name step, so Creating names the key "Profile N" and the look gets the
// backup's name). Duplicate: the next number ("Main 2"). No name in the backup: the auto name.
// The stored name (account.id) and its hash never change: only the look's name is written.
jest.setTimeout(60000);

jest.mock('../../../actions/actionDispatchers', () => ({
  initializeAccountData: jest.fn(async () => {}),
  clearActiveAccountLifecycles: jest.fn(async () => {}),
}));

import {P1, hashOf, seedAccounts, signInAs, store, storedUsers} from '../../../tests/helpers/accountFixtures';
import {PROFILE_NAME_MAX, uniqueShownName} from '../../logic/profileName';
import {createWallet, freeProfileName, restoredShownName} from '../createWallet';
import {readProfileLook, renameProfileLook, resetProfileLookCache} from '../../state/profileLook';
import {profileDisplayName} from '../../accounts/accountList';

const PHRASE = 'fixture recovery phrase for the cloud restore name test only';
const closer = () => ({closeOpenAccount: jest.fn(async () => {})});

// What Creating does for a cloud restore: the auto name for the key, the backup's name to show.
async function restore(backupName) {
  // Each restore is its own Add profile run, from a signed-in open profile.
  await signInAs('Main wallet', P1);
  const profileName = await freeProfileName();
  const shownName = await restoredShownName(backupName);
  await createWallet(
    {mode: 'add', path: 'import', profileName, shownName, secret: PHRASE, password: 'ignored', seedHasZ: false, testProfile: false, useBiometrics: false, cloudBackupId: null},
    {getState: store.getState, dispatch: store.dispatch},
    closer(),
  );
  resetProfileLookCache();
  const account = (await storedUsers()).find(u => u.id === profileName);
  return {profileName, account, look: await readProfileLook(hashOf(profileName))};
}

describe('uniqueShownName', () => {
  it('keeps a free name; a taken name gets the next free number; exact match only', () => {
    expect(uniqueShownName('Main', [])).toBe('Main');
    expect(uniqueShownName('Main', ['Other'])).toBe('Main');
    expect(uniqueShownName('Main', ['Main'])).toBe('Main 2');
    expect(uniqueShownName('Main', ['Main', 'Main 2'])).toBe('Main 3');
    expect(uniqueShownName('Main', ['main'])).toBe('Main');
  });

  it('stays within the name limit', () => {
    const long = 'x'.repeat(PROFILE_NAME_MAX);
    const next = uniqueShownName(long, [long]);
    expect(next.length).toBe(PROFILE_NAME_MAX);
    expect(next.endsWith(' 2')).toBe(true);
  });
});

describe('a cloud restore shows the name of the backup', () => {
  beforeEach(async () => {
    resetProfileLookCache();
    await seedAccounts([{name: 'Main wallet', password: P1, biometry: true}]);
    await signInAs('Main wallet', P1);
  });

  it('the restored profile shows the backup name; its stored name stays the auto name and keys its records', async () => {
    const {profileName, account, look} = await restore('Savings');
    expect(profileName).toBe('Profile 1');
    expect(account.id).toBe('Profile 1');
    expect(look.name).toBe('Savings');
    expect(profileDisplayName(account, look)).toBe('Savings');
    expect(account.accountHash).toBe(hashOf('Profile 1'));
  });

  it('a name another profile shows already gets a number', async () => {
    // The open profile is shown as "Main wallet" (its stored name).
    const first = await restore('Main wallet');
    expect(first.look.name).toBe('Main wallet 2');
    const second = await restore('Main wallet');
    expect(second.look.name).toBe('Main wallet 3');
    // A rename counts too.
    await renameProfileLook(hashOf(second.profileName), 'Travel');
    expect((await restore('Travel')).look.name).toBe('Travel 2');
  });

  it('no name in the backup: the profile shows its auto name and has no look name', async () => {
    for (const none of [null, undefined, '', '   ']) {
      expect(await restoredShownName(none)).toBeNull();
    }
    const {account, look} = await restore(null);
    expect(account.id).toBe('Profile 1');
    expect(look?.name ?? null).toBeNull();
    expect(profileDisplayName(account, look)).toBe('Profile 1');
  });
});
