// The Lock step guard (secretReplaceable) with the REAL account reader of authDataStorage: only the
// storage read and the secret status are faked. No account record (a new phone, or an iOS reinstall
// that kept the keychain secret) means no profile uses the phone lock: the write may go ahead.
jest.mock('../../../utils/keychain/deviceLock', () => ({
  getDeviceLockSupport: jest.fn(),
  getDeviceLockSecretStatus: jest.fn(),
}));
import {getDeviceLockSecretStatus} from '../../../utils/keychain/deviceLock';
import {SecureStorage} from '../../../utils/keychain/secureStore';
import {USER_DATA_STORAGE_INTERNAL_KEY} from '../../../../env/index';
import {secretReplaceable} from '../deviceLockProbe';

const record = users => JSON.stringify({users});
const user = (id, extra = {}) => ({id, accountHash: `hash(${id})`, encryptedKeys: {electrum: 'cipher'}, ...extra});

let raw;
beforeEach(() => {
  raw = null;
  jest.spyOn(SecureStorage, 'getItem').mockImplementation(async key => (key === USER_DATA_STORAGE_INTERNAL_KEY ? raw : null));
});
afterEach(() => jest.restoreAllMocks());

describe('Lock Valu Wallet guard with the real account reader', () => {
  it('no account record with a stored secret (an iOS reinstall): the write may go ahead', async () => {
    for (const status of ['present', 'unknown', 'no-lock']) {
      getDeviceLockSecretStatus.mockResolvedValue(status);
      await expect(secretReplaceable()).resolves.toBe(true);
    }
  });

  it('a read that throws refuses, whatever the secret status', async () => {
    SecureStorage.getItem.mockRejectedValue(new Error('busy'));
    getDeviceLockSecretStatus.mockResolvedValue('missing');
    await expect(secretReplaceable()).resolves.toBe(false);
  });

  it('no account record and no stored secret (a new phone): the write may go ahead', async () => {
    getDeviceLockSecretStatus.mockResolvedValue('missing');
    await expect(secretReplaceable()).resolves.toBe(true);
  });

  it('a damaged or unparsable account record refuses, whatever the secret status', async () => {
    getDeviceLockSecretStatus.mockResolvedValue('missing');
    for (const bad of ['{not json', JSON.stringify({users: 'x'}), JSON.stringify([1])]) {
      raw = bad;
      await expect(secretReplaceable()).resolves.toBe(false);
    }
  });

  it('a readable list: password profiles only allows; a phone lock profile needs the secret gone', async () => {
    getDeviceLockSecretStatus.mockResolvedValue('present');
    raw = record([user('A')]);
    await expect(secretReplaceable()).resolves.toBe(true);
    raw = record([user('A'), user('B', {deviceLock: true})]);
    await expect(secretReplaceable()).resolves.toBe(false);
    getDeviceLockSecretStatus.mockResolvedValue('missing');
    await expect(secretReplaceable()).resolves.toBe(true);
  });
});
