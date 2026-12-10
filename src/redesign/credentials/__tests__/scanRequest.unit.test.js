// Scan QR sheet: leaving it ends the visit, so a paste that resolves later opens no request. On iOS
// the sheet also closes by the system swipe down, which removes the screen (beforeRemove) without X.
import React from 'react';
import {Clipboard} from 'react-native';
import {act, create} from 'react-test-renderer';

const mockDispatch = jest.fn();
jest.mock('react-redux', () => ({useDispatch: () => mockDispatch}));
jest.mock('@react-navigation/native', () => ({useIsFocused: () => true}));
jest.mock('react-native-vision-camera', () => ({
  Camera: () => null,
  useCameraDevice: () => null,
  useCameraPermission: () => ({hasPermission: false, requestPermission: () => {}}),
  useCodeScanner: () => ({}),
}));
jest.mock('react-native-svg', () => ({__esModule: true, default: () => null, Path: () => null}));
jest.mock('../../components/Layout', () => ({BACK_SIZE: 44, BackButton: () => null, useTopBarTop: () => 0}));
jest.mock('../../components/Icon', () => () => null);
import ScanRequest from '../ScanRequest';

const REQUEST = 'verus://1/abc';

async function openWithPendingPaste() {
  let resolvePaste;
  jest.spyOn(Clipboard, 'getString').mockImplementation(() => new Promise(resolve => (resolvePaste = resolve)));
  const listeners = {};
  const navigation = {goBack: jest.fn(), addListener: (name, fn) => ((listeners[name] = fn), () => delete listeners[name])};
  let tree;
  await act(async () => {
    tree = create(<ScanRequest navigation={navigation} />);
  });
  const paste = tree.root.findAll(n => n.props.testID === 'scan-request-paste' && typeof n.type !== 'string')[0];
  act(() => {
    paste.props.onPress();
  });
  return {navigation, listeners, resolvePaste: text => act(async () => resolvePaste(text))};
}

describe('Scan QR sheet', () => {
  beforeEach(() => mockDispatch.mockClear());

  it('opens a pasted request while the sheet is open', async () => {
    const {navigation, resolvePaste} = await openWithPendingPaste();
    await resolvePaste(REQUEST);
    expect(navigation.goBack).toHaveBeenCalledTimes(1);
    expect(mockDispatch).toHaveBeenCalledTimes(1);
  });

  it('drops a pending paste when the sheet is swiped away', async () => {
    const {navigation, listeners, resolvePaste} = await openWithPendingPaste();
    // The system swipe down removes the screen: no X press, the screen is still mounted.
    await act(async () => listeners.beforeRemove());
    await resolvePaste(REQUEST);
    expect(mockDispatch).not.toHaveBeenCalled();
    expect(navigation.goBack).not.toHaveBeenCalled();
  });
});
