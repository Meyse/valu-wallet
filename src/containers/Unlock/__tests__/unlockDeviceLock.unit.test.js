// "Lock your wallet" (option B) in the old wallet UI's unlock screen (Profile > Old wallet UI, then
// lock). A phone lock account opens with the system prompt and has no password field. A cancel or a
// timed-out prompt is silent and leaves the button. A secret that is gone shows the restore text and
// opens the new wallet UI on this profile. A password account keeps the password field.
let mockState;
const mockDispatch = jest.fn();
// A store change re-renders the subscribed screen, as react-redux does.
const mockListeners = new Set();
const mockSetState = next => {
  mockState = next;
  mockListeners.forEach(listener => listener());
};

jest.mock('react-redux', () => ({
  useDispatch: () => mockDispatch,
  useSelector: selector =>
    require('react').useSyncExternalStore(
      listener => {
        mockListeners.add(listener);
        return () => mockListeners.delete(listener);
      },
      () => selector(mockState),
    ),
}));
jest.mock('../../../hooks/useObjectSelector', () => ({useObjectSelector: selector => selector(mockState)}));
jest.mock('react-native-safe-area-context', () => ({useSafeAreaInsets: () => ({top: 0, bottom: 0})}));
jest.mock('../../../images/customIcons/verus-logo-white.svg', () => 'Logo');
jest.mock('../../../images/customIcons/face-recognition.svg', () => 'FaceIcon');
jest.mock('../../../components/SemiModal', () => {
  const {View} = require('react-native');
  return ({visible, children}) => (visible ? <View testID="sheet">{children}</View> : null);
});
jest.mock('../../SignedOutDropdown/SignedOutDropdown', () => () => null);
jest.mock('react-native-vector-icons/MaterialCommunityIcons', () => 'Icon');
jest.mock('../../../components/GradientButton', () => {
  const {Text} = require('react-native');
  return ({children, onPress, disabled}) => (
    <Text accessibilityRole="button" onPress={onPress} disabled={disabled}>
      {children}
    </Text>
  );
});
jest.mock('react-native-paper', () => {
  const {Text, View} = require('react-native');
  return {
    ActivityIndicator: () => null,
    Button: ({children, onPress}) => <Text onPress={onPress}>{children}</Text>,
    List: {Item: () => null},
    Portal: ({children}) => <View>{children}</View>,
    Text,
  };
});
jest.mock('../../../utils/keychain/keychain', () => ({
  getSupportedBiometryType: jest.fn(async () => ({biometry: true, display_name: 'Face ID', type: 'FaceID'})),
}));
jest.mock('react-native-keychain', () => ({
  BIOMETRY_TYPE: {FACE_ID: 'FaceID', TOUCH_ID: 'TouchID', FACE: 'Face', FINGERPRINT: 'Fingerprint'},
}));
jest.mock('../../../utils/keychain/biometrics', () => ({getBiometricPassword: jest.fn()}));
jest.mock('../../../actions/actions/account/dispatchers/account', () => ({initializeAccountData: jest.fn()}));
jest.mock('../../../actions/actionCreators', () => ({
  saveGeneralSettings: jest.fn(async settings => ({type: 'SAVE', settings})),
  setSuppressUnlockAutoBiometrics: jest.fn(value => ({type: 'SUPPRESS', value})),
}));
jest.mock('../../../utils/keychain/deviceLock', () => ({
  DEVICE_LOCK_ERRORS: {
    CANCELLED: 'DEVICE_LOCK_CANCELLED',
    MISSING: 'DEVICE_LOCK_MISSING',
    NO_LOCK: 'DEVICE_LOCK_NO_LOCK',
    UNSUPPORTED: 'DEVICE_LOCK_UNSUPPORTED',
    FAILED: 'DEVICE_LOCK_FAILED',
  },
  readDeviceLockSecret: jest.fn(),
  getDeviceLockSecretStatus: jest.fn(),
  getDeviceLockSupport: jest.fn(async () => ({supported: true, reason: null, biometric: true})),
}));
jest.mock('../../../utils/asyncStore/authDataStorage', () => ({accountPrimarySeedMatches: jest.fn()}));
jest.mock('../../../redesign/state/redesignState', () => ({setRedesignEnabled: jest.fn()}));

