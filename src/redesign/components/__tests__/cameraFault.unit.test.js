// A fault of the camera library (Android 17 with CameraX 1.5.0-alpha03: the module throws when it
// loads) must not take the scanner pages down: both show "No camera found on this device.".
import React from 'react';
import {Clipboard} from 'react-native';
import {act, create} from 'react-test-renderer';

jest.mock('../../transfer/scanPayment', () => ({readPayment: () => ({title: 'Can’t use this QR code', message: ''})}));
jest.mock('../../transfer/openTransfer', () => ({openTransfer: jest.fn()}));
jest.mock('react-native-vision-camera', () => {
  throw new TypeError("Cannot read property 'CameraDevices' of undefined");
});
jest.mock('react-redux', () => ({useDispatch: () => jest.fn(), useStore: () => ({getState: () => ({})})}));
jest.mock('@react-navigation/native', () => ({useIsFocused: () => true}));
jest.mock('react-native-svg', () => ({__esModule: true, default: () => null, Path: () => null}));
jest.mock('../Layout', () => {
  const {View} = require('react-native');
  return {
    BACK_SIZE: 44,
    BACK_LEFT_ANDROID: 20,
    BackButton: props => <View {...props} />,
    FadeView: View,
    useTopBarTop: () => 0,
  };
});
jest.mock('react-native-safe-area-context', () => ({useSafeAreaInsets: () => ({top: 0, bottom: 0, left: 0, right: 0})}));
jest.mock('../Icon', () => () => null);
jest.mock('../Sheet', () => {
  const {Text} = require('react-native');
  return ({visible, title}) => (visible ? <Text>{title}</Text> : null);
});
jest.mock('../../onboarding/OnboardingContext', () => ({useOnboarding: () => ({setRecoverySecret: jest.fn()})}));
import ScanRequest from '../../credentials/ScanRequest';
import ScanQr from '../../onboarding/screens/ScanQr';
import {useCameraGate} from '../../onboarding/import/cameraGate';

const HINT = 'No camera found on this device.';
const texts = tree =>
  tree.root
    .findAll(n => typeof n.type === 'string' && n.type === 'Text')
    .map(n => [n.props.children].flat().join(''));

async function render(element) {
  let tree;
  await act(async () => {
    tree = create(element);
  });
  return tree;
}

describe('camera library fault', () => {
  it('Scan QR shows the hint and a working Paste button', async () => {
    const navigation = {goBack: jest.fn(), addListener: () => () => {}};
    const tree = await render(<ScanRequest navigation={navigation} />);
    expect(texts(tree)).toContain(HINT);
    jest.spyOn(Clipboard, 'getString').mockResolvedValue('nothing');
    const paste = tree.root.find(n => n.props.testID === 'scan-request-paste' && typeof n.type !== 'string');
    await act(async () => paste.props.onPress());
    expect(texts(tree)).toContain('Can’t use this QR code');
    const close = tree.root.find(n => n.props.testID === 'scan-request-close' && typeof n.type !== 'string');
    act(() => close.props.onPress());
    expect(navigation.goBack).toHaveBeenCalled();
  });

  it('the onboarding scanner shows the hint and Close works', async () => {
    const navigation = {goBack: jest.fn(), navigate: jest.fn()};
    const tree = await render(<ScanQr navigation={navigation} />);
    expect(texts(tree)).toContain(HINT);
    const close = tree.root.find(n => n.props.testID === 'scan-close' && typeof n.type !== 'string');
    act(() => close.props.onPress());
    expect(navigation.goBack).toHaveBeenCalled();
  });

  it('the camera gate goes on to the scanner instead of throwing', async () => {
    const navigation = {navigate: jest.fn()};
    let gate;
    function Probe() {
      gate = useCameraGate(navigation);
      return null;
    }
    await render(<Probe />);
    await act(async () => gate.open());
    expect(navigation.navigate).toHaveBeenCalledWith('ScanQr');
  });
});
