// Start screen (Figma na-01 "Take control of your identity"; Max 2026-12-15): three choices. "I'm new
// to Valu" is the one filled button and opens the first step of the create path (no name step since
// 2026-12-17: Lock Valu Wallet when the phone can do it, else Create password); "I have a Valu account" shows off and
// cannot be pressed (no action, no press feedback, read as disabled); "Profile recovery" opens the
// import sheet, as "Recover a wallet" did.
import React from 'react';
import {act, create} from 'react-test-renderer';

let mockWaySheet;
let mockOb;
jest.mock('react-native-reanimated', () => {
  const {View} = require('react-native');
  return {
    __esModule: true,
    default: {View},
    Easing: {linear: 'linear'},
    useAnimatedStyle: () => ({}),
    useReducedMotion: () => true,
    useSharedValue: v => ({value: v}),
    withTiming: to => to,
  };
});
jest.mock('react-native-safe-area-context', () => ({useSafeAreaInsets: () => ({top: 0, bottom: 0})}));
jest.mock('../../components/Layout', () => {
  const {View} = require('react-native');
  return {
    FadeView: ({children}) => <View>{children}</View>,
    LogoTile: () => null,
    TopBar: () => null,
    useBottomGap: () => 32,
    useColumnWidth: () => 330,
  };
});
jest.mock('../../components/Sheet', () => () => null);
jest.mock('../../components/Icon', () => () => null);
jest.mock('../TestnetSheet', () => ({__esModule: true, default: () => null, TESTNET_TAPS: 7}));
jest.mock('../import/ImportWaySheet', () => props => {
  mockWaySheet = props;
  return null;
});
jest.mock('../OnboardingContext', () => ({useOnboarding: () => mockOb}));
jest.mock('../import/cameraGate', () => ({useCameraGate: () => ({open: jest.fn(), element: null})}));
jest.mock('../import/nfcImport', () => ({useNfcRead: () => ({read: jest.fn(), cancel: jest.fn(), reading: false})}));
jest.mock('../../components/useSecureScreen', () => ({afterSecureScreens: fn => (fn(), () => {})}));
jest.mock('../../cloud/useCloudStore', () => ({
  useCloudStore: () => ({mode: 'ready', store: null, refresh: jest.fn()}),
  cloudCopy: () => ({restoreTile: 'From iCloud', restoreTileBody: 'Restore'}),
}));
jest.mock('../../cloud/openSettingsThen', () => ({openSettingsThen: jest.fn()}));
jest.mock('../../cloud/BackupListSheet', () => () => null);
jest.mock('../../cloud/backupList', () => ({backupRows: jest.fn(), localCloudIds: jest.fn(), needsBackupList: jest.fn()}));
jest.mock('../../../utils/cloudBackup/cloudBackup', () => ({listCloudBackups: jest.fn()}));
jest.mock('../../../utils/cloudBackup/cloudErrors', () => ({cloudErrorKind: jest.fn()}));
jest.mock('../../../utils/cloudBackup/debugCloudStore', () => ({
  DEBUG_STORE_MODES: [],
  debugStoreLabel: () => '',
  readDebugCloudStore: jest.fn(async () => null),
  setDebugCloudStore: jest.fn(),
}));

import Welcome from '../screens/Welcome';

const navigationMock = () => {
  const listeners = {};
  return {
    navigate: jest.fn(),
    getParent: () => null,
    addListener: (name, fn) => {
      listeners[name] = fn;
      return () => {};
    },
    emit: name => listeners[name]?.(),
  };
};

// The Pressable of a button, by its test ID (the element whose style is a function of the press).
const isPressable = n => typeof n.props.style === 'function' && typeof n.props.testID === 'string';
const pressable = (tree, testID) => tree.root.findAll(n => isPressable(n) && n.props.testID === testID)[0];
const label = node => node.props.accessibilityLabel;

