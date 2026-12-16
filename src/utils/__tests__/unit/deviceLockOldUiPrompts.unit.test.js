// "Lock your wallet" (option B) in the old wallet UI (Profile > Old wallet UI): the password prompts a
// phone lock profile can reach. Delete profile takes the system prompt instead of a password field;
// Change password (an old password it cannot type) is not offered; the NFC chip backup never uses
// the profile password (the phone lock secret, which no other phone can give) and asks for a backup
// password. Password profiles keep each of these as before.
let mockState;

jest.mock('react-redux', () => ({
  connect: mapState => Component => props => {
    const React = require('react');
    return React.createElement(Component, {...mapState(mockState), dispatch: jest.fn(), ...props});
  },
  useDispatch: () => jest.fn(),
  useSelector: selector => selector(mockState),
}));
jest.mock('../../../hooks/useObjectSelector', () => ({useObjectSelector: selector => selector(mockState)}));
jest.mock('react-native-safe-area-context', () => ({useSafeAreaInsets: () => ({top: 0, bottom: 0})}));
jest.mock('react-native-vector-icons/MaterialCommunityIcons', () => 'Icon');
jest.mock('react-native-paper', () => {
  const {Text, View} = require('react-native');
  const Item = ({title, label, onPress}) => <Text onPress={onPress}>{typeof title === 'string' ? title : label}</Text>;
  return {
    TextInput: Object.assign(props => <View testID="text-input" {...props} />, {Affix: () => null, Icon: () => null}),
    Checkbox: {Item},
    List: {Item, Icon: () => null, Subheader: ({children}) => <Text>{children}</Text>},
    Divider: () => null,
    Portal: ({children}) => <View>{children}</View>,
    ActivityIndicator: () => null,
    Menu: Object.assign(({anchor}) => anchor, {Item: () => null}),
    Text,
  };
});
jest.mock('../../../components/Button', () => {
  const {Text} = require('react-native');
  return ({children, onPress, disabled}) => (
    <Text accessibilityRole="button" onPress={onPress} disabled={disabled}>
      {children}
    </Text>
  );
});
jest.mock('../../../components/PasswordCheck', () => () => null);
jest.mock('../../../components/SetupSeedModal/SetupSeedModal', () => () => null);
jest.mock('../../../components/ListSelectionModal/ListSelectionModal', () => () => null);
jest.mock('../../../styles/index', () => ({}));
jest.mock('../../../store', () => ({getState: () => mockState}));
jest.mock('../../../actions/actionCreators', () => ({
  deleteProfile: jest.fn(),
  setBiometry: jest.fn(),
  addKeypairs: jest.fn(),
  setDisabledServices: jest.fn(),
  toggleSeedWarnings: jest.fn(),
  setKeyDerivationVersion: jest.fn(),
}));
jest.mock('../../../actions/actions/alert/dispatchers/alert', () => ({createAlert: jest.fn(), resolveAlert: jest.fn()}));
jest.mock('../../../actions/actions/channels/dlight/dispatchers/AlertManager', () => ({
  canEnableBiometry: jest.fn(),
  canDisableBiometry: jest.fn(),
  canShowSeed: jest.fn(),
}));
jest.mock('../../../actions/actions/updates/sessionRequests', () => ({}));
jest.mock('../../../actions/actionDispatchers', () => ({}));
jest.mock('../../../actions/actions/sendModal/dispatchers/sendModal', () => ({openAuthenticateUserModal: jest.fn()}));
jest.mock('../../asyncStore/asyncStore', () => ({checkPinForUser: jest.fn()}));
jest.mock('../../keychain/keychain', () => ({getSupportedBiometryType: jest.fn(async () => ({biometry: false}))}));
jest.mock('../../keychain/biometrics', () => ({removeBiometricPassword: jest.fn(), storeBiometricPassword: jest.fn()}));
jest.mock('../../auth/authBox', () => ({requestPassword: jest.fn(), requestSeeds: jest.fn()}));
jest.mock('../../profile/createProfileFromSeed', () => ({createProfileFromSeed: jest.fn()}));
jest.mock('../../keepAwake/keepAwake', () => ({withKeepAwake: fn => fn}));
jest.mock('../../walletBackup/walletBackup', () => ({
  ...jest.requireActual('../../walletBackup/walletBackup'),
}));
jest.mock('../../walletBackup/walletBackupCompletionStorage', () => ({
  getWalletBackupCompletionKey: jest.fn(),
  markWalletBackupRequestComplete: jest.fn(),
}));
jest.mock('../../walletBackup/walletBackupNfc', () => ({
  beginWalletBackupNfcSession: jest.fn(),
  endWalletBackupNfcSession: jest.fn(),
  writeWalletBackupToNfc: jest.fn(),
}));
jest.mock('../../navigation/resetToScreen', () => ({resetToScreen: jest.fn()}));
jest.mock('../../../../env/index', () => ({ENABLE_DLIGHT: false, APP_VERSION: '1', WYRE_ACCESSIBLE: false}), {virtual: false});
jest.mock('../../keychain/deviceLock', () => ({
  DEVICE_LOCK_ERRORS: {
    CANCELLED: 'DEVICE_LOCK_CANCELLED',
    MISSING: 'DEVICE_LOCK_MISSING',
    NO_LOCK: 'DEVICE_LOCK_NO_LOCK',
    UNSUPPORTED: 'DEVICE_LOCK_UNSUPPORTED',
    FAILED: 'DEVICE_LOCK_FAILED',
  },
  readDeviceLockSecret: jest.fn(),
  getDeviceLockSecretStatus: jest.fn(),
  removeDeviceLockSecret: jest.fn(async () => {}),
}));
jest.mock('../../asyncStore/authDataStorage', () => ({readStoredAccounts: jest.fn()}));

