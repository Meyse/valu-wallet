// Manage profiles: a tap on the row of another profile switches through the same `switchTo` as
// "Select profile"; the open profile's row and the reorder control do not switch.
import React from 'react';
import {act, create} from 'react-test-renderer';

jest.mock('react-native-reanimated', () => {
  const React = require('react');
  const {View} = require('react-native');
  return {
    __esModule: true,
    default: {View},
    runOnJS: fn => fn,
    useSharedValue: value => React.useRef({value}).current,
    useAnimatedStyle: fn => fn(),
    withSpring: v => v,
  };
});
jest.mock('react-native-gesture-handler', () => {
  const {View} = require('react-native');
  const chain = new Proxy({}, {get: () => () => chain});
  return {Gesture: {Pan: () => chain}, GestureDetector: ({children}) => children, GestureHandlerRootView: View};
});
jest.mock('react-native-safe-area-context', () => ({useSafeAreaInsets: () => ({top: 0, bottom: 0, left: 0, right: 0})}));
jest.mock('react-redux', () => ({useDispatch: () => jest.fn()}));
jest.mock('../../../utils/asyncStore/authDataStorage', () => ({setAccountOrder: jest.fn(async order => order)}));
jest.mock('../../components/Layout', () => ({
  BACK_SIZE: 44,
  TopBar: () => null,
  HeaderButton: () => null,
  useTopBarTop: () => 0,
}));
const mockSwitchTo = jest.fn(async () => true);
const mockRows = ['Alice', 'Bob'].map(name => ({accountHash: `h-${name}`, name, initial: name[0], valuId: `${name}@`, open: name === 'Alice'}));
jest.mock('../AccountsContext', () => ({
  useAccounts: () => ({openAdd: jest.fn(), switchTo: mockSwitchTo}),
  useAccountRows: () => mockRows,
}));

const {setAccountOrder} = require('../../../utils/asyncStore/authDataStorage');
const ManageAccounts = require('../ManageAccounts').default;

const render = () => {
  let tree;
  act(() => {
    tree = create(<ManageAccounts navigation={{goBack: jest.fn()}} />);
  });
  return tree.root;
};
const press = (root, name) => root.findAll(n => n.props.testID === `manage-row-${name}-press`);

beforeEach(() => jest.clearAllMocks());

it('switches to another profile on a press of its row, not on the open profile', async () => {
  const root = render();
  const bob = press(root, 'Bob').find(n => n.props.onPress);
  expect(bob.props.accessibilityRole).toBe('button');
  expect(bob.props.accessibilityLabel).toBe('Bob, Bob@');
  await act(async () => bob.props.onPress());
  expect(mockSwitchTo).toHaveBeenCalledTimes(1);
  expect(mockSwitchTo).toHaveBeenCalledWith('h-Bob');

  const alice = press(root, 'Alice');
  expect(alice.some(n => n.props.onPress)).toBe(false);
  const selected = alice.find(n => n.props.accessibilityState);
  expect(selected.props.accessibilityState).toEqual({selected: true});
  expect(selected.props.accessibilityRole).toBeUndefined();
  expect(selected.props.accessibilityLabel).toBe('Alice, Alice@, open');
  expect(mockSwitchTo).toHaveBeenCalledTimes(1);
});

it('does not switch on the reorder control; the handle keeps its label', async () => {
  const root = render();
  const handle = root.find(n => n.props.testID === 'manage-handle-Bob' && n.props.accessibilityActions);
  expect(handle.props.accessibilityLabel).toBe('Reorder Bob');
  await act(async () => handle.props.onAccessibilityAction({nativeEvent: {actionName: 'decrement'}}));
  expect(setAccountOrder).toHaveBeenCalled();
  expect(mockSwitchTo).not.toHaveBeenCalled();
});