const React = require('react');
const {act, create} = require('react-test-renderer');
const {TextInput} = require('react-native');
const Unlock = require('../Unlock').default;
const {deviceLockStateText} = require('../Unlock');
const {initializeAccountData} = require('../../../actions/actions/account/dispatchers/account');
const {saveGeneralSettings} = require('../../../actions/actionCreators');
const {getBiometricPassword} = require('../../../utils/keychain/biometrics');
const {readDeviceLockSecret, getDeviceLockSecretStatus} = require('../../../utils/keychain/deviceLock');
const {accountPrimarySeedMatches} = require('../../../utils/asyncStore/authDataStorage');
const {setRedesignEnabled} = require('../../../redesign/state/redesignState');

const SECRET = Buffer.alloc(32, 7).toString('base64');
const lockAccount = {id: 'Main', accountHash: 'lock-hash', biometry: false, deviceLock: true};
const pwAccount = {id: 'Other', accountHash: 'pw-hash', biometry: true};
const coded = (code, extra = {}) => Object.assign(new Error('x'), {code}, extra);

const flush = () => act(async () => {
  for (let i = 0; i < 8; i++) await Promise.resolve();
});

const mount = async ({
  accounts = [lockAccount],
  defaultAccount = accounts[0].accountHash,
  suppress = false,
  navigation = {navigate: jest.fn()},
} = {}) => {
  mockState = {
    authentication: {accounts, suppressUnlockAutoBiometrics: suppress, activeAccount: null},
    settings: {generalWalletSettings: {defaultAccount}},
  };
  let view;
  await act(async () => {
    view = create(<Unlock navigation={navigation} />);
  });
  await flush();
  return view;
};

const texts = view =>
  view.root
    .findAll(n => typeof n.props.children === 'string' && n.type === 'Text')
    .map(n => n.props.children);
const button = (view, label) =>
  view.root.find(n => n.props.accessibilityRole === 'button' && n.props.children === label && n.type === 'Text');
const press = async (view, label) => {
  await act(async () => {
    button(view, label).props.onPress();
  });
  await flush();
};

beforeEach(() => {
  jest.clearAllMocks();
  getDeviceLockSecretStatus.mockResolvedValue('present');
  readDeviceLockSecret.mockResolvedValue(SECRET);
  initializeAccountData.mockResolvedValue(undefined);
});

