// The camera guard against the faults of Android 17 and a rejected permission request; and one
// healthy run. Every test loads fresh modules: safeCamera keeps the outcome of its first load.
const HINT = 'No camera found on this device.';
const PROMPT = 'Allow the camera to scan a QR code.';
const FRAME = 'Hold the QR code inside the frame.';

function load({lib, native = {CameraView: {}, CameraDevices: {getConstants: () => ({availableCameraDevices: []})}}} = {}) {
  jest.resetModules();
  jest.doMock('react-redux', () => ({useDispatch: () => jest.fn(), useStore: () => ({getState: () => ({})})}));
  jest.doMock('@react-navigation/native', () => ({useIsFocused: () => true}));
  jest.doMock('react-native-svg', () => ({__esModule: true, default: () => null, Path: () => null}));
  jest.doMock('../Layout', () => {
    const {View} = require('react-native');
    return {BACK_SIZE: 44, BACK_LEFT_ANDROID: 20, BackButton: () => null, FadeView: View, useTopBarTop: () => 0};
  });
  jest.doMock('react-native-safe-area-context', () => ({useSafeAreaInsets: () => ({top: 0, bottom: 0, left: 0, right: 0})}));
  jest.doMock('../Icon', () => () => null);
  jest.doMock('../Sheet', () => props => require('react').createElement('Sheet', props));
  jest.doMock('../../onboarding/OnboardingContext', () => ({useOnboarding: () => ({setRecoverySecret: mockSet, afterImport: (lane, go) => go('LockWallet')})}));
  if (lib) jest.doMock('react-native-vision-camera', lib);
  const RN = require('react-native');
  Object.assign(RN.NativeModules, {CameraView: undefined, CameraDevices: undefined}, native);
  const React = require('react');
  const {act, create} = require('react-test-renderer');
  return {
    React,
    act,
    create,
    RN,
    ScanRequest: require('../../credentials/ScanRequest').default,
    ScanQr: require('../../onboarding/screens/ScanQr').default,
    useCameraGate: require('../../onboarding/import/cameraGate').useCameraGate,
    safeCamera: require('../safeCamera'),
  };
}
const mockSet = jest.fn();
const texts = tree =>
  tree.root
    .findAll(n => typeof n.type === 'string' && n.type === 'Text')
    .map(n => [n.props.children].flat().join(''));
const nav = () => ({goBack: jest.fn(), navigate: jest.fn(), addListener: () => () => {}});
async function render(m, element) {
  let tree;
  await m.act(async () => {
    tree = m.create(element);
  });
  return tree;
}
const lib = overrides => () => {
  const React = require('react');
  return {
    Camera: Object.assign(props => React.createElement('Camera', props), {
      getCameraPermissionStatus: () => 'granted',
      requestCameraPermission: async () => 'granted',
    }),
    useCameraDevice: () => ({id: 'back'}),
    useCodeScanner: options => options,
    ...overrides,
  };
};
const cameraOf = tree => tree.root.findAll(n => n.type === 'Camera');

describe('load fault (Metro reports a throwing module as fatal and returns undefined)', () => {
  it('does not require the library when the native module throws; the outcome is kept', () => {
    const reportFatal = jest.fn();
    const factory = jest.fn(() => {
      // What Metro does for a require after startup: report, do not throw.
      reportFatal(new TypeError("Cannot read property 'getConstants' of undefined"));
      return undefined;
    });
    const getConstants = jest.fn(() => {
      throw new Error("Exception in HostObject::get for prop 'CameraDevices'");
    });
    const m = load({lib: factory, native: {CameraView: {}, CameraDevices: {getConstants}}});
    expect(m.safeCamera.cameraLib()).toBeNull();
    expect(m.safeCamera.cameraLib()).toBeNull();
    expect(factory).not.toHaveBeenCalled();
    expect(reportFatal).not.toHaveBeenCalled();
    expect(getConstants).toHaveBeenCalledTimes(1);
  });

  it('a library that loads as undefined is no library', () => {
    const m = load({lib: () => undefined});
    expect(m.safeCamera.cameraLib()).toBeNull();
  });
});