const React = require('react');
const {act, create} = require('react-test-renderer');
const {createAlert} = require('../../../actions/actions/alert/dispatchers/alert');
const {checkPinForUser} = require('../../asyncStore/asyncStore');
const {readDeviceLockSecret} = require('../../keychain/deviceLock');

const SECRET = Buffer.alloc(32, 3).toString('base64');
const coded = code => Object.assign(new Error('x'), {code});

// The session copy may lag ("Add a password" changes the stored record): the record decides.
const stateFor = ({deviceLock}) => {
  const record = {id: 'Main', accountHash: 'h1', biometry: false, testnetOverrides: {}, disabledServices: {}};
  if (deviceLock) record.deviceLock = true;
  return {
    authentication: {
      signedIn: true,
      accounts: [record],
      activeAccount: {...record, deviceLock: true, keys: {}},
      sessionEpoch: 1,
    },
    coins: {activeCoinList: []},
    settings: {generalWalletSettings: {}},
  };
};

const mount = async element => {
  let view;
  await act(async () => {
    view = create(element);
  });
  return view;
};
const texts = view =>
  view.root.findAll(n => n.type === 'Text' && typeof n.props.children === 'string').map(n => n.props.children);
const press = async (view, label) => {
  const node = view.root.find(n => n.type === 'Text' && n.props.children === label && n.props.onPress);
  await act(async () => {
    await node.props.onPress();
  });
  await act(async () => {
    for (let i = 0; i < 8; i++) await Promise.resolve();
  });
};

beforeEach(() => {
  jest.clearAllMocks();
  createAlert.mockResolvedValue(false);
});

describe('old UI Delete profile', () => {
  const DeleteProfile = require('../../../containers/Settings/ProfileSettings/DeleteProfile/DeleteProfile').default;
  const nav = () => ({dispatch: jest.fn(), closeDrawer: jest.fn()});

  it('phone lock profile: no password field; Delete takes the system prompt and checks the secret', async () => {
    mockState = stateFor({deviceLock: true});
    readDeviceLockSecret.mockResolvedValue(SECRET);
    checkPinForUser.mockResolvedValue({});
    const view = await mount(<DeleteProfile navigation={nav()} />);
    expect(view.root.findAll(n => n.props.testID === 'text-input' && n.type !== 'View')).toHaveLength(0);
    await press(view, 'I confirm that I would like to delete my profile, and acknowledge that this action cannot be reversed.');
    await press(view, 'Delete');
    expect(readDeviceLockSecret).toHaveBeenCalledTimes(1);
    expect(checkPinForUser).toHaveBeenCalledWith(SECRET, 'Main');
    // Then the same confirmation as a password profile.
    expect(createAlert).toHaveBeenCalledWith('Confirm Deletion', expect.any(String), expect.any(Array), expect.any(Object));
  });

  it('phone lock profile: a cancel is silent and deletes nothing', async () => {
    mockState = stateFor({deviceLock: true});
    readDeviceLockSecret.mockRejectedValue(coded('DEVICE_LOCK_CANCELLED'));
    const view = await mount(<DeleteProfile navigation={nav()} />);
    await press(view, 'I confirm that I would like to delete my profile, and acknowledge that this action cannot be reversed.');
    await press(view, 'Delete');
    expect(checkPinForUser).not.toHaveBeenCalled();
    expect(createAlert).not.toHaveBeenCalled();
  });

  it('phone lock profile: a secret that is gone says so and deletes nothing', async () => {
    mockState = stateFor({deviceLock: true});
    readDeviceLockSecret.mockRejectedValue(coded('DEVICE_LOCK_MISSING'));
    const view = await mount(<DeleteProfile navigation={nav()} />);
    await press(view, 'I confirm that I would like to delete my profile, and acknowledge that this action cannot be reversed.');
    await press(view, 'Delete');
    expect(checkPinForUser).not.toHaveBeenCalled();
    expect(createAlert).toHaveBeenCalledWith('Profile not deleted', expect.stringMatching(/can no longer open the wallet/));
  });

  it('password profile (stored record): keeps the password field and never prompts', async () => {
    mockState = stateFor({deviceLock: false});
    const view = await mount(<DeleteProfile navigation={nav()} />);
    expect(view.root.findAll(n => n.props.testID === 'text-input').length).toBeGreaterThan(0);
    await press(view, 'Delete');
    expect(readDeviceLockSecret).not.toHaveBeenCalled();
  });
});

