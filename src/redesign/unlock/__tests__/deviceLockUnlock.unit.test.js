// "Lock your wallet" (option B) at unlock: a phone lock account opens with the system prompt and
// has no password field. A cancel leaves the retry button. A secret that is gone (passcode or screen
// lock removed, item deleted) shows "This phone can no longer open the wallet" with Restore from
// backup, never a password field. Password accounts keep the password field.
import React from 'react';
import {act, create} from 'react-test-renderer';

let mockAccounts = [];
let mockSuppress = false;
const mockUnlock = jest.fn();
const mockRead = jest.fn();
const mockStatus = jest.fn();
const mockHold = jest.fn();
const mockSupport = jest.fn();
const mockRemove = jest.fn();
const mockWalletOpens = jest.fn();
jest.mock('react-redux', () => ({
  useDispatch: () => jest.fn(),
  useSelector: fn =>
    fn({settings: {generalWalletSettings: {defaultAccount: 'a'}}, authentication: {suppressUnlockAutoBiometrics: mockSuppress}}),
}));
jest.mock('../../../hooks/useObjectSelector', () => ({useObjectSelector: () => mockAccounts}));
jest.mock('../../../utils/keychain/keychain', () => ({
  getSupportedBiometryType: jest.fn(() => Promise.resolve({biometry: true, display_name: 'Face ID'})),
  isBiometricPasswordNotFoundError: () => false,
}));
jest.mock('../../../utils/keychain/deviceLock', () => ({
  DEVICE_LOCK_ERRORS: {
    CANCELLED: 'DEVICE_LOCK_CANCELLED',
    MISSING: 'DEVICE_LOCK_MISSING',
    NO_LOCK: 'DEVICE_LOCK_NO_LOCK',
    UNSUPPORTED: 'DEVICE_LOCK_UNSUPPORTED',
    FAILED: 'DEVICE_LOCK_FAILED',
  },
  readDeviceLockSecret: (...a) => mockRead(...a),
  getDeviceLockSecretStatus: (...a) => mockStatus(...a),
  getDeviceLockSupport: (...a) => mockSupport(...a),
}));
jest.mock('../../../utils/asyncStore/authDataStorage', () => ({readStoredAccounts: jest.fn(async () => [])}));
const mockBioRead = jest.fn();
jest.mock('../../../utils/keychain/biometrics', () => ({getUnlockBiometricPassword: (...a) => mockBioRead(...a)}));
jest.mock('../../accounts/accountActions', () => ({
  accountsWithOwnPassword: jest.fn(() => new Promise(() => {})),
  adoptUnlockPassword: jest.fn(() => Promise.resolve()),
  clearUnlockNotice: jest.fn(),
  isWrongPasswordError: e => /incorrect password/i.test(String(e?.message)),
  peekUnlockNotice: () => null,
  removeLockedAccount: (...a) => mockRemove(...a),
  walletOpensWith: (...a) => mockWalletOpens(...a),
  subscribeUnlockNotice: () => () => {},
  unlockWithPassword: (...a) => mockUnlock(...a),
}));
jest.mock('../../accounts/accountList', () => ({
  unlockPromptText: (accounts, account, o) => `${o?.lead ?? 'Enter your password'} to unlock Valu Wallet.`,
  profileDisplayName: account => account?.id ?? '',
}));
jest.mock('../../state/profileLook', () => ({useProfileLook: () => null}));
jest.mock('../../components/OnboardingBackground', () => ({__esModule: true, default: () => null, useBackgroundControls: () => ({fadeTo: jest.fn()})}));
// The password sheet: its content is always in the tree (a test opens it with the field's props).
jest.mock('../../components/Sheet', () => ({
  __esModule: true,
  default: ({children}) => children,
  BackdropSourceContext: require('react').createContext(null),
}));
jest.mock('../../components/PasswordPill', () => {
  const {View} = require('react-native');
  return props => <View {...props} />;
});
jest.mock('../../components/darkSystemStyle', () => ({useDarkSystemStyle: () => {}}));
jest.mock('../../components/ValuButton', () => {
  const {View} = require('react-native');
  const Button = props => <View {...props} />;
  return {__esModule: true, default: Button, TextLink: Button};
});
jest.mock('../../components/Layout', () => {
  const {Text} = require('react-native');
  return {
    ErrorText: ({children}) => (children ? <Text testID="error-text">{children}</Text> : null),
    LogoTile: () => null,
    useBottomGap: () => 0,
    useColumnWidth: () => 300,
    useTopBarTop: () => 40,
  };
});
jest.mock('../../components/Icon', () => () => null);
jest.mock('../../components/press', () => ({RIPPLE_ICON: {}}));
jest.mock('../../state/redesignState', () => ({setRedesignEnabled: jest.fn(), setHoldOnboarding: (...a) => mockHold(...a)}));
jest.mock('../../state/useDeeplinkForward', () => ({useDeeplinkForward: () => {}}));
import {Alert} from 'react-native';
import ReturningUser from '../ReturningUser';
import {checkWithDeviceLock, lockStateAtStart, lockStateOfError, readSecret, selectOpenDeviceLock} from '../deviceLockUnlock';
import {__resetBiometryForTests} from '../../logic/biometryCache';

