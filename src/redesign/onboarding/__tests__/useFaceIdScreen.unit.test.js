// The Use Face ID step (Max 2026-12-16): "Turn on Face ID" shows the system biometric prompt at the
// tap and goes on only when it succeeds; a closed prompt stays on the step with no error; a failure
// shows the error line; Back during the prompt drops a late success. Only the native boundary
// (react-native-keychain) is mocked: the check item is written, read behind the prompt and removed.
import React from 'react';
import {act, create} from 'react-test-renderer';

let mockOb;
const mockKeychain = {
  setGenericPassword: jest.fn(),
  getGenericPassword: jest.fn(),
  resetGenericPassword: jest.fn(),
};
jest.mock('react-native-keychain', () => ({
  ACCESS_CONTROL: {BIOMETRY_CURRENT_SET: 'BiometryCurrentSet', BIOMETRY_ANY: 'BiometryAny'},
  ACCESSIBLE: {WHEN_PASSCODE_SET_THIS_DEVICE_ONLY: 'AccessibleWhenPasscodeSetThisDeviceOnly'},
  STORAGE_TYPE: {RSA: 'KeystoreRSAECB'},
  setGenericPassword: (...a) => mockKeychain.setGenericPassword(...a),
  getGenericPassword: (...a) => mockKeychain.getGenericPassword(...a),
  resetGenericPassword: (...a) => mockKeychain.resetGenericPassword(...a),
}));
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
import UseFaceId from '../screens/UseFaceId';

const byId = (tree, id) =>
  tree.root.findAll(n => n.props?.testID === id && typeof n.type !== 'string' && n.parent?.props?.testID !== id);

const makeOb = changes => ({
  path: 'create',
  biometry: {biometry: true, display_name: 'Face ID'},
  flow: {biometry: true, add: false, deviceLock: false, lockChoice: null},
  setUseBiometrics: jest.fn(),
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
    tree = create(<UseFaceId navigation={navigation} />);
  });
  return {tree, navigation};
};

const tap = async tree => {
  await act(async () => {
    await byId(tree, 'faceid-on')[0].props.onPress();
  });
};

