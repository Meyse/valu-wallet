// The unlock path never waits for the slow "accounts with their own password" read
// (logic/biometryCache.js scheduleKeptRead): unlock resolves while the read is still pending, and
// the read starts only after Home's first frames.
import React from 'react';
import {act, create} from 'react-test-renderer';

const mockOwn = jest.fn(() => new Promise(() => {})); // never ends
const mockUnlock = jest.fn(() => Promise.resolve({biometry: false}));
jest.mock('react-redux', () => ({
  useDispatch: () => jest.fn(),
  useSelector: fn => fn({settings: {generalWalletSettings: {defaultAccount: 'a'}}, authentication: {suppressUnlockAutoBiometrics: true}}),
}));
jest.mock('../../../hooks/useObjectSelector', () => ({useObjectSelector: () => [{accountHash: 'a', id: 'Main'}, {accountHash: 'b', id: 'Old'}]}));
jest.mock('../../../utils/keychain/keychain', () => ({
  getSupportedBiometryType: jest.fn(() => Promise.resolve({biometry: false})),
  isBiometricPasswordNotFoundError: () => false,
}));
jest.mock('../../../utils/keychain/biometrics', () => ({getUnlockBiometricPassword: jest.fn()}));
jest.mock('../../accounts/accountActions', () => ({
  accountsWithOwnPassword: (...a) => mockOwn(...a),
  adoptUnlockPassword: jest.fn(() => Promise.resolve()),
  clearUnlockNotice: jest.fn(),
  isWrongPasswordError: () => false,
  peekUnlockNotice: () => null,
  subscribeUnlockNotice: () => () => {},
  unlockWithPassword: (...a) => mockUnlock(...a),
}));
jest.mock('../../accounts/accountList', () => ({unlockPromptText: () => 'Unlock', profileDisplayName: account => account?.id ?? ''}));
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
jest.mock('../../components/ValuButton', () => ({__esModule: true, default: () => null, TextLink: () => null}));
jest.mock('../../components/Layout', () => ({ErrorText: () => null, LogoTile: () => null, useBottomGap: () => 0, useColumnWidth: () => 300, useTopBarTop: () => 40}));
jest.mock('../../components/Icon', () => () => null);
jest.mock('../../components/press', () => ({RIPPLE_ICON: {}}));
jest.mock('../../state/redesignState', () => ({setRedesignEnabled: jest.fn()}));
jest.mock('../../state/useDeeplinkForward', () => ({useDeeplinkForward: () => {}}));
import ReturningUser from '../ReturningUser';
import {KEPT_READ_DELAY_MS, __resetBiometryForTests, peekKept} from '../../logic/biometryCache';

let afterFrames = null;
describe('unlock and the kept-names read', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    __resetBiometryForTests();
    mockOwn.mockClear();
    // Home's first frames: the idle callback runs only when the test says so.
    global.requestIdleCallback = cb => ((afterFrames = cb), 1);
    global.cancelIdleCallback = jest.fn();
  });
  afterEach(() => jest.useRealTimers());

  it('completes while the read is pending; the read starts only later and is never awaited', async () => {
    let tree;
    await act(async () => {
      tree = create(<ReturningUser navigation={{addListener: () => () => {}, navigate: jest.fn()}} />);
    });
    const submit = tree.root.findAll(n => n.props?.testID === 'unlock-password' && n.props.onSubmitEditing)[0];
    await act(async () => {
      submit.props.onChangeText('pw');
    });
    const field = tree.root.findAll(n => n.props?.testID === 'unlock-password' && n.props.onSubmitEditing)[0];
    let done = false;
    await act(async () => {
      field.props.onSubmitEditing();
      await Promise.resolve();
      done = true;
    });
    expect(mockUnlock).toHaveBeenCalled();
    expect(done).toBe(true);
    // Unlocked (no error text, not busy) and the read has not even started.
    expect(mockOwn).not.toHaveBeenCalled();
    expect(afterFrames).toEqual(expect.any(Function));
    await act(async () => {
      jest.advanceTimersByTime(KEPT_READ_DELAY_MS + 100);
    });
    expect(mockOwn).not.toHaveBeenCalled(); // not before the interactions of Home (idle) comes
    await act(async () => {
      afterFrames();
      jest.advanceTimersByTime(KEPT_READ_DELAY_MS + 100);
    });
    // Started later, still pending, and nothing waits for it.
    expect(mockOwn).toHaveBeenCalledTimes(1);
    expect(peekKept('a,b')).toBeNull();
  });
});
