// Rule 12 (.claude/skills/accessibility/SKILL.md): Manage profiles changes the order without a drag,
// with a visible "Move up" / "Move down" button on each row in the reorder state ("Reorder" in the
// top bar, out with "Done"). The drag and the handle's screen reader actions stay in both states.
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
// The drag itself needs a device; here the handle is a plain view.
jest.mock('react-native-gesture-handler', () => {
  const {View} = require('react-native');
  const chain = new Proxy({}, {get: () => () => chain});
  return {Gesture: {Pan: () => chain}, GestureDetector: ({children}) => children, GestureHandlerRootView: View};
});
jest.mock('react-native-safe-area-context', () => ({useSafeAreaInsets: () => ({top: 0, bottom: 0, left: 0, right: 0})}));
jest.mock('react-redux', () => ({useDispatch: () => jest.fn()}));
jest.mock('../../../utils/asyncStore/authDataStorage', () => ({setAccountOrder: jest.fn(async order => order)}));
jest.mock('../../components/Layout', () => {
  const {Pressable} = require('react-native');
  return {
    BACK_SIZE: 44,
    TopBar: ({right}) => right ?? null,
    HeaderButton: ({label, onPress, testID}) => (
      <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} testID={testID} />
    ),
    useTopBarTop: () => 0,
  };
});
const mockRows = ['Alice', 'Bob', 'Carol'].map(name => ({accountHash: `h-${name}`, name, initial: name[0], line: `${name}@`}));
jest.mock('../AccountsContext', () => ({useAccounts: () => ({openAdd: jest.fn()}), useAccountRows: () => mockRows}));

const {setAccountOrder} = require('../../../utils/asyncStore/authDataStorage');
const ManageAccounts = require('../ManageAccounts').default;

const render = () => {
  let tree;
  act(() => {
    tree = create(<ManageAccounts navigation={{goBack: jest.fn()}} />);
  });
  return tree.root;
};
const moveButtons = root => root.findAll(n => typeof n.props.testID === 'string' && /^manage-(up|down)-/.test(n.props.testID));
const reorder = root => act(() => button(root, 'Reorder').props.onPress());
const button = (root, label) => root.find(n => n.props.accessibilityLabel === label && n.props.accessibilityRole === 'button' && typeof n.type !== 'string' && n.props.onPress !== undefined);

it('shows the move buttons only in the reorder state; the handle keeps its actions', () => {
  const root = render();
  expect(moveButtons(root)).toHaveLength(0);
  const handle = root.find(n => n.props.testID === 'manage-handle-Alice' && n.props.accessibilityActions);
  expect(handle.props.accessibilityActions.map(a => a.label)).toEqual(['Move down', 'Move up']);
  reorder(root);
  expect(moveButtons(root).length).toBeGreaterThan(0);
  act(() => button(root, 'Done').props.onPress());
  expect(moveButtons(root)).toHaveLength(0);
});

it('moves a row by the handle action outside the reorder state', async () => {
  const root = render();
  const handle = root.find(n => n.props.testID === 'manage-handle-Bob' && n.props.onAccessibilityAction);
  await act(async () => handle.props.onAccessibilityAction({nativeEvent: {actionName: 'decrement'}}));
  expect(setAccountOrder).toHaveBeenLastCalledWith(['h-Bob', 'h-Alice', 'h-Carol']);
});

it('names each move button for the screen reader and turns off the first up and the last down', () => {
  const root = render();
  reorder(root);
  const up = name => root.find(n => n.props.testID === `manage-up-${name}` && n.props.accessibilityState);
  const down = name => root.find(n => n.props.testID === `manage-down-${name}` && n.props.accessibilityState);
  expect(up('Alice').props.accessibilityLabel).toBe('Move Alice up');
  expect(up('Alice').props.accessibilityState).toEqual({disabled: true});
  expect(down('Carol').props.accessibilityState).toEqual({disabled: true});
  expect(down('Alice').props.accessibilityState).toEqual({disabled: false});
});

it('stores the new order after "Move down" and after "Move up"', async () => {
  const root = render();
  reorder(root);
  await act(async () => button(root, 'Move Alice down').props.onPress());
  expect(setAccountOrder).toHaveBeenLastCalledWith(['h-Bob', 'h-Alice', 'h-Carol']);
  await act(async () => button(root, 'Move Carol up').props.onPress());
  expect(setAccountOrder).toHaveBeenLastCalledWith(['h-Bob', 'h-Carol', 'h-Alice']);
});

it('announces the new place of the row after a move', async () => {
  const {AccessibilityInfo} = require('react-native');
  const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
  const root = render();
  reorder(root);
  await act(async () => button(root, 'Move Alice down').props.onPress());
  expect(announce).toHaveBeenLastCalledWith('Alice moved to position 2 of 3');
  announce.mockRestore();
});

it('announces that the order was not saved when the save fails', async () => {
  const {AccessibilityInfo} = require('react-native');
  const {setAccountOrder} = require('../../../utils/asyncStore/authDataStorage');
  const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
  setAccountOrder.mockImplementationOnce(async () => {
    throw new Error('disk');
  });
  const root = render();
  reorder(root);
  await act(async () => button(root, 'Move Alice down').props.onPress());
  expect(announce).toHaveBeenLastCalledWith('The order was not saved. Try again.');
  expect(announce).not.toHaveBeenCalledWith('Alice moved to position 2 of 3');
  announce.mockRestore();
});
