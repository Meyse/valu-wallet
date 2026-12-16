// "Lock your wallet" (option B) in the older auth screens that the redesign can still reach: the
// send modal's login step (deep link login) and PasswordCheck (Recover seed). A phone lock account
// has no password to type: the system prompt gives the secret, which goes straight to the same
// check; no password field is shown and the secret never goes into one.
let mockState;

jest.mock('react-native', () => ({
  Keyboard: {dismiss: jest.fn()},
  Dimensions: {get: () => ({width: 400, height: 800})},
  View: 'View',
}));
jest.mock('react-native-paper', () => ({
  TextInput: 'TextInput',
  Checkbox: {Item: 'Checkbox'},
  Dialog: Object.assign(({children}) => children, {
    Title: 'DialogTitle',
    Content: 'DialogContent',
    Actions: ({children}) => children,
  }),
  Portal: ({children}) => children,
}));
jest.mock('react-redux', () => ({
  useDispatch: () => jest.fn(),
  useSelector: selector => selector(mockState),
}));
jest.mock('../../../hooks/useObjectSelector', () => ({useObjectSelector: selector => selector(mockState)}));
jest.mock('../../../actions/actionDispatchers', () => ({initializeAccountData: jest.fn()}));
jest.mock('../../../actions/actionCreators', () => ({setBiometry: jest.fn()}));
jest.mock('../../../actions/actions/alert/dispatchers/alert', () => ({createAlert: jest.fn()}));
jest.mock('../../../components/Button', () => 'Button');
jest.mock('../../../components/PasswordInput', () => 'PasswordInput');
jest.mock('../../../components/AnimatedActivityIndicatorBox', () => 'Spinner');
jest.mock('../../../styles', () => ({}));
jest.mock('../../keychain/keychain', () => ({getSupportedBiometryType: jest.fn(async () => ({biometry: true}))}));
jest.mock('../../keychain/biometrics', () => ({
  getBiometricPassword: jest.fn(),
  isBiometricPasswordUnavailableError: jest.fn(),
}));
jest.mock('../../keychain/deviceLock', () => ({
  DEVICE_LOCK_ERRORS: {CANCELLED: 'DEVICE_LOCK_CANCELLED', MISSING: 'DEVICE_LOCK_MISSING'},
  readDeviceLockSecret: jest.fn(),
}));
jest.mock('../../asyncStore/asyncStore', () => ({checkPinForUser: jest.fn()}));

const React = require('react');
const {act, create} = require('react-test-renderer');
const {initializeAccountData} = require('../../../actions/actionDispatchers');
const {createAlert} = require('../../../actions/actions/alert/dispatchers/alert');
const {readDeviceLockSecret} = require('../../keychain/deviceLock');
const {getBiometricPassword} = require('../../keychain/biometrics');
const {checkPinForUser} = require('../../asyncStore/asyncStore');
const AuthenticateUserPassword = require('../../../components/SendModal/AuthenticateUser/AuthenticateUserPassword/AuthenticateUserPassword').default;
const PasswordCheck = require('../../../components/PasswordCheck').default;
const {SEND_MODAL_FORM_STEP_RESULT, SEND_MODAL_USER_TO_AUTHENTICATE} = require('../../constants/sendModal');

const SECRET = Buffer.alloc(32, 1).toString('base64');
const account = {id: 'Main', accountHash: 'fixture-account', biometry: false, deviceLock: true};

const mountLogin = async () => {
  const props = {
    route: {params: {account}},
    navigation: {navigate: jest.fn()},
    updateSendFormData: jest.fn(),
    setPreventExit: jest.fn().mockResolvedValue(undefined),
  };
  let view;
  await act(async () => {
    view = create(<AuthenticateUserPassword {...props} />);
  });
  return {view, props};
};

beforeEach(() => {
  jest.clearAllMocks();
  createAlert.mockResolvedValue(true);
  mockState = {
    authentication: {accounts: [account], activeAccount: null},
    settings: {generalWalletSettings: {}},
    sendModal: {data: {[SEND_MODAL_USER_TO_AUTHENTICATE]: account.accountHash}},
  };
});

