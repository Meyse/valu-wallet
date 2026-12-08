// QA 2026-12-08, D5: an account made in the old wallet UI showed "Face ID off" (Account tab,
// Security) and the unlock screen showed Face ID off for it, while Face ID was on for the other
// accounts. Rule: every account that the session password opens follows the one Face ID state;
// an account that keeps its own older password stays off (the one entry cannot open it).
// Real storage (AsyncStorage mock + SecureStorage); Face ID writes and the account loader are mocked.
jest.setTimeout(60000);

import {P1, Q, fakeAccountLoader, hashOf, seedAccounts, signInAs, store, userNamed} from '../../../tests/helpers/accountFixtures';
import {signOut} from '../../../actions/actionCreators';
import {switchAccount, syncSharedFaceId} from '../accountActions';

const deps = () => ({
  storeBiometricPassword: jest.fn(async () => {}),
  removeBiometricPassword: jest.fn(async () => {}),
  initializeAccountData: fakeAccountLoader(),
  clearActiveAccountLifecycles: jest.fn(async () => {}),
});

const flagOf = async name => (await userNamed(name)).biometry === true;
const storeFlagOf = name =>
  store.getState().authentication.accounts.find(a => a.accountHash === hashOf(name))?.biometry === true;

// Main wallet and Daily: Face ID on (the one entry). "Same": made in the old UI with the same
// password, flag off. "Old": made in the old UI with its own password.
const setup = async ({faceId = true, open = 'Main wallet'} = {}) => {
  await seedAccounts([
    {name: 'Main wallet', password: P1, biometry: faceId},
    {name: 'Daily', password: P1, biometry: faceId},
    {name: 'Same', password: P1, biometry: false},
    {name: 'Old', password: Q, biometry: false},
  ]);
  await signInAs(open, P1);
};

describe('One Face ID state for the accounts of the one password (QA D5)', () => {
  it('an old-UI account with the same password takes Face ID on; one with its own password stays off', async () => {
    await setup();
    const d = deps();
    await expect(syncSharedFaceId({deps: d})).resolves.toEqual([hashOf('Same')]);
    expect(await flagOf('Same')).toBe(true);
    expect(storeFlagOf('Same')).toBe(true);
    expect(await flagOf('Old')).toBe(false);
    expect(storeFlagOf('Old')).toBe(false);
    // Flags only: no keychain write, so no Face ID prompt.
    expect(d.storeBiometricPassword).not.toHaveBeenCalled();
    expect(d.removeBiometricPassword).not.toHaveBeenCalled();
  });

  it('the open account is the old-UI one: it shows Face ID on (Account tab, Security, unlock flag)', async () => {
    await setup({open: 'Same'});
    await syncSharedFaceId({deps: deps()});
    expect(store.getState().authentication.activeAccount.biometry).toBe(true);
    expect(await flagOf('Same')).toBe(true);
  });

  it('Face ID off for all: nothing turns on', async () => {
    await setup({faceId: false});
    await expect(syncSharedFaceId({deps: deps()})).resolves.toEqual([]);
    for (const name of ['Main wallet', 'Daily', 'Same', 'Old']) expect(await flagOf(name)).toBe(false);
  });

  it('an account right after it was brought under the one password follows Face ID', async () => {
    // The open account is "Same" (flag still off), so the switch does not copy the flag itself.
    await setup({open: 'Same'});
    const d = deps();
    const askPassword = async (account, check) => ((await check(Q)) ? Q : null);
    await expect(switchAccount(hashOf('Old'), {askPassword, deps: d})).resolves.toBe('switched');
    await syncSharedFaceId({deps: d});
    expect(await flagOf('Old')).toBe(true);
    expect(await flagOf('Same')).toBe(true);
    expect(store.getState().authentication.activeAccount.biometry).toBe(true);
  });

  it('does nothing while the wallet is locked', async () => {
    await setup();
    store.dispatch(signOut());
    expect(store.getState().authentication.signedIn).toBe(false);
    await expect(syncSharedFaceId({deps: deps()})).resolves.toEqual([]);
    expect(await flagOf('Same')).toBe(false);
  });
});