describe('Use Face ID step', () => {
  beforeEach(() => {
    Object.values(mockKeychain).forEach(fn => fn.mockReset());
    mockKeychain.setGenericPassword.mockResolvedValue(true);
    mockKeychain.resetGenericPassword.mockResolvedValue(true);
  });

  it('Turn on Face ID: the system prompt at the tap; success turns Face ID on and goes on', async () => {
    mockOb = makeOb();
    mockKeychain.getGenericPassword.mockResolvedValue({username: 'x', password: 'check'});
    const {tree, navigation} = await render();
    expect(byId(tree, 'faceid-on')[0].props.label).toBe('Turn on Face ID');
    await tap(tree);
    const [, value, options] = mockKeychain.setGenericPassword.mock.calls[0];
    expect(value).toBe('check');
    expect(options.accessControl).toBe('BiometryCurrentSet');
    expect(mockKeychain.getGenericPassword).toHaveBeenCalledWith({
      service: options.service,
      authenticationPrompt: {title: 'Turn on Face ID for ValuMe'},
    });
    expect(mockKeychain.resetGenericPassword).toHaveBeenCalledWith({service: options.service});
    expect(mockOb.setUseBiometrics).toHaveBeenCalledWith(true);
    expect(navigation.navigate).toHaveBeenCalledWith('CreateValuId');
  });

  it('a closed prompt stays on the step with no error; a failure shows the error line', async () => {
    mockOb = makeOb({path: 'import'});
    mockKeychain.getGenericPassword.mockRejectedValueOnce(Object.assign(new Error('User canceled the operation.'), {code: '-128'}));
    const {tree, navigation} = await render();
    await tap(tree);
    expect(navigation.navigate).not.toHaveBeenCalled();
    expect(mockOb.setUseBiometrics).not.toHaveBeenCalled();
    expect(byId(tree, 'error-text')).toHaveLength(0);
    expect(mockKeychain.resetGenericPassword).toHaveBeenCalled();

    mockKeychain.getGenericPassword.mockRejectedValueOnce(Object.assign(new Error('Authentication failed'), {code: '-25293'}));
    await tap(tree);
    expect(navigation.navigate).not.toHaveBeenCalled();
    expect(byId(tree, 'error-text')[0].props.children).toBe('Face ID did not work. Try again, or skip for now.');
  });

  it('no biometry on the phone: the error line, and no prompt', async () => {
    mockOb = makeOb({biometry: {biometry: false, display_name: 'Face ID'}});
    const {tree, navigation} = await render();
    await tap(tree);
    expect(mockKeychain.getGenericPassword).not.toHaveBeenCalled();
    expect(navigation.navigate).not.toHaveBeenCalled();
    expect(byId(tree, 'error-text')[0].props.children).toBe('Face ID is not set up on this phone.');
  });

  it('one tap at a time: a second tap or Skip during the prompt does nothing', async () => {
    mockOb = makeOb();
    let finish;
    mockKeychain.getGenericPassword.mockReturnValue(new Promise(resolve => (finish = resolve)));
    const {tree, navigation} = await render();
    let pending;
    await act(async () => {
      pending = byId(tree, 'faceid-on')[0].props.onPress();
    });
    await act(async () => {
      byId(tree, 'faceid-on')[0].props.onPress();
      byId(tree, 'faceid-skip')[0].props.onPress();
    });
    expect(mockKeychain.getGenericPassword).toHaveBeenCalledTimes(1);
    expect(navigation.navigate).not.toHaveBeenCalled();
    await act(async () => {
      finish({username: 'x', password: 'check'});
      await pending;
    });
    expect(navigation.navigate).toHaveBeenCalledTimes(1);
    expect(mockOb.setUseBiometrics).toHaveBeenCalledWith(true);
  });

  it('Back while the prompt is open drops a late success: no Face ID, no navigation', async () => {
    mockOb = makeOb();
    let finish;
    mockKeychain.getGenericPassword.mockReturnValue(new Promise(resolve => (finish = resolve)));
    const {tree, navigation} = await render();
    let pending;
    await act(async () => {
      pending = byId(tree, 'faceid-on')[0].props.onPress();
    });
    await act(async () => {
      navigation.fire('blur');
      finish({username: 'x', password: 'check'});
      await pending;
    });
    expect(mockOb.setUseBiometrics).not.toHaveBeenCalled();
    expect(navigation.navigate).not.toHaveBeenCalled();
  });

  it('a move away during the prompt does not leave the button busy: on return a tap shows the prompt again', async () => {
    mockOb = makeOb();
    let finish;
    mockKeychain.getGenericPassword.mockReturnValueOnce(new Promise(resolve => (finish = resolve)));
    const {tree, navigation} = await render();
    let pending;
    await act(async () => {
      pending = byId(tree, 'faceid-on')[0].props.onPress();
    });
    expect(byId(tree, 'faceid-on')[0].props.loading).toBe(true);
    await act(async () => {
      navigation.fire('blur');
      finish(false);
      await pending;
    });
    expect(byId(tree, 'faceid-on')[0].props.loading).toBe(false);
    mockKeychain.getGenericPassword.mockResolvedValueOnce({username: 'x', password: 'check'});
    await tap(tree);
    expect(mockKeychain.getGenericPassword).toHaveBeenCalledTimes(2);
    expect(navigation.navigate).toHaveBeenCalledWith('CreateValuId');
  });

  it('Back during the check-item write: no prompt over the previous screen, the item is removed', async () => {
    mockOb = makeOb();
    let written;
    mockKeychain.setGenericPassword.mockReturnValueOnce(new Promise(resolve => (written = resolve)));
    const {tree, navigation} = await render();
    let pending;
    await act(async () => {
      pending = byId(tree, 'faceid-on')[0].props.onPress();
    });
    await act(async () => {
      navigation.fire('blur');
      written(true);
      await pending;
    });
    expect(mockKeychain.getGenericPassword).not.toHaveBeenCalled();
    expect(mockKeychain.resetGenericPassword).toHaveBeenCalledTimes(1);
    expect(navigation.navigate).not.toHaveBeenCalled();
    expect(byId(tree, 'faceid-on')[0].props.loading).toBe(false);
  });

  it('Skip for now: no prompt, Face ID off', async () => {
    mockOb = makeOb();
    const {tree, navigation} = await render();
    await act(async () => {
      byId(tree, 'faceid-skip')[0].props.onPress();
    });
    expect(mockKeychain.setGenericPassword).not.toHaveBeenCalled();
    expect(mockOb.setUseBiometrics).toHaveBeenCalledWith(false);
    expect(navigation.navigate).toHaveBeenCalledWith('CreateValuId');
  });
});
