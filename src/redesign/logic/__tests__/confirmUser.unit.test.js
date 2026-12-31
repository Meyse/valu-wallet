// The confirmation before an action that cannot be undone: Face ID (or the phone's biometry) or the
// Valu password, one of the two, and never the password for the caller.
import React from 'react';
import {act, create} from 'react-test-renderer';

let mockState;
const mockSession = jest.fn();
const mockBio = jest.fn();
const mockSupported = jest.fn();
const mockReadSecret = jest.fn();
jest.mock('../../../store', () => ({__esModule: true, default: {getState: () => mockState}}));
jest.mock('../../../utils/auth/authBox', () => ({requestPassword: (...a) => mockSession(...a)}));
jest.mock('../../../utils/keychain/biometrics', () => ({
  getUnlockBiometricPassword: (...a) => mockBio(...a),
  isBiometricPasswordUnavailableError: e => e?.code === 'GONE',
}));
jest.mock('../../../utils/keychain/biometricCheck', () => ({
  isBiometricCheckCancel: e => e?.code === '-128',
}));
jest.mock('../../../utils/keychain/keychain', () => ({getSupportedBiometryType: () => mockSupported()}));
jest.mock('../../../utils/keychain/deviceLock', () => ({
  DEVICE_LOCK_ERRORS: {CANCELLED: 'DEVICE_LOCK_CANCELLED', MISSING: 'DEVICE_LOCK_MISSING', NO_LOCK: 'DEVICE_LOCK_NO_LOCK'},
  readDeviceLockSecret: (...a) => mockReadSecret(...a),
  getDeviceLockSecretStatus: async () => 'present',
}));
jest.mock('../../components/Sheet', () => {
  const {View} = require('react-native');
  return props => (props.visible ? <View testID={props.testID} buttons={props.buttons}>{props.children}</View> : null);
});
jest.mock('../../components/Icon', () => () => null);
jest.mock('../../components/PasswordPill', () => props => {
  const {TextInput} = require('react-native');
  return <TextInput {...props} />;
});
jest.mock('../../components/Layout', () => ({ErrorText: ({children}) => children ?? null}));

import {confirmIcon, confirmUser} from '../confirmUser';
import {useConfirmUser} from '../../components/useConfirmUser';

const PASSWORD = 'the session password';
const profile = more => {
  const account = {accountHash: 'a', id: 'Main', ...more};
  return {authentication: {signedIn: true, sessionEpoch: 1, activeAccount: account, accounts: [account]}};
};
const coded = code => Object.assign(new Error('x'), {code});

beforeEach(() => {
  mockState = profile({biometry: true});
  mockSession.mockReset().mockResolvedValue(PASSWORD);
  mockBio.mockReset().mockResolvedValue({password: PASSWORD, shared: true});
  mockSupported.mockReset().mockResolvedValue({biometry: true});
  mockReadSecret.mockReset();
});

const askNever = jest.fn(() => {
  throw new Error('the password must not be asked');
});

describe('the picture on the button that asks', () => {
  const face = {display_name: 'Face ID', biometry: true};
  const finger = {display_name: 'Fingerprint', biometry: true};
  it.each([
    ['phone lock profile, Face ID', {deviceLock: true}, face, 'face'],
    ['phone lock profile, only the phone code', {deviceLock: true}, {display_name: 'Face ID', biometry: false}, null],
    ['biometry on, Face ID', {biometry: true}, face, 'face'],
    ['biometry on, Touch ID', {biometry: true}, {display_name: 'Touch ID', biometry: true}, 'finger'],
    ['biometry on, the phone has none now', {biometry: true}, {biometry: false}, null],
    ['biometry on, the phone not read yet', {biometry: true}, null, null],
    ['biometry off', {biometry: false}, face, null],
    ['Android fingerprint', {biometry: true}, finger, 'finger'],
    ['Android fingerprint, phone lock profile', {deviceLock: true}, finger, 'finger'],
  ])('%s', (_, account, phone, picture) => {
    expect(confirmIcon(profile(account), phone)).toBe(picture);
  });
});

