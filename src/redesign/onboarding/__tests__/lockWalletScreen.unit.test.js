// The "Lock Valu Wallet" step (option B). "Use Face ID" makes and proves the secret (system prompt),
// keeps it as the run's password and goes on with no password step; a cancel stays on the step with
// no error and can be tried again; there is no password link. A phone lock confirmed not to work
// (a final native failure, the same failure twice, a secret that cannot be replaced) goes on to
// Create password, as a phone with no phone lock support.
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
  DEVICE_LOCK_ERRORS: {
    CANCELLED: 'DEVICE_LOCK_CANCELLED',
    MISSING: 'DEVICE_LOCK_MISSING',
    NO_LOCK: 'DEVICE_LOCK_NO_LOCK',
    UNSUPPORTED: 'DEVICE_LOCK_UNSUPPORTED',
    FAILED: 'DEVICE_LOCK_FAILED',
  },
  createDeviceLockSecret: (...a) => mockCreate(...a),
  getDeviceLockSecretStatus: async () => (mockPhone.secret == null ? 'missing' : 'present'),
  getDeviceLockSupport: jest.fn(),
}));
// The phone the REAL guard (deviceLockProbe.secretReplaceable) reads: the durable account list and
// the stored phone lock secret. Nothing of the guard is mocked.
let mockPhone;
jest.mock('../../../utils/asyncStore/authDataStorage', () => ({readStoredAccountList: async () => mockPhone.accounts}));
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
  flow: {biometry: true, add: false, deviceLock: true, lockChoice: null},
  setPassword: jest.fn(),
  setUseBiometrics: jest.fn(),
  setLockChoice: jest.fn(),
  setDeviceLock: jest.fn(),
  flowWith: lock => require('../../logic/steps').flowFor(lock, true),
  ...changes,
});
const failWith = code => Object.assign(new Error('x'), {code});
// The native setup (createDeviceLockSecret) as the keychain runs it: beforeStore, then the write of
// the new secret (no prompt), then the system prompt; `prompt` is what the prompt does.
const nativeSetup = (prompt = 'ok') => async (title, {beforeStore}) => {
  const secret = SECRET;
  if (!(await beforeStore())) throw failWith('DEVICE_LOCK_CANCELLED');
  mockPhone.secret = secret;
  if (prompt !== 'ok') throw failWith(prompt);
  return secret;
};
const restoredPhone = () => ({accounts: [{accountHash: 'old', deviceLock: true}, {accountHash: 'pw'}], secret: null});