describe('classic Unlock, phone lock account', () => {
  it('opens with the system prompt on arrival and passes the secret to the same unlock; no password field', async () => {
    const view = await mount();
    expect(readDeviceLockSecret).toHaveBeenCalledTimes(1);
    expect(initializeAccountData).toHaveBeenCalledWith(lockAccount, SECRET, false, undefined, {alertOnFail: false});
    expect(view.root.findAllByType(TextInput)).toHaveLength(0);
    expect(getBiometricPassword).not.toHaveBeenCalled();
  });

  it('a cancel is silent and the button retries', async () => {
    readDeviceLockSecret.mockRejectedValueOnce(coded('DEVICE_LOCK_CANCELLED'));
    const view = await mount();
    expect(initializeAccountData).not.toHaveBeenCalled();
    expect(texts(view).some(t => /try again|incorrect|no longer/i.test(t))).toBe(false);
    await press(view, 'Unlock with Face ID');
    expect(readDeviceLockSecret).toHaveBeenCalledTimes(2);
    expect(initializeAccountData).toHaveBeenCalledWith(lockAccount, SECRET, false, undefined, {alertOnFail: false});
  });

  it('a prompt the watchdog closed (timeout) is a silent cancel', async () => {
    readDeviceLockSecret.mockRejectedValueOnce(coded('DEVICE_LOCK_FAILED', {causeCode: 'E_BIOMETRIC_AUTH_TIMEOUT'}));
    const view = await mount();
    expect(texts(view).some(t => /try again|no longer/i.test(t))).toBe(false);
    expect(button(view, 'Unlock with Face ID')).toBeTruthy();
  });

  it('after an explicit lock, no prompt until the tap', async () => {
    const view = await mount({suppress: true});
    expect(readDeviceLockSecret).not.toHaveBeenCalled();
    await press(view, 'Unlock with Face ID');
    expect(readDeviceLockSecret).toHaveBeenCalledTimes(1);
  });

  it('a secret that is gone shows the restore text without a prompt, and opens the new UI on this profile', async () => {
    getDeviceLockSecretStatus.mockResolvedValue('missing');
    const other = {id: 'Zed', accountHash: 'zed', biometry: false};
    const view = await mount({accounts: [lockAccount, other], defaultAccount: 'lock-hash'});
    expect(readDeviceLockSecret).not.toHaveBeenCalled();
    expect(texts(view)).toContain(deviceLockStateText('missing'));
    expect(view.root.findAllByType(TextInput)).toHaveLength(0);
    expect(() => button(view, 'Unlock with Face ID')).toThrow();
    await press(view, 'Restore in the new wallet UI');
    expect(setRedesignEnabled).toHaveBeenCalledWith(true);
    // Already the default profile: the new UI shows it, the default is not written.
    expect(saveGeneralSettings).not.toHaveBeenCalled();
  });

  it('the restore path makes a non-default phone lock profile the one the new UI shows', async () => {
    getDeviceLockSecretStatus.mockResolvedValue('missing');
    // The default is not in the list: the first profile is shown.
    const view = await mount({accounts: [lockAccount], defaultAccount: 'gone'});
    await press(view, 'Restore in the new wallet UI');
    expect(saveGeneralSettings).toHaveBeenCalledWith({defaultAccount: 'lock-hash'});
    expect(setRedesignEnabled).toHaveBeenCalledWith(true);
  });

  it('a secret that no longer opens the wallet shows the restore path, never "Incorrect password"', async () => {
    initializeAccountData.mockRejectedValueOnce(new Error('Incorrect password'));
    accountPrimarySeedMatches.mockResolvedValueOnce(false);
    const view = await mount();
    expect(accountPrimarySeedMatches).toHaveBeenCalledWith('lock-hash', SECRET);
    expect(texts(view)).toContain(deviceLockStateText('missing'));
    expect(texts(view).some(t => /incorrect password/i.test(t))).toBe(false);
  });

  it('a wrong-password error while the seed still opens is a retry, not the restore path', async () => {
    initializeAccountData.mockRejectedValueOnce(new Error('Incorrect password'));
    accountPrimarySeedMatches.mockResolvedValueOnce(true);
    const view = await mount();
    expect(texts(view)).not.toContain(deviceLockStateText('missing'));
    expect(texts(view)).toContain('Couldn’t unlock right now. Please try again.');
    expect(button(view, 'Unlock with Face ID')).toBeTruthy();
  });

  it('no passcode now: the no-lock text, the retry button and the restore path', async () => {
    readDeviceLockSecret.mockRejectedValueOnce(coded('DEVICE_LOCK_NO_LOCK'));
    const view = await mount();
    expect(texts(view)).toContain(deviceLockStateText('no-lock'));
    expect(button(view, 'Unlock with Face ID')).toBeTruthy();
    expect(button(view, 'Restore in the new wallet UI')).toBeTruthy();
  });
});