describe('send modal login of a phone lock account', () => {
  it('asks the phone lock on arrival and logs in with the secret; no password field', async () => {
    readDeviceLockSecret.mockResolvedValue(SECRET);
    initializeAccountData.mockResolvedValue(undefined);
    const {view, props} = await mountLogin();
    expect(view.root.findAllByType('TextInput')).toHaveLength(0);
    expect(initializeAccountData).toHaveBeenCalledWith(account, SECRET, false);
    expect(props.navigation.navigate).toHaveBeenCalledWith(SEND_MODAL_FORM_STEP_RESULT);
    expect(getBiometricPassword).not.toHaveBeenCalled();
  });

  it('a cancel keeps the screen with an Unlock button that asks again', async () => {
    readDeviceLockSecret.mockRejectedValueOnce(Object.assign(new Error('x'), {code: 'DEVICE_LOCK_CANCELLED'}));
    const {view} = await mountLogin();
    expect(initializeAccountData).not.toHaveBeenCalled();
    expect(createAlert).not.toHaveBeenCalled();
    readDeviceLockSecret.mockResolvedValueOnce(SECRET);
    const unlock = view.root.findAllByType('Button').find(b => b.props.children === 'Unlock');
    expect(unlock.props.disabled).toBe(false);
    await act(async () => unlock.props.onPress());
    expect(initializeAccountData).toHaveBeenCalledWith(account, SECRET, false);
  });

  it('a gone secret says so (restore from backup), never asks for a password', async () => {
    readDeviceLockSecret.mockRejectedValue(Object.assign(new Error('x'), {code: 'DEVICE_LOCK_MISSING'}));
    const {view} = await mountLogin();
    expect(createAlert).toHaveBeenCalledWith('Unable to log in', 'This phone can no longer open the wallet. Restore it from your backup.');
    expect(view.root.findAllByType('TextInput')).toHaveLength(0);
  });
});

describe('late phone lock results', () => {
  it('send modal: Back during the prompt drops its result (no login)', async () => {
    let finish;
    readDeviceLockSecret.mockReturnValue(new Promise(resolve => (finish = resolve)));
    const {view} = await mountLogin();
    const back = view.root.findAllByType('Button').find(b => b.props.children === 'Back');
    await act(async () => {
      back.props.onPress();
      finish(SECRET);
    });
    expect(initializeAccountData).not.toHaveBeenCalled();
  });

  it('PasswordCheck: a dialog closed during the prompt submits nothing', async () => {
    let finish;
    readDeviceLockSecret.mockReturnValue(new Promise(resolve => (finish = resolve)));
    checkPinForUser.mockResolvedValue({electrum: 'fixture'});
    const submit = jest.fn();
    const el = visible => (
      <PasswordCheck visible={visible} title="Check" submit={submit} cancel={jest.fn()} userName="Main" account={account} allowBiometry />
    );
    let view;
    await act(async () => {
      view = create(el(true));
    });
    const unlock = view.root.findAllByType('Button').find(b => b.props.children === 'Unlock');
    let pending;
    await act(async () => {
      pending = unlock.props.onPress();
    });
    await act(async () => {
      view.update(el(false));
    });
    await act(async () => {
      finish(SECRET);
      await pending;
    });
    expect(checkPinForUser).not.toHaveBeenCalled();
    expect(submit).not.toHaveBeenCalled();
  });
});

describe('PasswordCheck of a phone lock account', () => {
  it('shows no password field; Unlock asks the phone lock and checks the secret', async () => {
    readDeviceLockSecret.mockResolvedValue(SECRET);
    checkPinForUser.mockResolvedValue({electrum: 'fixture'});
    const submit = jest.fn();
    let view;
    await act(async () => {
      view = create(<PasswordCheck visible title="Check" submit={submit} cancel={jest.fn()} userName="Main" account={account} allowBiometry />);
    });
    expect(view.root.findAllByType('PasswordInput')).toHaveLength(0);
    const unlock = view.root.findAllByType('Button').find(b => b.props.children === 'Unlock');
    await act(async () => unlock.props.onPress());
    expect(checkPinForUser).toHaveBeenCalledWith(SECRET, 'Main', false);
    expect(submit).toHaveBeenCalledWith({password: SECRET, valid: true});
  });

  it('a password account keeps the password field (unchanged)', async () => {
    let view;
    await act(async () => {
      view = create(
        <PasswordCheck visible title="Check" submit={jest.fn()} cancel={jest.fn()} userName="Main" account={{...account, deviceLock: undefined}} allowBiometry />,
      );
    });
    expect(view.root.findAllByType('PasswordInput')).toHaveLength(1);
    expect(view.root.findAllByType('Button').map(b => b.props.children)).toContain('Done');
  });
});