const SECRET = Buffer.alloc(32, 1).toString('base64');
const err = code => Object.assign(new Error('x'), {code});
// The outermost element with this testID (a mocked button renders a View with the same props).
const byId = (tree, id) =>
  tree.root.findAll(n => n.props?.testID === id && typeof n.type !== 'string' && n.parent?.props?.testID !== id);
const text = tree =>
  tree.root
    .findAll(n => typeof n.props?.children === 'string')
    .map(n => n.props.children)
    .join(' | ');

const render = async () => {
  let tree;
  await act(async () => {
    tree = create(<ReturningUser navigation={{addListener: () => () => {}, navigate: jest.fn()}} />);
  });
  await act(async () => {});
  return tree;
};

describe('unlock screen of a phone lock account', () => {
  beforeEach(() => {
    __resetBiometryForTests();
    mockAccounts = [{accountHash: 'a', id: 'Main', deviceLock: true, biometry: false}];
    mockSuppress = false;
    mockUnlock.mockReset().mockResolvedValue({accountHash: 'a', biometry: false});
    mockRead.mockReset();
    mockStatus.mockReset().mockResolvedValue('present');
    mockHold.mockReset();
    mockBioRead.mockReset();
    mockSupport.mockReset().mockResolvedValue({supported: true, reason: null, biometric: true});
    mockRemove.mockReset().mockResolvedValue([]);
    mockWalletOpens.mockReset().mockResolvedValue(false);
    jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  });
  afterEach(() => jest.restoreAllMocks());

  it('opens with the system prompt on arrival; no password field and no old wallet UI link', async () => {
    mockRead.mockResolvedValue(SECRET);
    const tree = await render();
    expect(mockRead).toHaveBeenCalledTimes(1);
    expect(mockUnlock).toHaveBeenCalledWith('a', SECRET, {typed: false});
    expect(byId(tree, 'unlock-password')).toHaveLength(0);
    expect(byId(tree, 'unlock-old-ui')).toHaveLength(0);
    // Never the Face ID vault of password accounts.
    expect(mockBioRead).not.toHaveBeenCalled();
  });

  it('a cancel leaves the unlock button; a tap asks again', async () => {
    mockRead.mockRejectedValueOnce(err('DEVICE_LOCK_CANCELLED')).mockResolvedValueOnce(SECRET);
    const tree = await render();
    expect(mockUnlock).not.toHaveBeenCalled();
    const button = byId(tree, 'unlock-device')[0];
    // Lock screen A: one "Unlock" button; the screen reader hears what opens it.
    expect(button.props.label).toBe('Unlock');
    expect(button.props.accessibilityLabel).toBe('Unlock with Face ID');
    expect(byId(tree, 'error-text')).toHaveLength(0);
    await act(async () => {
      await button.props.onPress();
    });
    expect(mockRead).toHaveBeenCalledTimes(2);
    expect(mockUnlock).toHaveBeenCalledWith('a', SECRET, {typed: false});
  });

  it('after an explicit lock no prompt comes by itself', async () => {
    mockSuppress = true;
    const tree = await render();
    expect(mockRead).not.toHaveBeenCalled();
    expect(byId(tree, 'unlock-device')).toHaveLength(1);
  });

  it('a secret that is gone shows the restore path at once, with no prompt and no password field', async () => {
    mockStatus.mockResolvedValue('missing');
    const tree = await render();
    expect(mockRead).not.toHaveBeenCalled();
    expect(text(tree)).toContain('This phone can no longer open the wallet.');
    expect(byId(tree, 'unlock-password')).toHaveLength(0);
    const restore = byId(tree, 'unlock-restore')[0];
    expect(restore.props.label).toBe('Restore from backup');
    await act(async () => restore.props.onPress());
    expect(mockHold).toHaveBeenCalledWith(true);
  });

  it('a secret found gone at the prompt (key invalidated) shows the restore path', async () => {
    mockRead.mockRejectedValue(err('DEVICE_LOCK_MISSING'));
    const tree = await render();
    expect(text(tree)).toContain('This phone can no longer open the wallet.');
    expect(byId(tree, 'unlock-restore')).toHaveLength(1);
  });

  it('a stored secret that does not open the wallet is the same: restore, never a password field', async () => {
    mockRead.mockResolvedValue(SECRET);
    mockUnlock.mockRejectedValue(new Error('Incorrect password'));
    const tree = await render();
    expect(text(tree)).toContain('This phone can no longer open the wallet.');
    expect(byId(tree, 'unlock-password')).toHaveLength(0);
  });

  it('a secret that opens the wallet but not another record (damaged): a retry, never restore or remove', async () => {
    mockRead.mockResolvedValue(SECRET);
    mockUnlock.mockRejectedValue(new Error('Incorrect password'));
    mockWalletOpens.mockResolvedValue(true);
    const tree = await render();
    expect(mockWalletOpens).toHaveBeenCalledWith('a', SECRET);
    expect(text(tree)).not.toContain('This phone can no longer open the wallet.');
    expect(text(tree)).toContain('Could not unlock. Try again.');
    expect(byId(tree, 'unlock-device-remove')).toHaveLength(0);
  });

  it('Android prompt slot still busy: silent on arrival, a tap says so', async () => {
    const busy = Object.assign(new Error('x'), {code: 'DEVICE_LOCK_CANCELLED', causeCode: 'E_BIOMETRIC_AUTH_IN_PROGRESS'});
    mockRead.mockRejectedValue(busy);
    const tree = await render();
    expect(byId(tree, 'error-text')).toHaveLength(0);
    await act(async () => byId(tree, 'unlock-device')[0].props.onPress());
    expect(text(tree)).toContain('The phone lock is busy. Wait a moment and try again.');
  });

  it('a system cancel (Android ERROR_CANCELED, mapped to cancel) shows no error line and keeps the button', async () => {
    mockRead.mockRejectedValue(Object.assign(new Error('x'), {code: 'DEVICE_LOCK_CANCELLED', causeCode: 'E_BIOMETRIC_AUTH_CANCELLED'}));
    const tree = await render();
    await act(async () => byId(tree, 'unlock-device')[0].props.onPress());
    expect(byId(tree, 'error-text')).toHaveLength(0);
    expect(byId(tree, 'unlock-device')).toHaveLength(1);
  });

  it('Android re-check round 2: a prompt left open until the watchdog closes it is a cancel: no error line, the button stays and works', async () => {
    // deviceLock.readDeviceLockSecret maps E_BIOMETRIC_AUTH_TIMEOUT to FAILED and keeps the native code.
    const timedOut = Object.assign(new Error('x'), {code: 'DEVICE_LOCK_FAILED', causeCode: 'E_BIOMETRIC_AUTH_TIMEOUT'});
    mockRead.mockRejectedValueOnce(timedOut).mockRejectedValueOnce(timedOut).mockResolvedValueOnce(SECRET);
    const tree = await render();
    expect(text(tree)).not.toContain('Could not unlock. Try again.');
    expect(byId(tree, 'error-text')).toHaveLength(0);
    // A tap that times out again: still silent.
    await act(async () => byId(tree, 'unlock-device')[0].props.onPress());
    expect(byId(tree, 'error-text')).toHaveLength(0);
    expect(mockUnlock).not.toHaveBeenCalled();
    await act(async () => byId(tree, 'unlock-device')[0].props.onPress());
    expect(mockRead).toHaveBeenCalledTimes(3);
    expect(mockUnlock).toHaveBeenCalledWith('a', SECRET, {typed: false});
  });

  it('any other failed prompt still says so', async () => {
    mockRead.mockRejectedValue(Object.assign(new Error('x'), {code: 'DEVICE_LOCK_FAILED', causeCode: 'E_BIOMETRIC_AUTH_RETRYABLE'}));
    const tree = await render();
    expect(text(tree)).toContain('Could not unlock. Try again.');
    expect(byId(tree, 'unlock-device')).toHaveLength(1);
  });

  it('no passcode now: says to set one, keeps Try (unlock) and offers Restore', async () => {
    mockStatus.mockResolvedValue('no-lock');
    const tree = await render();
    expect(mockRead).not.toHaveBeenCalled();
    expect(text(tree)).toMatch(/Set a (passcode|screen lock) and try again/);
    expect(byId(tree, 'unlock-device')).toHaveLength(1);
    expect(byId(tree, 'unlock-restore')).toHaveLength(1);
  });

  it('lock screen A: names the wallet, never a profile or a password', async () => {
    mockSuppress = true;
    const tree = await render();
    expect(text(tree)).toContain('Valu Wallet is locked');
    expect(text(tree)).not.toMatch(/password|Main/i);
  });

  it('the button follows the Lock step check: no biometric there -> the passcode', async () => {
    mockSuppress = true;
    mockSupport.mockResolvedValue({supported: true, reason: null, biometric: false});
    const tree = await render();
    expect(byId(tree, 'unlock-device')[0].props.accessibilityLabel).toBe('Unlock with passcode');
  });

  it('restore screen: Remove from this phone asks first, with the Remove profile words', async () => {
    mockStatus.mockResolvedValue('missing');
    const tree = await render();
    const link = byId(tree, 'unlock-device-remove')[0];
    expect(link.props.label).toBe('Remove from this phone');
    await act(async () => link.props.onPress());
    expect(Alert.alert).toHaveBeenCalledTimes(1);
    const [title, body, buttons] = Alert.alert.mock.calls[0];
    expect(title).toBe('Remove Main?');
    expect(body).toBe(
      'This removes the profile and its wallet from this phone. You need the recovery phrase to get the wallet back.',
    );
    expect(buttons.map(b => [b.text, b.style])).toEqual([
      ['Keep profile', 'cancel'],
      ['Remove profile', 'destructive'],
    ]);
    // Keep: nothing is removed.
    expect(mockRemove).not.toHaveBeenCalled();
    await act(async () => buttons[1].onPress());
    expect(mockRemove).toHaveBeenCalledWith({accountHash: 'a'});
    expect(byId(tree, 'error-text')).toHaveLength(0);
  });

  it('a removal that fails says so and keeps the restore screen', async () => {
    mockStatus.mockResolvedValue('missing');
    mockRemove.mockRejectedValue(Object.assign(new Error('x'), {code: 'REMOVE_FAILED'}));
    const tree = await render();
    await act(async () => byId(tree, 'unlock-device-remove')[0].props.onPress());
    await act(async () => Alert.alert.mock.calls[0][2][1].onPress());
    expect(text(tree)).toContain('Profile not removed. Try again.');
    expect(byId(tree, 'unlock-restore')).toHaveLength(1);
  });

  it('the remove link shows only on the restore screen', async () => {
    mockSuppress = true;
    const tree = await render();
    expect(byId(tree, 'unlock-device-remove')).toHaveLength(0);
  });

  it('a password account keeps Face ID and its password (in the "Use password" sheet); no old wallet UI link', async () => {
    mockAccounts = [{accountHash: 'a', id: 'Main', biometry: true}];
    mockSuppress = true;
    const tree = await render();
    expect(byId(tree, 'unlock-password').length).toBeGreaterThan(0);
    expect(byId(tree, 'unlock-use-password')).toHaveLength(1);
    expect(byId(tree, 'unlock-device')).toHaveLength(0);
    expect(byId(tree, 'unlock-old-ui')).toHaveLength(0);
    expect(mockStatus).not.toHaveBeenCalled();
  });
});