describe('Face ID or fingerprint', () => {
  it('confirms, with the words of the caller, and gives no password back', async () => {
    const answer = await confirmUser({reason: 'Confirm the change', askPassword: askNever});
    expect(answer).toEqual({status: 'confirmed', reason: null});
    expect(mockBio).toHaveBeenCalledWith('a', 'Confirm the change', {androidPrompt: 'Confirm the change'});
    expect(JSON.stringify(answer)).not.toContain(PASSWORD);
  });

  it.each([['-128'], ['E_BIOMETRIC_AUTH_CANCELLED'], ['E_BIOMETRIC_AUTH_TIMEOUT']])('a closed prompt (%s) is a cancel, and asks no password', async code => {
    mockBio.mockRejectedValue(coded(code));
    expect((await confirmUser({reason: 'r', askPassword: askNever})).status).toBe('cancelled');
    expect(askNever).not.toHaveBeenCalled();
  });

  it('a lockout or an unknown error fails, and asks no password', async () => {
    mockBio.mockRejectedValueOnce(coded('-8'));
    expect(await confirmUser({reason: 'r', askPassword: askNever})).toEqual({status: 'failed', reason: 'lockout'});
    mockBio.mockRejectedValueOnce(new Error('keystore'));
    expect(await confirmUser({reason: 'r', askPassword: askNever})).toEqual({status: 'failed', reason: 'error'});
  });

  it('a lock or a switch while the prompt was open confirms nothing', async () => {
    mockBio.mockImplementation(async () => {
      mockState = {authentication: {...mockState.authentication, sessionEpoch: 2}};
      return {password: PASSWORD};
    });
    expect(await confirmUser({reason: 'r', askPassword: askNever})).toEqual({status: 'failed', reason: 'session'});
  });

  it('two taps give one confirmation', async () => {
    let open;
    mockBio.mockImplementation(() => new Promise(resolve => (open = resolve)));
    const first = confirmUser({reason: 'r', askPassword: askNever});
    expect(await confirmUser({reason: 'r', askPassword: askNever})).toEqual({status: 'failed', reason: 'busy'});
    await new Promise(setImmediate);
    open({password: PASSWORD});
    expect((await first).status).toBe('confirmed');
    expect(mockBio).toHaveBeenCalledTimes(1);
  });
});

describe('the password', () => {
  const askWith = (typed, answer = 'confirmed') => jest.fn(async ({check}) => {
    await check(typed);
    return answer;
  });
  const deps = {wait: async () => {}};

  it.each([
    ['off for this profile', () => (mockState = profile({biometry: false}))],
    ['the phone has none', () => mockSupported.mockResolvedValue({biometry: false})],
    ['the stored entry is gone', () => mockBio.mockRejectedValue(coded('GONE'))],
    ['the stored entry opens another profile', () => mockBio.mockResolvedValue({password: 'other'})],
  ])('is asked when biometry is not usable: %s', async (_, arrange) => {
    arrange();
    const ask = askWith(PASSWORD);
    expect((await confirmUser({reason: 'r', askPassword: ask, deps})).status).toBe('confirmed');
    expect(ask).toHaveBeenCalledTimes(1);
  });

  it('a wrong password never confirms, also when the sheet says so', async () => {
    mockState = profile({biometry: false});
    expect((await confirmUser({reason: 'r', askPassword: askWith('wrong'), deps})).status).toBe('cancelled');
    expect((await confirmUser({reason: 'r', askPassword: askWith(PASSWORD, 'cancelled'), deps})).status).toBe('cancelled');
  });

  it('a wrong password answers after the delay of the app', async () => {
    mockState = profile({biometry: false});
    const wait = jest.fn(async () => {});
    await confirmUser({reason: 'r', askPassword: askWith('wrong'), deps: {wait}});
    expect(wait).toHaveBeenCalledWith(5000);
  });
});

describe('a phone lock profile', () => {
  beforeEach(() => (mockState = profile({deviceLock: true})));
  it('uses the phone lock only', async () => {
    mockReadSecret.mockResolvedValue(PASSWORD);
    expect((await confirmUser({reason: 'r', askPassword: askNever})).status).toBe('confirmed');
    mockReadSecret.mockRejectedValue(coded('DEVICE_LOCK_CANCELLED'));
    expect((await confirmUser({reason: 'r', askPassword: askNever})).status).toBe('cancelled');
    mockReadSecret.mockRejectedValue(coded('DEVICE_LOCK_MISSING'));
    expect(await confirmUser({reason: 'r', askPassword: askNever})).toEqual({status: 'failed', reason: 'missing'});
    expect(mockBio).not.toHaveBeenCalled();
  });
});

describe('the password sheet', () => {
  let user;
  const Probe = () => {
    user = useConfirmUser();
    return user.element;
  };
  const input = tree => tree.root.findByProps({testID: 'confirm-user-input', label: 'Password'});
  const button = (tree, id) => tree.root.findByProps({testID: 'confirm-user-sheet'}).props.buttons.find(b => b.testID === id);
  const open = async () => {
    mockState = profile({biometry: false});
    let tree;
    let answer;
    await act(async () => {
      tree = create(<Probe />);
    });
    await act(async () => {
      answer = user.confirm({reason: 'r'});
      await new Promise(setImmediate);
    });
    return {tree, answer};
  };

  it('confirms the right password', async () => {
    const {tree, answer} = await open();
    await act(async () => input(tree).props.onChangeText(PASSWORD));
    await act(async () => button(tree, 'confirm-user-submit').onPress());
    expect((await answer).status).toBe('confirmed');
    expect(tree.root.findByProps({testID: 'confirm-user-sheet'}).props.visible).toBe(false);
  });

  it('Cancel, and a screen that goes away, confirm nothing', async () => {
    const first = await open();
    await act(async () => button(first.tree, 'confirm-user-cancel').onPress());
    expect((await first.answer).status).toBe('cancelled');
    const second = await open();
    await act(async () => second.tree.unmount());
    expect((await second.answer).status).toBe('cancelled');
  });
});