describe('old UI Delete profile: the phone lock secret after the delete', () => {
  const {removeUnusedDeviceLockSecret} = require('../../../containers/Settings/ProfileSettings/DeleteProfile/DeleteProfile');
  const {readStoredAccounts} = require('../../asyncStore/authDataStorage');
  const {removeDeviceLockSecret} = require('../../keychain/deviceLock');

  it('goes when no stored profile uses it', async () => {
    readStoredAccounts.mockResolvedValue([{accountHash: 'p'}]);
    await removeUnusedDeviceLockSecret();
    expect(removeDeviceLockSecret).toHaveBeenCalledTimes(1);
  });

  it('stays while another phone lock profile uses it, or when the list cannot be read', async () => {
    readStoredAccounts.mockResolvedValueOnce([{accountHash: 'q', deviceLock: true}]);
    await removeUnusedDeviceLockSecret();
    readStoredAccounts.mockRejectedValueOnce(new Error('busy'));
    await removeUnusedDeviceLockSecret();
    expect(removeDeviceLockSecret).not.toHaveBeenCalled();
  });
});

describe('old UI NFC chip backup (WalletBackupRequestInfo, profile backup)', () => {
  const WalletBackupRequestInfo = require('../../../containers/DeepLink/WalletBackupRequestInfo/WalletBackupRequestInfo').default;
  const render = () => mount(<WalletBackupRequestInfo profileBackup cancel={jest.fn()} />);

  it('phone lock profile: no "Use profile password", the backup password fields are shown and required', async () => {
    mockState = stateFor({deviceLock: true});
    const view = await render();
    const all = texts(view);
    expect(all).not.toContain('Use profile password for backup');
    // Always encrypted: the chip cannot be written without its own password.
    expect(all).not.toContain('Encrypt backup with password');
    expect(view.root.findAll(n => n.type === 'View' && n.props.label === 'Backup password')).toHaveLength(1);
    const write = view.root.find(n => n.type === 'Text' && n.props.children === 'Write NFC backup');
    expect(write.props.disabled).toBe(true);
  });

  it('password profile: "Use profile password" stays the default', async () => {
    mockState = stateFor({deviceLock: false});
    const view = await render();
    expect(texts(view)).toContain('Use profile password for backup');
    expect(texts(view)).toContain('Encrypt backup with password');
    expect(view.root.findAll(n => n.type === 'View' && n.props.label === 'Backup password')).toHaveLength(0);
    const write = view.root.find(n => n.type === 'Text' && n.props.children === 'Write NFC backup');
    expect(write.props.disabled).toBe(false);
  });
});

describe('old UI Profile settings', () => {
  const ProfileSettings = require('../../../containers/Settings/ProfileSettings/ProfileSettings').default;
  const render = () => mount(<ProfileSettings navigation={{navigate: jest.fn(), addListener: () => () => {}}} />);

  it('phone lock profile: no Change Password (it has no old password to type)', async () => {
    mockState = stateFor({deviceLock: true});
    const view = await render();
    expect(texts(view)).not.toContain('Change Password');
    expect(texts(view)).toContain('Delete Profile');
  });

  it('password profile: Change Password stays', async () => {
    mockState = stateFor({deviceLock: false});
    const view = await render();
    expect(texts(view)).toContain('Change Password');
  });
});