describe('classic Unlock, one prompt at a time (Codex round 3)', () => {
  const deferred = () => {
    let resolve;
    const promise = new Promise(r => {
      resolve = r;
    });
    return {promise, resolve};
  };
  const pressPicker = async view => {
    await act(async () => {
      view.root.find(n => n.props.testID === 'unlock-profile-picker' && n.props.onPress).props.onPress();
    });
  };
  const sheetOpen = view => texts(view).includes('Switch profile');

  it('the profile cannot change while the unlock of the prompted profile runs', async () => {
    const init = deferred();
    initializeAccountData.mockReturnValueOnce(init.promise);
    const view = await mount({accounts: [lockAccount, pwAccount]});
    expect(initializeAccountData).toHaveBeenCalledTimes(1);
    await pressPicker(view);
    expect(sheetOpen(view)).toBe(false);
    await act(async () => init.resolve());
    await flush();
    await pressPicker(view);
    expect(sheetOpen(view)).toBe(true);
  });

  it('the profile cannot change while a Face ID lookup of a password profile is open', async () => {
    const bio = deferred();
    getBiometricPassword.mockReturnValueOnce(bio.promise);
    const view = await mount({accounts: [pwAccount, lockAccount], defaultAccount: 'pw-hash'});
    expect(getBiometricPassword).toHaveBeenCalledTimes(1);
    await pressPicker(view);
    expect(sheetOpen(view)).toBe(false);
    await act(async () => bio.resolve(null));
    await flush();
    await pressPicker(view);
    expect(sheetOpen(view)).toBe(true);
  });

  it('a tap during the arrival check, then a cancel: the late check starts no second prompt', async () => {
    const status = deferred();
    getDeviceLockSecretStatus.mockReturnValueOnce(status.promise);
    readDeviceLockSecret.mockRejectedValueOnce(coded('DEVICE_LOCK_CANCELLED'));
    const view = await mount();
    expect(readDeviceLockSecret).not.toHaveBeenCalled();
    await press(view, 'Unlock with Face ID');
    expect(readDeviceLockSecret).toHaveBeenCalledTimes(1);
    await act(async () => status.resolve('present'));
    await flush();
    expect(readDeviceLockSecret).toHaveBeenCalledTimes(1);
    expect(initializeAccountData).not.toHaveBeenCalled();
  });

  it('a failed write of the default keeps this screen (the new UI would show another profile)', async () => {
    getDeviceLockSecretStatus.mockResolvedValue('missing');
    saveGeneralSettings.mockRejectedValueOnce(new Error('disk'));
    const view = await mount({accounts: [lockAccount], defaultAccount: 'gone'});
    await press(view, 'Restore in the new wallet UI');
    expect(setRedesignEnabled).not.toHaveBeenCalled();
    expect(texts(view)).toContain('Couldn’t open the new wallet UI. Try again.');
  });
});

describe('classic Unlock, password account', () => {
  it('keeps the password field and its biometrics; no phone lock prompt', async () => {
    getBiometricPassword.mockResolvedValue(null);
    const view = await mount({accounts: [pwAccount]});
    expect(view.root.findAllByType(TextInput)).toHaveLength(1);
    expect(readDeviceLockSecret).not.toHaveBeenCalled();
    expect(getDeviceLockSecretStatus).not.toHaveBeenCalled();
    expect(getBiometricPassword).toHaveBeenCalledWith('pw-hash', 'Authenticate to unlock profile');
  });
});

