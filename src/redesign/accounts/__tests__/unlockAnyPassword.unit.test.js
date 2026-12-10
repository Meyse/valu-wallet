// Android upgrade test 2026-12-10: a phone updated from the old app can hold accounts with
// different passwords. The unlock screen shows one account (the default, else the first); a typed
// password that does not open it opens the first other account it opens, which becomes the
// default. Face ID opens only the shown account. Nothing is re-encrypted at unlock.
// Real storage and store (accountFixtures); the account loader is the fixture fake.
jest.setTimeout(60000);

import {
  P1,
  P2,
  Q,
  fakeAccountLoader,
  hashOf,
  passwordOfAccount,
  seedAccounts,
  store,
  storedUsers,
} from '../../../tests/helpers/accountFixtures';
import {setAccounts, signOut} from '../../../actions/actionCreators';
import {saveGeneralSettings} from '../../../actions/actions/WalletSettings';
import {accountWalletMatches} from '../../../utils/asyncStore/authDataStorage';
import {unlockWithPassword} from '../accountActions';
import {unlockPromptText} from '../accountList';

const flush = () => new Promise(resolve => setTimeout(resolve, 0));
const stateDefault = () => store.getState().settings.generalWalletSettings.defaultAccount;
// The account that is open (signed in), else undefined.
const openHash = () => {
  const auth = store.getState().authentication;
  return auth.signedIn === true ? auth.activeAccount?.accountHash : undefined;
};

// Locked, as on the unlock screen. "Shown" is the default account.
const setup = async accounts => {
  await seedAccounts(accounts);
  store.dispatch(signOut());
  store.dispatch(setAccounts(await storedUsers()));
  store.dispatch(await saveGeneralSettings({defaultAccount: hashOf(accounts[0].name)}));
  const matches = jest.fn(accountWalletMatches);
  return {initializeAccountData: fakeAccountLoader(), accountWalletMatches: matches};
};

const FOUR = [
  {name: 'Shown', password: P1},
  {name: 'Second', password: P2},
  {name: 'Third', password: Q},
  {name: 'Fourth', password: Q},
];

