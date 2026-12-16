// The "Lock your wallet" step (option B). "Use Face ID" makes and proves the secret (system prompt),
// keeps it as the run's password and goes on with no password step; a cancel stays on the step with
// no error; "Use a password instead" goes to Create password and never puts the secret in its fields.
import React from 'react';
import {act, create} from 'react-test-renderer';

let mockOb;
const mockCreate = jest.fn();
jest.mock('../OnboardingContext', () => ({useOnboarding: () => mockOb}));
jest.mock('../../components/StepScreen', () => {
  const {Text, View} = require('react-native');
  return ({title, body, actions}) => (
    <View>
      <Text>{title}</Text>
      <Text>{body}</Text>
      {actions}
    </View>
  );
});
jest.mock('../../components/ValuButton', () => {
  const {View} = require('react-native');
  const Button = props => <View {...props} />;
  return {__esModule: true, default: Button, TextLink: Button};
});
jest.mock('../../components/Icon', () => () => null);
jest.mock('../../components/Layout', () => {
  const {Text} = require('react-native');
  return {ErrorText: ({children}) => (children ? <Text testID="error-text">{children}</Text> : null)};
});
jest.mock('../../../utils/keychain/deviceLock', () => ({
  DEVICE_LOCK_ERRORS: {CANCELLED: 'DEVICE_LOCK_CANCELLED', NO_LOCK: 'DEVICE_LOCK_NO_LOCK', FAILED: 'DEVICE_LOCK_FAILED'},
  createDeviceLockSecret: (...a) => mockCreate(...a),
  getDeviceLockSecretStatus: jest.fn(),
  getDeviceLockSupport: jest.fn(),
}));
let mockReplaceable = true;
jest.mock('../deviceLockProbe', () => ({
  ...jest.requireActual('../deviceLockProbe'),
  secretReplaceable: async () => mockReplaceable,
}));
jest.mock('../../../utils/asyncStore/authDataStorage', () => ({readStoredAccounts: jest.fn(async () => [])}));
import LockWallet from '../screens/LockWallet';

const SECRET = Buffer.alloc(32, 1).toString('base64');
const byId = (tree, id) =>
  tree.root.findAll(n => n.props?.testID === id && typeof n.type !== 'string' && n.parent?.props?.testID !== id);

const makeOb = changes => ({
  path: 'create',
  biometry: {biometry: true, display_name: 'Face ID'},
  deviceLock: {supported: true, reason: null, biometric: true},
  lockChoice: null,
  password: '',
  flow: {biometry: true, bioName: 'Face ID', add: false, deviceLock: true, lockChoice: null},
  setPassword: jest.fn(),
  setUseBiometrics: jest.fn(),
  setLockChoice: jest.fn(),
  ...changes,
});

const render = async () => {
  const listeners = {};
  const navigation = {
    navigate: jest.fn(),
    goBack: jest.fn(),
    addListener: (name, fn) => {
      listeners[name] = fn;
      return () => delete listeners[name];
    },
    fire: name => listeners[name]?.(),
  };
  let tree;
  await act(async () => {
    tree = create(<LockWallet navigation={navigation} />);
  });
  return {tree, navigation};
};