describe('classic Unlock, Codex round 4', () => {
  const deferred = () => {
    let resolve;
    const promise = new Promise(r => {
      resolve = r;
    });
    return {promise, resolve};
  };

  const PW_KEY = 'synthetic-pw-key';
  const openPicker = async view => {
    await act(async () => {
      view.root.find(n => n.props.testID === 'unlock-profile-picker' && n.props.onPress).props.onPress();
    });
  };
  const pressText = async (view, label) => {
    let node = view.root.findAll(n => n.type === 'Text' && n.props.children === label)[0];
    while (node && !node.props.onPress) node = node.parent;
    await act(async () => node.props.onPress());
    await flush();
  };
  const expectOnlyPasswordProfileOpened = () => {
    expect(readDeviceLockSecret).not.toHaveBeenCalled();
    expect(getBiometricPassword).toHaveBeenCalledWith('pw-hash', 'Authenticate to unlock profile');
    expect(initializeAccountData).toHaveBeenCalledTimes(1);
    expect(initializeAccountData).toHaveBeenCalledWith(pwAccount, PW_KEY, false, undefined, {alertOnFail: false});
  };

  it('"Switch profile" during the arrival check, the check ends, then another profile: no prompt over the picker; the chosen profile opens', async () => {
    const status = deferred();
    getDeviceLockSecretStatus.mockReturnValueOnce(status.promise);
    getBiometricPassword.mockResolvedValue(PW_KEY);
    const view = await mount({accounts: [lockAccount, pwAccount]});
    await openPicker(view);
    expect(texts(view)).toContain('Switch profile');
    await act(async () => status.resolve('present'));
    await flush();
    expect(readDeviceLockSecret).not.toHaveBeenCalled();
    await pressText(view, 'Other');
    expectOnlyPasswordProfileOpened();
  });

  it('"Switch profile" during the arrival check, another profile, then the check ends: the chosen profile opens', async () => {
    const status = deferred();
    getDeviceLockSecretStatus.mockReturnValueOnce(status.promise);
    getBiometricPassword.mockResolvedValue(PW_KEY);
    const view = await mount({accounts: [lockAccount, pwAccount]});
    await openPicker(view);
    await pressText(view, 'Other');
    await act(async () => status.resolve('present'));
    await flush();
    expectOnlyPasswordProfileOpened();
  });

  it('"Lost access?", then "Create new profile" during the arrival check: the late check opens nothing', async () => {
    const status = deferred();
    getDeviceLockSecretStatus.mockReturnValueOnce(status.promise);
    const navigation = {navigate: jest.fn()};
    const view = await mount({navigation});
    await pressText(view, 'Lost access?');
    await press(view, 'Create new profile');
    expect(navigation.navigate).toHaveBeenCalledWith('CreateProfile');
    await act(async () => status.resolve('present'));
    await flush();
    expect(readDeviceLockSecret).not.toHaveBeenCalled();
    expect(initializeAccountData).not.toHaveBeenCalled();
  });

  it('the screen loses focus during the arrival check: no prompt; back on it, the button opens', async () => {
    const status = deferred();
    getDeviceLockSecretStatus.mockReturnValueOnce(status.promise);
    const listeners = {};
    const navigation = {
      navigate: jest.fn(),
      addListener: jest.fn((event, fn) => {
        listeners[event] = fn;
        return () => {};
      }),
    };
    const view = await mount({navigation});
    await act(async () => listeners.blur());
    await act(async () => status.resolve('present'));
    await flush();
    expect(readDeviceLockSecret).not.toHaveBeenCalled();
    await act(async () => listeners.focus());
    await press(view, 'Unlock with Face ID');
    expect(readDeviceLockSecret).toHaveBeenCalledTimes(1);
    expect(initializeAccountData).toHaveBeenCalledWith(lockAccount, SECRET, false, undefined, {alertOnFail: false});
  });

  it('password account: "Lost access?" does not open while the Face ID lookup runs', async () => {
    const {getSupportedBiometryType} = require('../../../utils/keychain/keychain');
    const lookup = deferred();
    const supported = {biometry: true, display_name: 'Face ID', type: 'FaceID'};
    // The first lookup is the icon; the second is the automatic Face ID attempt.
    getSupportedBiometryType.mockResolvedValueOnce(supported).mockReturnValueOnce(lookup.promise);
    getBiometricPassword.mockResolvedValue(null);
    const view = await mount({accounts: [pwAccount]});
    await pressText(view, 'Lost access?');
    expect(view.root.findAll(n => n.props.testID === 'sheet')).toHaveLength(0);
    await act(async () => lookup.resolve(supported));
    await flush();
    expect(getBiometricPassword).toHaveBeenCalledTimes(1);
    expect(view.root.findAll(n => n.props.testID === 'sheet')).toHaveLength(0);
  });

  const navWithListeners = () => {
    const listeners = {};
    return {
      listeners,
      navigate: jest.fn(),
      addListener: jest.fn((event, fn) => {
        listeners[event] = fn;
        return () => {};
      }),
    };
  };
  // The bottom "Create new profile" button of the screen (no sheet open).
  const pressCreateProfile = async view => {
    const label = view.root.find(n => n.type === 'Text' && n.props.children === 'Create new profile' && n.props.onPress);
    await act(async () => label.props.onPress());
    await flush();
  };
  const holdSecondBiometryLookup = () => {
    const {getSupportedBiometryType} = require('../../../utils/keychain/keychain');
    const lookup = deferred();
    const supported = {biometry: true, display_name: 'Face ID', type: 'FaceID'};
    // The first lookup is the icon; the second is the automatic Face ID attempt.
    getSupportedBiometryType.mockResolvedValueOnce(supported).mockReturnValueOnce(lookup.promise);
    return () => lookup.resolve(supported);
  };

  it('password account: "Create new profile" does nothing while the unlock after Face ID runs', async () => {
    const unlock = deferred();
    getBiometricPassword.mockResolvedValue(PW_KEY);
    initializeAccountData.mockReturnValueOnce(unlock.promise);
    const navigation = {navigate: jest.fn()};
    const view = await mount({accounts: [pwAccount], navigation});
    expect(initializeAccountData).toHaveBeenCalledTimes(1);
    await pressCreateProfile(view);
    expect(navigation.navigate).not.toHaveBeenCalled();
    await act(async () => unlock.resolve());
    await flush();
    await pressCreateProfile(view);
    expect(navigation.navigate).toHaveBeenCalledWith('CreateProfile');
  });

  it('password account: "Create new profile" does nothing while the Face ID lookup runs (no prompt after leaving)', async () => {
    const resolveLookup = holdSecondBiometryLookup();
    getBiometricPassword.mockResolvedValue(null);
    const navigation = {navigate: jest.fn()};
    const view = await mount({accounts: [pwAccount], navigation});
    await pressCreateProfile(view);
    expect(navigation.navigate).not.toHaveBeenCalled();
    await act(async () => resolveLookup());
    await flush();
    expect(getBiometricPassword).toHaveBeenCalledTimes(1);
  });

  it('password account: left and back while the Face ID lookup runs: the old attempt starts no prompt', async () => {
    const resolveLookup = holdSecondBiometryLookup();
    getBiometricPassword.mockResolvedValue(PW_KEY);
    const navigation = navWithListeners();
    await mount({accounts: [pwAccount], navigation});
    await act(async () => navigation.listeners.blur());
    await act(async () => navigation.listeners.focus());
    await act(async () => resolveLookup());
    await flush();
    expect(getBiometricPassword).not.toHaveBeenCalled();
    expect(initializeAccountData).not.toHaveBeenCalled();
  });

  it('phone lock account: left and back while the prompt is open: its late secret opens nothing', async () => {
    const read = deferred();
    readDeviceLockSecret.mockReturnValueOnce(read.promise);
    const navigation = navWithListeners();
    await mount({navigation});
    expect(readDeviceLockSecret).toHaveBeenCalledTimes(1);
    await act(async () => navigation.listeners.blur());
    await act(async () => navigation.listeners.focus());
    await act(async () => read.resolve(SECRET));
    await flush();
    expect(initializeAccountData).not.toHaveBeenCalled();
  });

  it('restore path: no other profile can be chosen while the default profile is written', async () => {
    getDeviceLockSecretStatus.mockResolvedValue('missing');
    const write = deferred();
    saveGeneralSettings.mockReturnValueOnce(write.promise);
    const otherLock = {id: 'Second', accountHash: 'lock-2', biometry: false, deviceLock: true};
    const view = await mount({accounts: [lockAccount, otherLock], defaultAccount: 'lock-hash'});
    await openPicker(view);
    await pressText(view, 'Second');
    expect(texts(view)).toContain(deviceLockStateText('missing'));
    await act(async () => {
      button(view, 'Restore in the new wallet UI').props.onPress();
    });
    expect(saveGeneralSettings).toHaveBeenCalledWith({defaultAccount: 'lock-2'});
    await openPicker(view);
    expect(view.root.findAll(n => n.props.testID === 'sheet')).toHaveLength(0);
    await act(async () => write.resolve({type: 'SAVE'}));
    await flush();
    expect(setRedesignEnabled).toHaveBeenCalledWith(true);
  });

  it('restore path: left during the default write: the new UI does not open', async () => {
    getDeviceLockSecretStatus.mockResolvedValue('missing');
    const write = deferred();
    saveGeneralSettings.mockReturnValueOnce(write.promise);
    const otherLock = {id: 'Second', accountHash: 'lock-2', biometry: false, deviceLock: true};
    const navigation = navWithListeners();
    const view = await mount({accounts: [lockAccount, otherLock], defaultAccount: 'lock-hash', navigation});
    await openPicker(view);
    await pressText(view, 'Second');
    await act(async () => {
      button(view, 'Restore in the new wallet UI').props.onPress();
    });
    await act(async () => navigation.listeners.blur());
    await act(async () => write.resolve({type: 'SAVE'}));
    await flush();
    expect(setRedesignEnabled).not.toHaveBeenCalled();
  });

  it('a gone secret found while "Switch profile" is open still shows the restore text', async () => {
    const status = deferred();
    getDeviceLockSecretStatus.mockReturnValueOnce(status.promise);
    const view = await mount({accounts: [lockAccount, pwAccount]});
    await act(async () => {
      view.root.find(n => n.props.testID === 'unlock-profile-picker' && n.props.onPress).props.onPress();
    });
    await act(async () => status.resolve('missing'));
    await flush();
    expect(readDeviceLockSecret).not.toHaveBeenCalled();
    expect(texts(view)).toContain(deviceLockStateText('missing'));
  });

  it('"Lost access?" opened during the arrival check, then the check ends: no prompt over the sheet', async () => {
    const status = deferred();
    getDeviceLockSecretStatus.mockReturnValueOnce(status.promise);
    const view = await mount();
    const lost = view.root.findAll(n => n.type === 'Text' && n.props.children === 'Lost access?')[0];
    let node = lost;
    while (node && !node.props.onPress) node = node.parent;
    await act(async () => node.props.onPress());
    await act(async () => status.resolve('present'));
    await flush();
    expect(readDeviceLockSecret).not.toHaveBeenCalled();
    expect(initializeAccountData).not.toHaveBeenCalled();
  });

  it('password account after an explicit lock: Face ID tapped and cancelled leaves the password field, no new prompt', async () => {
    getBiometricPassword.mockRejectedValue(new Error('User canceled the operation'));
    mockDispatch.mockImplementation(action => {
      if (action?.type !== 'SUPPRESS') return;
      mockSetState({
        ...mockState,
        authentication: {...mockState.authentication, suppressUnlockAutoBiometrics: action.value},
      });
    });
    const view = await mount({accounts: [pwAccount], suppress: true});
    expect(getBiometricPassword).not.toHaveBeenCalled();
    let node = view.root.find(n => n.type === 'FaceIcon');
    while (node && !node.props.onPress) node = node.parent;
    await act(async () => {
      await node.props.onPress();
    });
    expect(getBiometricPassword).toHaveBeenCalledTimes(1);
    expect(mockState.authentication.suppressUnlockAutoBiometrics).toBe(false);
    await flush();
    expect(getBiometricPassword).toHaveBeenCalledTimes(1);
    expect(view.root.findAllByType(TextInput)).toHaveLength(1);
    mockDispatch.mockReset();
  });
});