describe('Unlock with a password of any account on the phone', () => {
  it('a password of the shown account opens it, with no check of the others', async () => {
    const deps = await setup(FOUR);
    const opened = await unlockWithPassword(hashOf('Shown'), P1, {deps});
    expect(opened.accountHash).toBe(hashOf('Shown'));
    expect(openHash()).toBe(hashOf('Shown'));
    expect(deps.accountWalletMatches).not.toHaveBeenCalled();
  });

  it('a password of the third account only opens the third and saves it as the default', async () => {
    const deps = await setup(FOUR);
    const opened = await unlockWithPassword(hashOf('Shown'), Q, {deps});
    await flush();
    expect(opened.accountHash).toBe(hashOf('Third'));
    expect(openHash()).toBe(hashOf('Third'));
    expect(stateDefault()).toBe(hashOf('Third'));
    // Checked in list order, one at a time; "Fourth" (same password, later) is never reached.
    expect(deps.accountWalletMatches.mock.calls.map(c => c[0])).toEqual([hashOf('Second'), hashOf('Third')]);
    // Two loads: the shown account (wrong password), then the third.
    expect(deps.initializeAccountData.mock.calls.map(c => c[0].id)).toEqual(['Shown', 'Third']);
    // Nothing re-encrypted: each account keeps its own password.
    expect(await passwordOfAccount('Shown')).toBe(P1);
    expect(await passwordOfAccount('Second')).toBe(P2);
    expect(await passwordOfAccount('Third')).toBe(Q);
  });

  it('a password of no account: one wrong-password error, nothing opens, nothing saved', async () => {
    const deps = await setup(FOUR);
    await expect(unlockWithPassword(hashOf('Shown'), 'fixture-password-of-nobody', {deps})).rejects.toThrow(
      /Failed to validate and initialize account "Shown"/,
    );
    await flush();
    expect(openHash()).toBeUndefined();
    expect(stateDefault()).toBe(hashOf('Shown'));
    expect(deps.initializeAccountData).toHaveBeenCalledTimes(1);
    expect(deps.accountWalletMatches).toHaveBeenCalledTimes(3);
  });

  it('a storage error on the shown account does not try the other accounts', async () => {
    const deps = await setup(FOUR);
    deps.initializeAccountData.mockImplementationOnce(async () => {
      throw new Error('Secure storage key could not be read.');
    });
    await expect(unlockWithPassword(hashOf('Shown'), Q, {deps})).rejects.toThrow(/could not be read/);
    expect(deps.accountWalletMatches).not.toHaveBeenCalled();
    expect(deps.initializeAccountData).toHaveBeenCalledTimes(1);
    expect(openHash()).toBeUndefined();
  });

  it('Face ID opens only the shown account: no other account is tried', async () => {
    const deps = await setup(FOUR);
    await expect(unlockWithPassword(hashOf('Shown'), Q, {typed: false, deps})).rejects.toThrow(
      /Failed to validate/,
    );
    await flush();
    expect(deps.accountWalletMatches).not.toHaveBeenCalled();
    expect(openHash()).toBeUndefined();
    expect(stateDefault()).toBe(hashOf('Shown'));
  });

  it('a check that fails during the try is not an "incorrect password"; a later account is still checked', async () => {
    const deps = await setup(FOUR);
    deps.accountWalletMatches.mockImplementationOnce(async () => {
      throw new Error('Secure storage key could not be read.');
    });
    // "Second" cannot be read; "Third" opens.
    await expect(unlockWithPassword(hashOf('Shown'), Q, {deps})).resolves.toMatchObject({accountHash: hashOf('Third')});
    store.dispatch(signOut());
    deps.accountWalletMatches.mockImplementation(async () => {
      throw new Error('Secure storage key could not be read.');
    });
    await expect(unlockWithPassword(hashOf('Shown'), Q, {deps})).rejects.toMatchObject({code: 'CHECK_FAILED'});
  });

  it('a lock or another sign-in during the try: the other account does not open', async () => {
    const deps = await setup(FOUR);
    const real = deps.accountWalletMatches.getMockImplementation();
    deps.accountWalletMatches.mockImplementation(async (...args) => {
      store.dispatch(signOut()); // a new session epoch
      return real(...args);
    });
    await expect(unlockWithPassword(hashOf('Shown'), Q, {deps})).rejects.toMatchObject({code: 'SESSION_CHANGED'});
    expect(deps.initializeAccountData).toHaveBeenCalledTimes(1);
    expect(openHash()).toBeUndefined();
  });

  it('a late Face ID result after a typed unlock opens nothing', async () => {
    const deps = await setup(FOUR);
    await unlockWithPassword(hashOf('Shown'), Q, {deps});
    await expect(unlockWithPassword(hashOf('Shown'), P1, {typed: false, deps})).rejects.toMatchObject({
      code: 'ALREADY_OPEN',
    });
    expect(openHash()).toBe(hashOf('Third'));
    expect(deps.initializeAccountData).toHaveBeenCalledTimes(2);
  });

  it('two accounts with the same password: the shown one opens', async () => {
    const deps = await setup([
      {name: 'First', password: P1},
      {name: 'Shown', password: P1},
    ]);
    store.dispatch(await saveGeneralSettings({defaultAccount: hashOf('Shown')}));
    const opened = await unlockWithPassword(hashOf('Shown'), P1, {deps});
    expect(opened.accountHash).toBe(hashOf('Shown'));
    expect(deps.accountWalletMatches).not.toHaveBeenCalled();
  });
});

describe('The unlock screen names the account it opens', () => {
  const a = id => ({id, accountHash: hashOf(id)});
  it('one account: the app name, as before', () => {
    expect(unlockPromptText([a('Main')], a('Main'))).toBe('Enter your password to unlock Valu Wallet.');
  });
  it('more accounts: the account name; a long one is cut in the middle', () => {
    const accounts = [a('Main'), a('Savings')];
    expect(unlockPromptText(accounts, a('Savings'))).toBe('Enter your password to unlock Savings.');
    const long = a('My very long account name for savings');
    expect(unlockPromptText(accounts, long)).toBe('Enter your password to unlock My very long a…r savings.');
    expect(unlockPromptText(accounts, long, {full: true})).toBe(
      'Enter your password to unlock My very long account name for savings.',
    );
  });
});
