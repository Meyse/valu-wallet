// The wallet check before the recovery phrase, a chip or a cloud backup (useWalletAuth). A "Lock
// your wallet" account (option B) uses the system prompt only: the secret goes to the same check as
// a typed password, and a cancel or a gone secret never opens a password sheet it cannot fill. A
// password account keeps Face ID, then the password sheet.
import React from 'react';
import {act, create} from 'react-test-renderer';

let mockState;
const mockRead = jest.fn();
const mockCheckPin = jest.fn();
const mockBio = jest.fn();
jest.mock('react-redux', () => ({useSelector: fn => fn(mockState)}));
jest.mock('../../components/Sheet', () => {
  const {View} = require('react-native');
  return props => <View testID="sheet" visible={props.visible} />;
});
jest.mock('../../components/Icon', () => () => null);
jest.mock('../../components/PasswordPill', () => () => null);
jest.mock('../../components/Layout', () => ({ErrorText: () => null}));
jest.mock('../../../utils/asyncStore/authDataStorage', () => ({checkPinForUser: (...a) => mockCheckPin(...a)}));
jest.mock('../../../utils/keychain/biometrics', () => ({getUnlockBiometricPassword: (...a) => mockBio(...a)}));
jest.mock('../../../utils/keychain/keychain', () => ({getSupportedBiometryType: async () => ({biometry: true})}));
jest.mock('../../../utils/keychain/deviceLock', () => ({
  DEVICE_LOCK_ERRORS: {CANCELLED: 'DEVICE_LOCK_CANCELLED', MISSING: 'DEVICE_LOCK_MISSING', NO_LOCK: 'DEVICE_LOCK_NO_LOCK', UNSUPPORTED: 'U', FAILED: 'F'},
  readDeviceLockSecret: (...a) => mockRead(...a),
  getDeviceLockSecretStatus: async () => 'present',
}));
import {useWalletAuth} from '../useWalletAuth';

const SECRET = Buffer.alloc(32, 1).toString('base64');
const stateWith = record => ({
  authentication: {activeAccount: {accountHash: 'a', id: 'Main', biometry: record.biometry}, accounts: [{accountHash: 'a', id: 'Main', ...record}]},
});

let auth;
function Probe() {
  auth = useWalletAuth();
  return auth.element;
}
const render = async () => {
  let tree;
  await act(async () => {
    tree = create(<Probe />);
  });
  return tree;
};
const sheetOpen = tree => tree.root.findAll(n => n.props?.testID === 'sheet' && n.props.visible === true).length > 0;

describe('wallet check', () => {
  beforeEach(() => {
    mockRead.mockReset();
    mockCheckPin.mockReset().mockImplementation(async pw => ({electrum: `phrase for ${pw === SECRET ? 'secret' : pw}`}));
    mockBio.mockReset();
  });

  it('phone lock account: the system prompt, then the same seed check as a password', async () => {
    mockState = stateWith({deviceLock: true, biometry: false});
    mockRead.mockResolvedValue(SECRET);
    const tree = await render();
    let result;
    await act(async () => {
      result = await auth.ask();
    });
    expect(mockRead).toHaveBeenCalledWith('Show your recovery phrase');
    expect(mockCheckPin).toHaveBeenCalledWith(SECRET, 'Main', false);
    expect(result).toEqual({seeds: {electrum: 'phrase for secret'}, password: SECRET});
    expect(mockBio).not.toHaveBeenCalled();
    expect(sheetOpen(tree)).toBe(false);
  });

  it('phone lock account: a cancel or a gone secret resolves null with no password sheet', async () => {
    mockState = stateWith({deviceLock: true, biometry: false});
    mockRead.mockRejectedValueOnce(Object.assign(new Error('x'), {code: 'DEVICE_LOCK_CANCELLED'}));
    const tree = await render();
    let result;
    await act(async () => {
      result = await auth.ask();
    });
    expect(result).toBeNull();
    expect(auth.lockState()).toBe('cancelled');
    mockRead.mockRejectedValueOnce(Object.assign(new Error('x'), {code: 'DEVICE_LOCK_MISSING'}));
    await act(async () => {
      result = await auth.ask();
    });
    expect(result).toBeNull();
    expect(auth.lockState()).toBe('missing');
    expect(sheetOpen(tree)).toBe(false);
    expect(mockCheckPin).not.toHaveBeenCalled();
  });

  it('password account with Face ID off: the password sheet (unchanged)', async () => {
    mockState = stateWith({biometry: false});
    const tree = await render();
    act(() => {
      auth.ask();
    });
    await act(async () => {});
    expect(sheetOpen(tree)).toBe(true);
    expect(mockRead).not.toHaveBeenCalled();
    expect(auth.lockState()).toBeNull();
  });
});
