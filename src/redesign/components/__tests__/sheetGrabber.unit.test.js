// The handle of a swiping sheet is the "Close" element for screen readers: its accessibility
// activation calls onClose. There is no touch handler on it.
import React from 'react';
import {Text} from 'react-native';
import {act, create} from 'react-test-renderer';
import {SheetFrame} from '../Sheet';

jest.mock('react-native-safe-area-context', () => ({useSafeAreaInsets: () => ({top: 0, bottom: 0, left: 0, right: 0})}));
jest.mock('@shopify/react-native-skia', () => ({Blur: () => null, Canvas: () => null, Image: () => null, makeImageFromView: jest.fn()}));
jest.mock('react-native-reanimated', () => {
  const {View} = require('react-native');
  const chain = () => new Proxy(function () {}, {get: () => chain(), apply: () => chain()});
  return {
    __esModule: true,
    default: {View},
    FadeIn: chain(),
    FadeOut: chain(),
    SlideInDown: chain(),
    SlideOutDown: chain(),
    runOnJS: fn => fn,
    useAnimatedStyle: fn => fn(),
    useSharedValue: value => ({value}),
    withSpring: v => v,
    withTiming: v => v,
  };
});
jest.mock('react-native-gesture-handler', () => {
  const {View} = require('react-native');
  const chain = () => new Proxy({}, {get: () => () => chain()});
  return {Gesture: {Pan: () => chain()}, GestureDetector: ({children}) => children, GestureHandlerRootView: View};
});
jest.mock('react-native-svg', () => ({__esModule: true, default: () => null, Defs: () => null, LinearGradient: () => null, Rect: () => null, Stop: () => null}));

it('closes through the accessibility activation of the handle', () => {
  const onClose = jest.fn();
  let tree;
  act(() => {
    tree = create(
      <SheetFrame visible grabber onClose={onClose}>
        <Text>Body</Text>
      </SheetFrame>,
    );
  });
  const grabber = tree.root.findByProps({testID: 'sheet-grabber'});
  expect(grabber.props.accessibilityLabel).toBe('Close');
  expect(grabber.props.onPress).toBeUndefined();
  act(() => grabber.props.onAccessibilityAction({nativeEvent: {actionName: 'activate'}}));
  expect(onClose).toHaveBeenCalledTimes(1);
});