describe('Lock your wallet step', () => {
  beforeEach(() => {
    mockCreate.mockReset();
    mockReplaceable = true;
  });

  it('Use Face ID: proves the secret with the system prompt, keeps it as the password, skips the password steps', async () => {
    mockOb = makeOb();
    mockCreate.mockResolvedValue(SECRET);
    const {tree, navigation} = await render();
    const button = byId(tree, 'lock-device')[0];
    expect(button.props.label).toBe('Use Face ID');
    await act(async () => {
      await button.props.onPress();
    });
    expect(mockCreate).toHaveBeenCalledWith('Lock Valu Wallet', {beforeStore: expect.any(Function)});
    expect(mockOb.setPassword).toHaveBeenCalledWith(SECRET);
    expect(mockOb.setUseBiometrics).toHaveBeenCalledWith(false);
    expect(mockOb.setLockChoice).toHaveBeenCalledWith('device');
    expect(navigation.navigate).toHaveBeenCalledWith('CreateValuId');
  });

  it('a closed prompt stays on the step with no error; a failure offers the password', async () => {
    mockOb = makeOb({path: 'import'});
    mockCreate.mockRejectedValueOnce(Object.assign(new Error('x'), {code: 'DEVICE_LOCK_CANCELLED'}));
    const {tree, navigation} = await render();
    await act(async () => {
      await byId(tree, 'lock-device')[0].props.onPress();
    });
    expect(navigation.navigate).not.toHaveBeenCalled();
    expect(byId(tree, 'error-text')).toHaveLength(0);
    expect(mockOb.setPassword).not.toHaveBeenCalled();

    mockCreate.mockRejectedValueOnce(Object.assign(new Error('x'), {code: 'DEVICE_LOCK_FAILED'}));
    await act(async () => {
      await byId(tree, 'lock-device')[0].props.onPress();
    });
    expect(navigation.navigate).not.toHaveBeenCalled();
    expect(byId(tree, 'error-text')[0].props.children).toBe('The phone lock did not work. Try again, or use a password.');
  });

  it('Use a password instead: Create password, with the secret of an earlier tap cleared', async () => {
    mockOb = makeOb({lockChoice: 'device', password: SECRET});
    const {tree, navigation} = await render();
    await act(async () => {
      byId(tree, 'lock-password')[0].props.onPress();
    });
    expect(mockOb.setPassword).toHaveBeenCalledWith('');
    expect(mockOb.setLockChoice).toHaveBeenCalledWith('password');
    expect(navigation.navigate).toHaveBeenCalledWith('CreatePassword');
    expect(mockCreate).not.toHaveBeenCalled();
  });

  it('Back while the prompt is open drops a late success: no password set, no navigation', async () => {
    mockOb = makeOb({path: 'import'});
    let finish;
    mockCreate.mockReturnValue(new Promise(resolve => (finish = resolve)));
    const {tree, navigation} = await render();
    let pending;
    await act(async () => {
      pending = byId(tree, 'lock-device')[0].props.onPress();
    });
    await act(async () => {
      navigation.fire('blur');
      finish(SECRET);
      await pending;
    });
    expect(mockOb.setPassword).not.toHaveBeenCalled();
    expect(mockOb.setLockChoice).not.toHaveBeenCalled();
    expect(navigation.navigate).not.toHaveBeenCalled();
  });

  it('Back before the write: the last-moment check refuses, so an abandoned setup never writes', async () => {
    mockOb = makeOb();
    let options;
    let finish;
    mockCreate.mockImplementation((title, opts) => {
      options = opts;
      return new Promise(resolve => (finish = resolve));
    });
    const {tree, navigation} = await render();
    let pending;
    await act(async () => {
      pending = byId(tree, 'lock-device')[0].props.onPress();
    });
    await expect(options.beforeStore()).resolves.toBe(true);
    await act(async () => navigation.fire('blur'));
    await expect(options.beforeStore()).resolves.toBe(false);
    // A wallet that now uses the stored secret also refuses.
    await act(async () => {
      finish(SECRET);
      await pending;
    });
  });

  it('setups run one at a time: a second one starts only after the first ended', async () => {
    mockOb = makeOb();
    const order = [];
    let finishFirst;
    mockCreate
      .mockImplementationOnce(() => {
        order.push('first start');
        return new Promise(resolve => (finishFirst = () => (order.push('first end'), resolve(SECRET))));
      })
      .mockImplementationOnce(async () => {
        order.push('second start');
        return SECRET;
      });
    const a = await render();
    const b = await render();
    let p1;
    let p2;
    await act(async () => {
      p1 = byId(a.tree, 'lock-device')[0].props.onPress();
      p2 = byId(b.tree, 'lock-device')[0].props.onPress();
    });
    expect(order).toEqual(['first start']);
    await act(async () => {
      finishFirst();
      await p1;
      await p2;
    });
    expect(order).toEqual(['first start', 'first end', 'second start']);
  });

  it('a wallet on this phone still uses the stored secret: nothing is written, the password is offered', async () => {
    mockOb = makeOb();
    mockReplaceable = false;
    const {tree, navigation} = await render();
    await act(async () => {
      await byId(tree, 'lock-device')[0].props.onPress();
    });
    expect(mockCreate).not.toHaveBeenCalled();
    expect(navigation.navigate).not.toHaveBeenCalled();
    expect(byId(tree, 'error-text')[0].props.children).toBe('This phone already has a wallet locked this way. Use a password.');
  });
});
