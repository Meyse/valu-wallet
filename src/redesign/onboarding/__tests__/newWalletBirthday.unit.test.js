// A new wallet (create path) stores the shielded birthday that the native module chose, with the
// account record, in the same storage write. An import, a testnet wallet in a release build and a
// native module without support store none, so they scan from the Sapling activation as before.
// Real storage and store; the account loader is mocked at its module, the native module per test.
jest.setTimeout(60000);

jest.mock('../../../actions/actionDispatchers', () => ({
  initializeAccountData: jest.fn(async () => {}),
  clearActiveAccountLifecycles: jest.fn(async () => {}),
}));

import AsyncStorage from '@react-native-async-storage/async-storage';
import {Tools} from 'react-native-verus';
import {installMemoryFiles, store, userNamed} from '../../../tests/helpers/accountFixtures';
import {createWallet} from '../createWallet';
import {devTestnetZSeedEnabled, setDebugTestnetZSeed} from '../debugTestnetZSeed';

// The BIP39 test vector (public, holds no funds).
const PHRASE_24 =
  'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon ' +
  'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon art';

const run = changes => ({
  path: 'create',
  profileName: 'New wallet',
  secret: null,
  password: 'fixture password',
  seedHasZ: false,
  testProfile: false,
  useBiometrics: false,
  cloudBackupId: null,
  ...changes,
});

// The Redux store keeps the accounts of earlier tests: each test makes a wallet with its own name.
let count = 0;
const make = async (changes, deps = {devTestnetZSeed: async () => false}) => {
  const name = `New wallet ${++count}`;
  await createWallet(run({profileName: name, ...changes}), {getState: store.getState, dispatch: store.dispatch}, deps);
  return userNamed(name);
};

const nativeWith = ({support, height = 4367102}) => {
  Tools.recentBirthdaySupport = jest.fn(() => support);
  Tools.getNewWalletBirthday = jest.fn(async () => ({height, source: 'server'}));
};

beforeEach(async () => {
  installMemoryFiles();
  await AsyncStorage.clear();
  jest.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  delete Tools.recentBirthdaySupport;
  delete Tools.getNewWalletBirthday;
  jest.restoreAllMocks();
});

describe('new wallet birthday', () => {
  it('stores the VRSC birthday with a new mainnet wallet that has a Z seed', async () => {
    nativeWith({support: 1});

    const record = await make();

    expect(record.dlightBirthdays).toEqual({VRSC: 4367102});
    expect(record.encryptedKeys.dlight_private).toEqual(expect.any(String));
  });

  it('stores no birthday when the native module has no support', async () => {
    nativeWith({support: 0});

    const record = await make();

    expect(record.dlightBirthdays).toBeUndefined();
    expect(Tools.getNewWalletBirthday).not.toHaveBeenCalled();
  });

  it('stores no birthday when the native module cannot give a height', async () => {
    nativeWith({support: 1});
    Tools.getNewWalletBirthday.mockRejectedValue(new Error('offline'));

    const record = await make();

    expect(record.dlightBirthdays).toBeUndefined();
    expect(record.encryptedKeys.dlight_private).toEqual(expect.any(String));
  });

  it('stores no birthday for an imported (restored) phrase', async () => {
    nativeWith({support: 1});

    const record = await make({path: 'import', secret: PHRASE_24, seedHasZ: true});

    expect(record.dlightBirthdays).toBeUndefined();
    expect(record.encryptedKeys.dlight_private).toEqual(expect.any(String));
    expect(Tools.getNewWalletBirthday).not.toHaveBeenCalled();
  });

  it('keeps a new testnet wallet without a Z seed or a birthday when the debug switch is off', async () => {
    nativeWith({support: 1});

    const record = await make({testProfile: true});

    expect(record.encryptedKeys.dlight_private).toBeFalsy();
    expect(record.dlightBirthdays).toBeUndefined();
  });

  it('gives a new testnet wallet a Z seed and a VRSCTEST birthday with the debug switch on', async () => {
    nativeWith({support: 1, height: 1346564});

    const record = await make({testProfile: true}, {devTestnetZSeed: async () => true});

    expect(record.encryptedKeys.dlight_private).toEqual(expect.any(String));
    expect(record.dlightBirthdays).toEqual({VRSCTEST: 1346564});
    expect(Tools.getNewWalletBirthday).toHaveBeenCalledWith('lightwalletd.verustest.net', 8125, 'VRSCTEST');
  });
});

describe('debug testnet Z seed switch', () => {
  it('is read only in a debug build', async () => {
    await setDebugTestnetZSeed(true);

    expect(await devTestnetZSeedEnabled(true)).toBe(true);
    expect(await devTestnetZSeedEnabled(false)).toBe(false);
  });
});
