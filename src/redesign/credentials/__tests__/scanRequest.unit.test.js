// Scan QR sheet: leaving it ends the visit, so a paste that resolves later opens no request. On iOS
// the sheet also closes by the system swipe down, which removes the screen (beforeRemove) without X.
import React from 'react';
import {Clipboard} from 'react-native';
import {act, create} from 'react-test-renderer';

const mockDispatch = jest.fn();
jest.mock('react-redux', () => ({useDispatch: () => mockDispatch, useStore: () => ({getState: () => ({})})}));
const mockRead = jest.fn();
const mockOpen = jest.fn();
jest.mock('../../transfer/scanPayment', () => ({readPayment: (...a) => mockRead(...a), addScannedCoin: jest.fn()}));
jest.mock('../../transfer/openTransfer', () => ({openTransfer: (...a) => mockOpen(...a)}));
jest.mock('../../components/Sheet', () => {
  const {View} = require('react-native');
  return {__esModule: true, default: ({visible, title, body, testID}) => (visible ? <View testID={testID} title={title} body={body} /> : null)};
});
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
  return {tree, navigation, listeners, resolvePaste: text => act(async () => resolvePaste(text))};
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

  it('a payment opens Send in place of the scanner; any other code says why it cannot be used', async () => {
    const entry = {request: {address: 'R1'}};
    mockRead.mockReturnValue({entry});
    const {navigation, resolvePaste} = await openWithPendingPaste();
    await resolvePaste('R1');
    expect(mockOpen).toHaveBeenCalledWith(navigation, entry, {replace: true});
    expect(mockDispatch).not.toHaveBeenCalled();

    mockOpen.mockClear();
    mockRead.mockReturnValue({title: 'No coin for this address', message: 'This address is for coins you don’t hold.'});
    const second = await openWithPendingPaste();
    await second.resolvePaste('0x1');
    expect(mockOpen).not.toHaveBeenCalled();
    expect(second.tree.root.findByProps({testID: 'scan-problem', visible: true}).props.title).toBe('No coin for this address');
  });
});
