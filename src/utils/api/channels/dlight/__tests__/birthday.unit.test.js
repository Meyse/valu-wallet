// The birthday rules of shielded (dlight) wallets. The native module (react-native-verus) is the
// boundary: its capability and its new-wallet height are mocked per test.
import {Tools} from 'react-native-verus';
import {chooseNewWalletBirthdays, dlightBirthdayFor} from '../birthday';
import {setConfig} from '../state/walletFolder';

const VRSC = {id: 'VRSC', dlight_endpoints: ['lightwallet.verus.services:8120']};
const VRSCTEST = {id: 'VRSCTEST', dlight_endpoints: ['lightwalletd.verustest.net:8125']};

const nativeWith = ({support, birthday}) => {
  Tools.recentBirthdaySupport = jest.fn(() => support);
  Tools.getNewWalletBirthday = jest.fn(birthday);
};

afterEach(() => {
  delete Tools.recentBirthdaySupport;
  delete Tools.getNewWalletBirthday;
  jest.restoreAllMocks();
});

describe('chooseNewWalletBirthdays', () => {
  beforeEach(() => jest.spyOn(console, 'warn').mockImplementation(() => {}));

  it('stores the height the native module chose from the server tip', async () => {
    nativeWith({support: 1, birthday: async () => ({height: 4367102, source: 'server'})});

    expect(await chooseNewWalletBirthdays([VRSC])).toEqual({VRSC: 4367102});
    expect(Tools.getNewWalletBirthday).toHaveBeenCalledWith('lightwallet.verus.services', 8120, 'VRSC');
  });

  it('stores the newest bundled checkpoint the native module gives when it has no network', async () => {
    nativeWith({support: 1, birthday: async () => ({height: 4300000, source: 'bundle'})});

    expect(await chooseNewWalletBirthdays([VRSC])).toEqual({VRSC: 4300000});
  });

  it('stores no recent birthday for VRSCTEST and asks nothing: VRSCTEST scans from the Sapling activation', async () => {
    nativeWith({support: 1, birthday: async () => ({height: 1346564, source: 'server'})});

    expect(await chooseNewWalletBirthdays([VRSCTEST])).toEqual({});
    expect(Tools.getNewWalletBirthday).not.toHaveBeenCalled();
  });

  it('stores nothing, and asks nothing, when the native module has no support (Android today)', async () => {
    Tools.getNewWalletBirthday = jest.fn(async () => ({height: 4367102}));

    expect(await chooseNewWalletBirthdays([VRSC])).toEqual({});
    nativeWith({support: 0, birthday: async () => ({height: 4367102})});
    expect(await chooseNewWalletBirthdays([VRSC])).toEqual({});
    expect(Tools.getNewWalletBirthday).not.toHaveBeenCalled();
  });

  it('stores nothing when the native call fails or never answers', async () => {
    nativeWith({support: 1, birthday: async () => Promise.reject(new Error('offline'))});
    expect(await chooseNewWalletBirthdays([VRSC])).toEqual({});

    nativeWith({support: 1, birthday: () => new Promise(() => {})});
    expect(await chooseNewWalletBirthdays([VRSC], {timeoutMs: 10})).toEqual({});
  });

  it.each([
    ['the Sapling activation', 227520],
    ['a height below it', 100],
    ['no number', 'abc'],
    ['a fraction', 4367102.5],
  ])('stores nothing for %s', async (_, height) => {
    nativeWith({support: 1, birthday: async () => ({height})});

    expect(await chooseNewWalletBirthdays([VRSC])).toEqual({});
  });

  it('leaves other coins out', async () => {
    nativeWith({support: 1, birthday: async () => ({height: 2900000})});

    expect(await chooseNewWalletBirthdays([{id: 'ZEC', dlight_endpoints: ['lightwalletd.z.cash:9067']}])).toEqual({});
    expect(Tools.getNewWalletBirthday).not.toHaveBeenCalled();
  });
});

describe('dlightBirthdayFor', () => {
  it('gives the Sapling activation to an account with no stored birthday (every existing account and every import)', () => {
    nativeWith({support: 1});

    expect(dlightBirthdayFor({id: 'Old'}, 'VRSC')).toBe(227520);
    expect(dlightBirthdayFor({id: 'Old', dlightBirthdays: {}}, 'VRSCTEST')).toBe(1);
  });

  it('gives the stored birthday of a new wallet when the native module supports it', () => {
    nativeWith({support: 1});

    expect(dlightBirthdayFor({dlightBirthdays: {VRSC: 4367102}}, 'VRSC')).toBe(4367102);
  });

  it('gives the Sapling activation when the native module has no support, also with a stored birthday', () => {
    expect(dlightBirthdayFor({dlightBirthdays: {VRSC: 4367102}}, 'VRSC')).toBe(227520);
    nativeWith({support: 0});
    expect(dlightBirthdayFor({dlightBirthdays: {VRSC: 4367102}}, 'VRSC')).toBe(227520);
  });

  it('never uses a birthday stored for another coin, or a damaged one', () => {
    nativeWith({support: 1});

    expect(dlightBirthdayFor({dlightBirthdays: {VRSCTEST: 1346564}}, 'VRSC')).toBe(227520);
    expect(dlightBirthdayFor({dlightBirthdays: {VRSC: '4367102'}}, 'VRSC')).toBe(227520);
    expect(dlightBirthdayFor({dlightBirthdays: {VRSC: -5}}, 'VRSC')).toBe(227520);
    expect(dlightBirthdayFor({dlightBirthdays: {ZEC: 2900000}}, 'ZEC')).toBe(1);
    // A VRSCTEST birthday stored by an earlier test build: VRSCTEST scans from the Sapling activation.
    expect(dlightBirthdayFor({dlightBirthdays: {VRSCTEST: 1346564}}, 'VRSCTEST')).toBe(1);
  });
});

describe('setConfig', () => {
  it('passes the birthday it is given to the native module', async () => {
    const config = await setConfig('VRSC', 'vrsc', 'hash', 'host', 8120, 'seed', '', true, 4367102);

    expect(config.birthdayHeight).toBe(4367102);
  });

  it('passes the Sapling activation when it gets no birthday, as before', async () => {
    expect((await setConfig('VRSC', 'vrsc', 'hash', 'host', 8120, 'seed', '', false)).birthdayHeight).toBe(227520);
    expect((await setConfig('VRSCTEST', 'vrsc', 'hash', 'host', 8125, 'seed', '', false)).birthdayHeight).toBe(1);
  });
});
