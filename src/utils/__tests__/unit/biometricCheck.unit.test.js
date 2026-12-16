// confirmBiometric (Use Face ID step): the caller's validity check runs after the check-item write and
// before the read; a stale attempt shows no prompt, and the throwaway item is removed on every path.
const mockKeychain = {
  setGenericPassword: jest.fn(),
  getGenericPassword: jest.fn(),
  resetGenericPassword: jest.fn(),
};
jest.mock('react-native-keychain', () => ({
  ACCESS_CONTROL: {BIOMETRY_CURRENT_SET: 'BiometryCurrentSet', BIOMETRY_ANY: 'BiometryAny'},
  ACCESSIBLE: {WHEN_PASSCODE_SET_THIS_DEVICE_ONLY: 'AccessibleWhenPasscodeSetThisDeviceOnly'},
  STORAGE_TYPE: {RSA: 'KeystoreRSAECB'},
  setGenericPassword: (...a) => mockKeychain.setGenericPassword(...a),
  getGenericPassword: (...a) => mockKeychain.getGenericPassword(...a),
  resetGenericPassword: (...a) => mockKeychain.resetGenericPassword(...a),
}));
import {BIOMETRIC_CHECK, confirmBiometric} from '../../keychain/biometricCheck';

describe('confirmBiometric', () => {
  beforeEach(() => {
    Object.values(mockKeychain).forEach(fn => fn.mockReset());
    mockKeychain.setGenericPassword.mockResolvedValue(true);
    mockKeychain.resetGenericPassword.mockResolvedValue(true);
    mockKeychain.getGenericPassword.mockResolvedValue({username: 'x', password: 'check'});
  });

  it('a current attempt reads behind the prompt and removes the item', async () => {
    const isCurrent = jest.fn(() => true);
    await expect(confirmBiometric('T', {isCurrent})).resolves.toBe(BIOMETRIC_CHECK.OK);
    expect(isCurrent).toHaveBeenCalledTimes(1);
    expect(mockKeychain.getGenericPassword).toHaveBeenCalledTimes(1);
    expect(mockKeychain.resetGenericPassword).toHaveBeenCalledTimes(1);
  });

  it('an attempt that is no longer current after the write: no prompt, cancelled, item removed', async () => {
    await expect(confirmBiometric('T', {isCurrent: async () => false})).resolves.toBe(BIOMETRIC_CHECK.CANCELLED);
    expect(mockKeychain.setGenericPassword).toHaveBeenCalledTimes(1);
    expect(mockKeychain.getGenericPassword).not.toHaveBeenCalled();
    expect(mockKeychain.resetGenericPassword).toHaveBeenCalledTimes(1);
  });

  it('a failed write still removes the item and never throws', async () => {
    mockKeychain.setGenericPassword.mockRejectedValueOnce(new Error('write failed'));
    await expect(confirmBiometric('T')).resolves.toBe(BIOMETRIC_CHECK.FAILED);
    expect(mockKeychain.getGenericPassword).not.toHaveBeenCalled();
    expect(mockKeychain.resetGenericPassword).toHaveBeenCalledTimes(1);
  });
});