const render = async () => {
  const listeners = {};
  const navigation = {
    navigate: jest.fn(),
    replace: jest.fn(),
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

describe('Lock Valu Wallet step', () => {
  beforeEach(() => {
    mockCreate.mockReset();
    mockPhone = {accounts: [], secret: null};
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

  it('a closed prompt stays on the step with no error; a failure says to try again', async () => {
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
    expect(byId(tree, 'error-text')[0].props.children).toBe('The phone lock did not work. Try again.');
  });

  it('no "Use a password instead": a phone with biometrics gets Face ID only (Max 2026-12-19)', async () => {
    mockOb = makeOb();
    const {tree} = await render();
    expect(byId(tree, 'lock-password')).toHaveLength(0);
    expect(byId(tree, 'lock-device')).toHaveLength(1);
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

  it('a wallet on this phone still uses the stored secret: nothing is written, the run goes on to Create password', async () => {
    mockOb = makeOb();
    mockPhone = {accounts: [{accountHash: 'a', deviceLock: true}], secret: 'theirs'};
    const {tree, navigation} = await render();
    await act(async () => {
      await byId(tree, 'lock-device')[0].props.onPress();
    });
    expect(mockCreate).not.toHaveBeenCalled();
    expect(mockOb.setDeviceLock).toHaveBeenCalledWith({supported: false, reason: 'in-use', biometric: false});
    expect(mockOb.setLockChoice).toHaveBeenCalledWith(null);
    expect(navigation.replace).toHaveBeenCalledWith('CreatePassword');
    expect(navigation.navigate).not.toHaveBeenCalled();
  });

  it('retry after a closed prompt (no phone lock profile on the phone): the second tap writes again and goes on', async () => {
    mockOb = makeOb();
    mockCreate.mockImplementationOnce(nativeSetup('DEVICE_LOCK_CANCELLED')).mockImplementationOnce(nativeSetup());
    const {tree, navigation} = await render();
    await act(async () => {
      await byId(tree, 'lock-device')[0].props.onPress();
    });
    expect(navigation.navigate).not.toHaveBeenCalled();
    expect(mockPhone.secret).toBe(SECRET);
    await act(async () => {
      await byId(tree, 'lock-device')[0].props.onPress();
    });
    expect(mockCreate).toHaveBeenCalledTimes(2);
    expect(mockOb.setPassword).toHaveBeenCalledWith(SECRET);
    expect(navigation.navigate).toHaveBeenCalledWith('CreateValuId');
    expect(mockOb.setDeviceLock).not.toHaveBeenCalled();
  });

  it('restore: a prompt closed after the write stays on the step; the retry never writes again, it goes to Create password', async () => {
    mockOb = makeOb({path: 'import'});
    mockPhone = restoredPhone();
    mockCreate.mockImplementation(nativeSetup('DEVICE_LOCK_CANCELLED'));
    const {tree, navigation} = await render();
    await act(async () => {
      await byId(tree, 'lock-device')[0].props.onPress();
    });
    // The cancel stays on Lock (product rule), the secret was written.
    expect(navigation.replace).not.toHaveBeenCalled();
    expect(mockOb.setDeviceLock).not.toHaveBeenCalled();
    expect(mockPhone.secret).toBe(SECRET);
    // The stored secret is present next to a phone lock profile: no proof it opens nothing.
    await act(async () => {
      await byId(tree, 'lock-device')[0].props.onPress();
    });
    expect(mockCreate).toHaveBeenCalledTimes(1);
    expect(mockOb.setDeviceLock).toHaveBeenCalledWith({supported: false, reason: 'in-use', biometric: false});
    expect(navigation.replace).toHaveBeenCalledWith('CreatePassword');
  });

  it('restore: the last-moment check refuses when the secret came back meanwhile: nothing written, Create password', async () => {
    mockOb = makeOb({path: 'import'});
    mockPhone = restoredPhone();
    mockCreate.mockImplementation(async (title, opts) => {
      // Another setup wrote a secret between the tap and this write.
      mockPhone.secret = 'other';
      return nativeSetup()(title, opts);
    });
    const {tree, navigation} = await render();
    await act(async () => {
      await byId(tree, 'lock-device')[0].props.onPress();
    });
    expect(mockPhone.secret).toBe('other');
    expect(mockOb.setPassword).not.toHaveBeenCalledWith(SECRET);
    expect(navigation.replace).toHaveBeenCalledWith('CreatePassword');
  });

  it('closed prompts never send the run to the password steps, however many', async () => {
    mockOb = makeOb();
    mockCreate.mockImplementation(nativeSetup('DEVICE_LOCK_CANCELLED'));
    const {tree, navigation} = await render();
    for (let i = 0; i < 3; i += 1) {
      await act(async () => {
        await byId(tree, 'lock-device')[0].props.onPress();
      });
    }
    expect(mockCreate).toHaveBeenCalledTimes(3);
    expect(mockOb.setDeviceLock).not.toHaveBeenCalled();
    expect(navigation.replace).not.toHaveBeenCalled();
  });

  it.each(['DEVICE_LOCK_NO_LOCK', 'DEVICE_LOCK_UNSUPPORTED', 'DEVICE_LOCK_MISSING'])(
    'a confirmed setup failure (%s) counts as no phone lock support: Create password, then Use Face ID',
    async code => {
      mockOb = makeOb({lockChoice: 'device'});
      mockCreate.mockRejectedValueOnce(failWith(code));
      const {tree, navigation} = await render();
      await act(async () => {
        await byId(tree, 'lock-device')[0].props.onPress();
      });
      expect(mockOb.setDeviceLock).toHaveBeenCalledWith({supported: false, reason: 'setup-failed', biometric: false});
      // An earlier secret is dropped; Creating uses the typed password.
      expect(mockOb.setPassword).toHaveBeenCalledWith('');
      expect(mockOb.setLockChoice).toHaveBeenCalledWith(null);
      expect(navigation.replace).toHaveBeenCalledWith('CreatePassword');
    },
  );

  it('the same failure twice in a row is confirmed: the first says try again, the second goes to Create password', async () => {
    mockOb = makeOb({path: 'import'});
    mockCreate.mockRejectedValue(failWith('DEVICE_LOCK_FAILED'));
    const {tree, navigation} = await render();
    await act(async () => {
      await byId(tree, 'lock-device')[0].props.onPress();
    });
    expect(navigation.replace).not.toHaveBeenCalled();
    expect(byId(tree, 'error-text')[0].props.children).toBe('The phone lock did not work. Try again.');
    await act(async () => {
      await byId(tree, 'lock-device')[0].props.onPress();
    });
    expect(navigation.replace).toHaveBeenCalledWith('CreatePassword');
  });

  it('failure, closed prompt, failure: not twice in a row, the step stays (re-review finding 2)', async () => {
    mockOb = makeOb();
    mockCreate
      .mockImplementationOnce(nativeSetup('DEVICE_LOCK_FAILED'))
      .mockImplementationOnce(nativeSetup('DEVICE_LOCK_CANCELLED'))
      .mockImplementationOnce(nativeSetup('DEVICE_LOCK_FAILED'))
      .mockImplementationOnce(nativeSetup('DEVICE_LOCK_FAILED'));
    const {tree, navigation} = await render();
    for (let i = 0; i < 3; i += 1) {
      await act(async () => {
        await byId(tree, 'lock-device')[0].props.onPress();
      });
    }
    expect(navigation.replace).not.toHaveBeenCalled();
    expect(mockOb.setDeviceLock).not.toHaveBeenCalled();
    expect(byId(tree, 'error-text')[0].props.children).toBe('The phone lock did not work. Try again.');
    // The next failure is the second in a row: confirmed.
    await act(async () => {
      await byId(tree, 'lock-device')[0].props.onPress();
    });
    expect(navigation.replace).toHaveBeenCalledWith('CreatePassword');
  });

  it('a success ends a run of failures', async () => {
    mockOb = makeOb();
    mockCreate.mockImplementationOnce(nativeSetup('DEVICE_LOCK_FAILED')).mockImplementationOnce(nativeSetup());
    const {tree, navigation} = await render();
    await act(async () => {
      await byId(tree, 'lock-device')[0].props.onPress();
    });
    await act(async () => {
      await byId(tree, 'lock-device')[0].props.onPress();
    });
    expect(navigation.navigate).toHaveBeenCalledWith('CreateValuId');
    expect(navigation.replace).not.toHaveBeenCalled();
  });

  it('a success resets the failure count: failure, success, Back to the step, one failure keeps the step', async () => {
    mockOb = makeOb();
    mockCreate
      .mockImplementationOnce(nativeSetup('DEVICE_LOCK_FAILED'))
      .mockImplementationOnce(nativeSetup())
      .mockImplementationOnce(nativeSetup('DEVICE_LOCK_FAILED'));
    const {tree, navigation} = await render();
    await act(async () => {
      await byId(tree, 'lock-device')[0].props.onPress();
    });
    await act(async () => {
      await byId(tree, 'lock-device')[0].props.onPress();
    });
    expect(navigation.navigate).toHaveBeenCalledWith('CreateValuId');
    // Back from the next step: the same step instance is on screen again (the stack keeps it).
    act(() => navigation.fire('blur'));
    await act(async () => {
      await byId(tree, 'lock-device')[0].props.onPress();
    });
    // One failure after the success, not the second in a row: the step stays with its error.
    expect(navigation.replace).not.toHaveBeenCalled();
    expect(mockOb.setDeviceLock).not.toHaveBeenCalled();
    expect(byId(tree, 'error-text')[0].props.children).toBe('The phone lock did not work. Try again.');
  });

  it('a secret that became used between the tap and the write: nothing written, Create password', async () => {
    mockOb = makeOb();
    mockCreate.mockImplementation(async (title, opts) => {
      // A phone lock profile appeared since the tap (its secret is the stored one).
      mockPhone = {accounts: [{accountHash: 'a', deviceLock: true}], secret: 'theirs'};
      return nativeSetup()(title, opts);
    });
    const {tree, navigation} = await render();
    await act(async () => {
      await byId(tree, 'lock-device')[0].props.onPress();
    });
    expect(mockOb.setPassword).not.toHaveBeenCalledWith(SECRET);
    expect(mockPhone.secret).toBe('theirs');
    expect(navigation.replace).toHaveBeenCalledWith('CreatePassword');
  });
});