describe('start screen: I am new to Valu, I have a Valu account, Profile recovery', () => {
  let tree;
  let navigation;
  beforeEach(async () => {
    jest.useFakeTimers();
    mockWaySheet = null;
    mockOb = {
      mode: 'onboarding',
      reset: jest.fn(),
      setPath: jest.fn(),
      setRecoverySecret: jest.fn(),
      setNfcBackup: jest.fn(),
      setCloudBackup: jest.fn(),
      setTestProfile: jest.fn(),
      testProfile: false,
      sheetReturn: {current: null},
      background: {fadeTo: jest.fn()},
      flow: {biometry: true, add: false, deviceLock: false, lockChoice: null},
      deviceLock: {supported: false},
      flowWith: lock => require('../../logic/steps').flowFor(lock, true),
      whenDeviceLockKnown: jest.fn(async () => null),
    };
    navigation = navigationMock();
    await act(async () => {
      tree = create(<Welcome navigation={navigation} route={{}} />);
    });
  });
  afterEach(() => {
    act(() => tree.unmount());
    jest.useRealTimers();
  });

  it('shows the three choices in order, with one filled button', () => {
    const buttons = tree.root.findAll(n => isPressable(n) && /^welcome-(new|valu|recovery)$/.test(n.props.testID ?? ''));
    expect(buttons.map(label)).toEqual(["I'm new to Valu", 'I have a Valu account', 'Profile recovery']);
  });

  it('"I have a Valu account" is off: disabled for screen readers, no action and no press feedback', () => {
    const valu = pressable(tree, 'welcome-valu');
    expect(valu.props.accessibilityState).toEqual(expect.objectContaining({disabled: true}));
    expect(valu.props.onPress).toBeUndefined();
    expect(valu.props.android_ripple).toBeUndefined();
    // The iOS pressed style (an opacity change) does not apply to it.
    const pressedStyle = [valu.props.style({pressed: true})].flat(Infinity).filter(Boolean);
    expect(pressedStyle.some(s => s.opacity === 0.85)).toBe(false);
    expect(navigation.navigate).not.toHaveBeenCalled();
  });

  it('"I\'m new to Valu" starts the create path with no name step: Create password on a phone without the phone lock way', async () => {
    await act(async () => pressable(tree, 'welcome-new').props.onPress());
    expect(mockOb.reset).toHaveBeenCalled();
    expect(mockOb.setPath).toHaveBeenCalledWith('create');
    expect(navigation.navigate).toHaveBeenCalledWith('CreatePassword');
    expect(navigation.navigate).not.toHaveBeenCalledWith('NameProfile');
    expect(mockOb.sheetReturn.current).toBe('start');
  });

  // One free Valu ID per app (review 2026-12-19): the run asks whether a profile of the new
  // profile's network has a Valu ID (OnboardingContext checkSkipValuId), before the first step.
  it('"I\'m new to Valu" asks for the Valu ID rule on the network of the new profile (the testnet switch of this screen)', async () => {
    mockOb.checkSkipValuId = jest.fn(async () => true);
    await act(async () => pressable(tree, 'welcome-new').props.onPress());
    expect(mockOb.checkSkipValuId).toHaveBeenCalledWith('VRSC');
    expect(navigation.navigate).toHaveBeenCalledWith('CreatePassword');
    mockOb.testProfile = true;
    navigation.navigate.mockClear();
    await act(async () => pressable(tree, 'welcome-new').props.onPress());
    expect(mockOb.checkSkipValuId).toHaveBeenLastCalledWith('VRSCTEST');
  });

  it('"I\'m new to Valu" waits for the phone lock probe, then opens Lock Valu Wallet when the phone can do it', async () => {
    mockOb.deviceLock = null;
    let answer;
    mockOb.whenDeviceLockKnown = jest.fn(() => new Promise(r => (answer = r)));
    await act(async () => {
      pressable(tree, 'welcome-new').props.onPress();
    });
    expect(navigation.navigate).not.toHaveBeenCalled();
    await act(async () => answer({supported: true, biometric: true}));
    expect(navigation.navigate).toHaveBeenCalledWith('LockWallet');
  });

  it('"I\'m new to Valu" on a phone without biometrics goes to Create password, no Lock step (Max 2026-12-19)', async () => {
    mockOb.deviceLock = null;
    let answer;
    mockOb.whenDeviceLockKnown = jest.fn(() => new Promise(r => (answer = r)));
    await act(async () => {
      pressable(tree, 'welcome-new').props.onPress();
    });
    await act(async () => answer({supported: true, biometric: false}));
    expect(navigation.navigate).not.toHaveBeenCalledWith('LockWallet');
    expect(navigation.navigate).toHaveBeenCalledWith('CreatePassword');
  });

  it('"Profile recovery" opens the import sheet, as before', () => {
    expect(mockWaySheet.visible).toBe(false);
    act(() => pressable(tree, 'welcome-recovery').props.onPress());
    act(() => jest.runOnlyPendingTimers());
    expect(mockOb.setPath).toHaveBeenCalledWith('import');
    expect(mockWaySheet.visible).toBe(true);
    expect(navigation.navigate).not.toHaveBeenCalled();
  });
});