describe('phone lock helpers', () => {
  it('maps the store errors to unlock states', () => {
    expect(lockStateOfError(err('DEVICE_LOCK_CANCELLED'))).toBe('cancelled');
    expect(lockStateOfError(err('DEVICE_LOCK_MISSING'))).toBe('missing');
    // A module that is not there (old binary) is a retry, not the restore path.
    expect(lockStateOfError(err('DEVICE_LOCK_UNSUPPORTED'))).toBe('failed');
    expect(lockStateOfError(err('DEVICE_LOCK_NO_LOCK'))).toBe('no-lock');
    expect(lockStateOfError(err('E_OTHER'))).toBe('failed');
    // A prompt the system closed (Android ERROR_CANCELED) is a cancel, as the user's.
    expect(lockStateOfError(err('DEVICE_LOCK_CANCELLED'))).toBe('cancelled');
  });

  it('readSecret: a prompt the Android watchdog closed is a cancel (not busy); other failures stay failed', async () => {
    const read = jest.fn(async () => {
      throw Object.assign(new Error('x'), {code: 'DEVICE_LOCK_FAILED', causeCode: 'E_BIOMETRIC_AUTH_TIMEOUT'});
    });
    expect(await readSecret('t', {deps: {readDeviceLockSecret: read}})).toEqual({state: 'cancelled'});
    read.mockImplementation(async () => {
      throw Object.assign(new Error('x'), {code: 'DEVICE_LOCK_FAILED', causeCode: 'E_BIOMETRIC_AUTH_RETRYABLE'});
    });
    expect(await readSecret('t', {deps: {readDeviceLockSecret: read}})).toEqual({state: 'failed'});
  });

  it('start state: missing, no-lock, else ask the prompt', async () => {
    const at = status => lockStateAtStart({deps: {getDeviceLockSecretStatus: async () => status}});
    expect(await at('missing')).toBe('missing');
    expect(await at('no-lock')).toBe('no-lock');
    expect(await at('present')).toBeNull();
    expect(await at('unknown')).toBeNull();
  });

  it('wallet check: the secret goes to the same check as a typed password', async () => {
    const check = jest.fn(async pw => ({seeds: {electrum: 'fixture'}, password: pw}));
    const ok = await checkWithDeviceLock('Show your recovery phrase', check, {deps: {readDeviceLockSecret: async () => SECRET}});
    expect(check).toHaveBeenCalledWith(SECRET);
    expect(ok).toEqual({seeds: {electrum: 'fixture'}, password: SECRET});
  });

  it('wallet check: cancel, a missing secret, or a secret that does not open the wallet give no seeds', async () => {
    const check = jest.fn(async () => {
      throw new Error('Incorrect password');
    });
    const read = e => ({readDeviceLockSecret: async () => Promise.reject(err(e))});
    expect(await checkWithDeviceLock('t', check, {deps: read('DEVICE_LOCK_CANCELLED')})).toEqual({state: 'cancelled'});
    expect(await checkWithDeviceLock('t', check, {deps: read('DEVICE_LOCK_MISSING')})).toEqual({state: 'missing'});
    expect(check).not.toHaveBeenCalled();
    expect(await checkWithDeviceLock('t', check, {deps: {readDeviceLockSecret: async () => SECRET}})).toEqual({state: 'missing'});
    // Storage busy after a good prompt: a retry, never "this phone can no longer open the wallet".
    const busy = jest.fn(async () => {
      throw new Error('Storage is busy');
    });
    expect(await checkWithDeviceLock('t', busy, {deps: {readDeviceLockSecret: async () => SECRET}})).toEqual({state: 'failed'});
    expect(await readSecret('t', {deps: read('DEVICE_LOCK_NO_LOCK')})).toEqual({state: 'no-lock'});
  });

  it('the open account is a phone lock account by its stored record', () => {
    const state = flag => ({authentication: {activeAccount: {accountHash: 'a'}, accounts: [{accountHash: 'a', deviceLock: flag}]}});
    expect(selectOpenDeviceLock(state(true))).toBe(true);
    expect(selectOpenDeviceLock(state(undefined))).toBe(false);
    expect(selectOpenDeviceLock({authentication: {activeAccount: null, accounts: []}})).toBe(false);
  });
});
