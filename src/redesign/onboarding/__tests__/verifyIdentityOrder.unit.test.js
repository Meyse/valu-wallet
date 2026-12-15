// Plan risk (F Phase 1, Creating.js): the identity check step runs while "Wallet ready" holds
// onboarding open, before the root stack has a signed-in route. The Valu calls of the check
// (ValuApi: activeAccount, network, the session password for the wallet signature) read the store,
// so they need the NEW account signed in at that moment. createWallet resolves only after the
// account load (initializeAccountData, mocked here at its boundary as it signs in) put the account
// and its session in the store; Creating moves to the check only after that.
jest.setTimeout(60000);

jest.mock('../../../actions/actionDispatchers', () => {
  const {decryptkey} = jest.requireActual('../../../utils/seedCrypt');
  return {
    initializeAccountData: jest.fn(async (account, password) => {
      const {store} = jest.requireActual('../../../tests/helpers/accountFixtures');
      const {initSession} = jest.requireActual('../../../utils/auth/authBox');
      const {authenticateUser, signIntoAuthenticatedAccount} = jest.requireActual('../../../actions/actionCreators');
      if (decryptkey(password, account.encryptedKeys.electrum) === false) throw new Error('bad password');
      const sessionKey = await initSession(password);
      store.dispatch(authenticateUser({...account, keys: {}, seeds: account.encryptedKeys}, sessionKey));
      store.dispatch(signIntoAuthenticatedAccount());
    }),
    clearActiveAccountLifecycles: jest.fn(async () => {}),
  };
});

import {P1, hashOf, seedAccounts, signInAs, store} from '../../../tests/helpers/accountFixtures';
import {signOut} from '../../../actions/actionCreators';
import {createWallet} from '../createWallet';
import ValuProvider from '../../../utils/services/ValuProvider';
import {requestPassword} from '../../../utils/auth/authBox';

const PASSWORD = 'new wallet password';

const run = changes => ({
  mode: 'onboarding',
  path: 'create',
  profileName: 'New wallet',
  secret: null,
  password: PASSWORD,
  seedHasZ: false,
  testProfile: true,
  useBiometrics: false,
  cloudBackupId: null,
  cloudWalletId: null,
  ...changes,
});

describe('identity check step: the new account is signed in when it starts', () => {
  beforeEach(async () => {
    await seedAccounts([{name: 'Main wallet', password: P1}]);
  });

  it('first wallet on the phone: the Valu calls use the new account, its network and its session', async () => {
    store.dispatch(signOut());
    expect(() => ValuProvider.activeAccount).toThrow();

    await createWallet(run(), {getState: store.getState, dispatch: store.dispatch});

    const auth = store.getState().authentication;
    expect(auth.signedIn).toBe(true);
    expect(ValuProvider.activeAccount.accountHash).toBe(hashOf('New wallet'));
    expect(ValuProvider.credentialKey('VRSCTEST')).toBe(`${hashOf('New wallet')}:VRSCTEST`);
    expect(ValuProvider.networkContext.network).toBe('VRSCTEST');
    // The wallet signature of the check (signIdProvisioningRequest -> requestPrivKey) decrypts the
    // key with the session password of this account.
    await expect(requestPassword()).resolves.toBe(PASSWORD);
  });

  it('another account was open before (import path): the check uses the new one, not the old one', async () => {
    await signInAs('Main wallet', P1);
    await createWallet(run({path: 'import', secret: 'fixture import phrase for this test only', testProfile: false}), {
      getState: store.getState,
      dispatch: store.dispatch,
    });
    expect(ValuProvider.activeAccount.accountHash).toBe(hashOf('New wallet'));
    expect(ValuProvider.networkContext.network).toBe('VRSC');
    await expect(requestPassword()).resolves.toBe(PASSWORD);
  });
});
