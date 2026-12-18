// The stored Valu login of a removed profile (review 2026-12-18). The login is stored in the
// Keychain under the account hash, and account hashes come from profile names: a new wallet that
// reuses the name of a removed profile must never use that profile's login. The removal and the
// creation under a name clear it (accountActions clearAccountLeftovers, UserData addUser). Real
// storage, dispatchers and store; the Keychain's generic passwords are an in-memory fake. No stored
// value is printed: the tests compare service names and presence only.
jest.setTimeout(60000);

import Keychain from 'react-native-keychain';
import {P1, hashOf, installMemoryFiles, seedAccounts, seedOf, signInAs, storedUsers} from '../../../tests/helpers/accountFixtures';
import {addUser} from '../../../actions/actions/UserData';
import {clearAccountLeftovers} from '../accountActions';
import ValuProvider from '../../../utils/services/ValuProvider';

const loginService = (name, network) => `valu.api.v2.${hashOf(name)}.${network}`;
let generic;
const installMemoryGeneric = () => {
  generic = new Map();
  Keychain.setGenericPassword.mockImplementation(async (username, password, {service}) => {
    generic.set(service, {username, password});
    return true;
  });
  Keychain.getGenericPassword.mockImplementation(async ({service}) => (generic.has(service) ? {service, ...generic.get(service)} : false));
  Keychain.resetGenericPassword.mockImplementation(async ({service}) => generic.delete(service));
};
const storeLogin = async (name, network) => {
  await new (require('../../../utils/services/ValuApi').ValuApi)().writeStoredCredentials(network, {apiKey: `key of ${name}`, apiSecret: 'x'.repeat(16), accountId: `account of ${name}`}, hashOf(name));
};
const loginsOf = name => ['VRSC', 'VRSCTEST'].filter(network => generic.has(loginService(name, network)));

beforeEach(async () => {
  installMemoryGeneric();
  await seedAccounts([{name: 'Main wallet', password: P1}]);
  await signInAs('Main wallet', P1);
  installMemoryFiles();
  await storeLogin('Bob', 'VRSC');
  await storeLogin('Bob', 'VRSCTEST');
  await storeLogin('Main wallet', 'VRSCTEST');
  ValuProvider.credentials[`${hashOf('Bob')}:VRSCTEST`] = {apiKey: 'in memory', apiSecret: 'y'.repeat(16), accountId: 'a'};
});

it('the cleanup of a removed profile (and before a new one takes its name) removes its stored and kept Valu login; other profiles keep theirs', async () => {
  expect(loginsOf('Bob')).toEqual(['VRSC', 'VRSCTEST']);
  await clearAccountLeftovers(hashOf('Bob'), 'Bob');
  expect(loginsOf('Bob')).toEqual([]);
  expect(ValuProvider.credentials[`${hashOf('Bob')}:VRSCTEST`]).toBeUndefined();
  expect(await ValuProvider.readStoredCredentials('VRSCTEST', hashOf('Bob'))).toBeNull();
  expect(loginsOf('Main wallet')).toEqual(['VRSCTEST']);
});

it('old screens: a new profile never gets the Valu login left under its name', async () => {
  await addUser('Bob', {electrum: seedOf('Bob')}, P1, await storedUsers());
  expect(loginsOf('Bob')).toEqual([]);
  expect(ValuProvider.credentials[`${hashOf('Bob')}:VRSCTEST`]).toBeUndefined();
  expect(loginsOf('Main wallet')).toEqual(['VRSCTEST']);
});

it('old screens: when the stored login cannot be removed, the profile is not made', async () => {
  Keychain.resetGenericPassword.mockImplementation(async () => {
    throw new Error('Keychain unavailable');
  });
  await expect(addUser('Bob', {electrum: seedOf('Bob')}, P1, await storedUsers())).rejects.toThrow();
  expect((await storedUsers()).map(u => u.id)).toEqual(['Main wallet']);
});