describe('hooks', () => {
  it('a device hook that throws after a good render gives the no-camera state', async () => {
    let calls = 0;
    const m = load({
      lib: lib({
        useCameraDevice: () => {
          if (++calls > 1) throw new Error('boom');
          return {id: 'back'};
        },
      }),
    });
    const errors = jest.spyOn(console, 'error').mockImplementation(() => {});
    const tree = await render(m, <m.ScanQr navigation={nav()} />);
    expect(texts(tree)).toContain(FRAME);
    await m.act(async () => tree.update(<m.ScanQr navigation={nav()} />));
    expect(texts(tree)).toContain(HINT);
    expect(errors.mock.calls.flat().join(' ')).not.toMatch(/fewer hooks/);
    errors.mockRestore();
  });

  it('a fatal onError gives the no-camera state; a transient one does not', async () => {
    const m = load({lib: lib()});
    const tree = await render(m, <m.ScanQr navigation={nav()} />);
    expect(texts(tree)).toContain(FRAME);
    const camera = () => cameraOf(tree)[0];
    await m.act(async () => camera().props.onError({code: 'session/camera-not-ready'}));
    expect(texts(tree)).toContain(FRAME);
    // Another app holds the camera for a time: the preview stays mounted, so it can come back.
    await m.act(async () => camera().props.onError({code: 'device/camera-already-in-use'}));
    expect(texts(tree)).toContain(FRAME);
    expect(cameraOf(tree)).toHaveLength(1);
    // The Android camera HAL failed.
    await m.act(async () => camera().props.onError({code: 'device/fatal-error'}));
    expect(texts(tree)).toContain(HINT);
    expect(cameraOf(tree)).toHaveLength(0);
  });

  it('healthy: the camera has the code scanner and one scan reaches the handler once', async () => {
    const m = load({lib: lib()});
    const navigation = nav();
    const tree = await render(m, <m.ScanQr navigation={navigation} />);
    const camera = cameraOf(tree)[0];
    expect(camera.props.codeScanner.codeTypes).toEqual(['qr']);
    expect(camera.props.isActive).toBe(true);
    const phrase = 'abandon '.repeat(11) + 'about';
    await m.act(async () => {
      camera.props.codeScanner.onCodeScanned([{value: phrase}]);
      camera.props.codeScanner.onCodeScanned([{value: phrase}]);
    });
    expect(mockSet).toHaveBeenCalledTimes(1);
    expect(navigation.navigate).toHaveBeenCalledTimes(1);
  });
});

describe('a rejected permission request', () => {
  const rejecting = () =>
    lib({
      Camera: Object.assign(() => null, {
        getCameraPermissionStatus: () => 'not-determined',
        requestCameraPermission: () => Promise.reject(new Error('NO_ACTIVITY')),
      }),
    });

  it('Home shows the permission state and leaves no unhandled rejection', async () => {
    const m = load({lib: rejecting()});
    const unhandled = jest.fn();
    process.on('unhandledRejection', unhandled);
    const tree = await render(m, <m.ScanRequest navigation={nav()} />);
    await new Promise(r => setImmediate(r));
    process.off('unhandledRejection', unhandled);
    expect(texts(tree)).toContain(PROMPT);
    expect(unhandled).not.toHaveBeenCalled();
  });

  it('the gate follows the denied path', async () => {
    const m = load({lib: rejecting()});
    const navigation = nav();
    let gate;
    const Probe = () => {
      gate = m.useCameraGate(navigation);
      return gate.element;
    };
    const tree = await render(m, <Probe />);
    await m.act(async () => {
      gate.open();
    });
    const allow = tree.root.find(n => n.type === 'Sheet' && n.props.testID === 'camera-sheet').props.buttons[0];
    await m.act(async () => {
      allow.onPress();
      await new Promise(r => setTimeout(r, 400));
    });
    expect(navigation.navigate).not.toHaveBeenCalled();
    expect(tree.root.find(n => n.type === 'Sheet' && n.props.testID === 'camera-denied-sheet').props.visible).toBe(true);
  });
});
