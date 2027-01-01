// The pages of Send and Convert on Android phones: where the keys are, Back with the open menu, and the little room
// next to a keyboard.
const mockAndroid = () => {
  const {Platform} = require('react-native');
  Platform.OS = 'android';
  Object.defineProperty(Platform, 'Version', {value: 36, configurable: true});
};
jest.mock('../engine', () => ({MODE: {SEND: 'send', CONVERT: 'convert'}}));
jest.mock('../icons', () => 'Icon');
jest.mock('@react-native-community/netinfo', () => ({addEventListener: () => () => {}}));
jest.mock('../../components/useConfirmUser', () => ({useConfirmUser: jest.fn()}));
jest.mock('../TransferContext', () => ({useTransfer: jest.fn()}));
jest.mock('../sheets', () => ({}));
jest.mock('../feeSheets', () => ({}));
jest.mock('../addressSheets', () => ({}));
jest.mock('../PartSheet', () => 'PartSheet');
jest.mock('../SendRecipient', () => ({wide: {}}));
jest.mock('../done', () => ({}));
jest.mock('../../components/nativeSheet', () => ({NATIVE_SHEET: false, NATIVE_SHEET_TOP: 0, SYSTEM_BAR: false}));
jest.mock('../../components/windowPan', () => ({holdNoWindowPan: () => () => {}}));
jest.mock('../../components/Layout', () => {
  const {Pressable} = require('react-native');
  return {BACK_LEFT_ANDROID: 20, BACK_SIZE: 40, useTopBarTop: () => 32, BackButton: () => null, TopIconButton: ({onPress, testID}) => <Pressable onPress={onPress} testID={testID} />};
});
jest.mock('react-native-safe-area-context', () => ({...jest.requireActual('react-native-safe-area-context'), useSafeAreaInsets: () => ({top: 24, bottom: 24, left: 0, right: 0})}));

import React from 'react';
import {act, create} from 'react-test-renderer';

mockAndroid();
const RN = require('react-native');
const {default: TransferPage, useCompact, useCramped, useTypingRoom} = require('../TransferPage');

const listeners = {};
const back = [];
const window = (width, height, fontScale = 1) => jest.spyOn(RN, 'useWindowDimensions').mockReturnValue({width, height, scale: 2, fontScale});
beforeEach(() => {
  back.length = 0;
  jest.spyOn(RN.Keyboard, 'addListener').mockImplementation((name, f) => {
    (listeners[name] = listeners[name] ?? new Set()).add(f);
    return {remove: () => listeners[name].delete(f)};
  });
  jest.spyOn(RN.BackHandler, 'addEventListener').mockImplementation((_, f) => {
    back.push(f);
    return {remove: () => back.splice(back.indexOf(f), 1)};
  });
});
afterEach(() => jest.restoreAllMocks());
const keyboard = height => act(() => [...listeners[height ? 'keyboardDidShow' : 'keyboardDidHide']].forEach(f => f({endCoordinates: {height}})));

it.each([
  ['412 x 923', [412, 923], {cramped: false, compact: false}],
  ['360 x 640: pinned, lower keys', [360, 640], {cramped: false, compact: true}],
  ['360 x 592, a window without the system bars', [360, 592], {cramped: false, compact: true}],
  ['360 x 640 with large text: the keys scroll', [360, 640, 1.3], {cramped: true, compact: false}],
  ['320 x 569: the keys scroll', [320, 569], {cramped: true, compact: false}],
])('%s', (_, size, expected) => {
  window(...size);
  let seen;
  const Probe = () => {
    seen = {cramped: useCramped(), compact: useCompact()};
    return null;
  };
  act(() => void create(<Probe />));
  expect(seen).toEqual(expected);
});

it('Back closes the open menu first; without it Back is the page', () => {
  window(412, 923);
  let tree;
  act(() => (tree = create(<TransferPage title="Amount" more={{icon: 'more', label: 'More options', items: [{label: 'Advanced form', onPress: () => {}}]}} testID="page" />)));
  const items = () => tree.root.findAll(n => n.props.testID === 'transfer-menu-item' && typeof n.type === 'string').length;
  expect(back).toHaveLength(0);
  act(() => tree.root.findAll(n => n.props.testID === 'page-more' && n.props.onPress)[0].props.onPress());
  expect(items()).toBe(1);
  let handled;
  act(() => (handled = back[0]()));
  expect(handled).toBe(true);
  expect(items()).toBe(0);
  expect(back).toHaveLength(0);
});

it('large text and a keyboard: the page gives its room to the field, and only then', () => {
  let typing;
  const Probe = () => {
    typing = useTypingRoom();
    return null;
  };
  window(320, 569, 2);
  act(() => void create(<Probe />));
  expect(typing).toBe(false);
  keyboard(260);
  expect(typing).toBe(true);
  keyboard(0);
  expect(typing).toBe(false);
  window(360, 640);
  act(() => void create(<Probe />));
  keyboard(260);
  expect(typing).toBe(false);
});

it('an amount on Review is not selectable, and keeps the sign of an estimate on the line of the number', () => {
  // Android scrolls a selectable text that shrinks (cut digits); a break after the sign can stop the shrinking.
  window(412, 923);
  const {Amount} = require('../Review');
  let tree;
  act(() => (tree = create(<Amount label="You receive" about amount="12345.12345678" ticker="Bridge.vETH" testID="amount" />)));
  const box = tree.root.findAll(n => n.props.testID === 'amount' && typeof n.type === 'string')[0];
  expect(box.props.accessibilityLabel).toBe('You receive about 12345.12345678 Bridge.vETH');
  const texts = box.findAll(n => n.type === 'Text').map(n => ({text: [].concat(n.props.children).join(''), selectable: n.props.selectable === true, fits: n.props.adjustsFontSizeToFit === true}));
  expect(texts).toEqual([
    {text: '≈\u00A012345.12345678', selectable: false, fits: true},
    {text: 'Bridge.vETH', selectable: false, fits: false},
  ]);
});
