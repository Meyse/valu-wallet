// The Appearance setting: the page shows the choice the phone keeps, and a tap gives the new choice
// to the native module, which keeps it and changes the style of the app.
import React from 'react';
import {NativeModules} from 'react-native';
import {act, create} from 'react-test-renderer';

jest.mock('../../components/Layout', () => ({BACK_SIZE: 44, TopBar: () => null, useTopBarTop: () => 40}));
jest.mock('react-native-safe-area-context', () => ({useSafeAreaInsets: () => ({top: 0, bottom: 0, left: 0, right: 0})}));

const open = stored => {
  const setMode = jest.fn();
  NativeModules.ValuAppearance = {getConstants: () => ({mode: stored}), setMode};
  let Screen;
  jest.isolateModules(() => {
    // One React for the test renderer and the screen.
    jest.doMock('react', () => React);
    Screen = require('../AppearanceScreen').default;
  });
  let tree;
  act(() => {
    tree = create(<Screen navigation={{goBack: jest.fn()}} />);
  });
  const row = mode => tree.root.findAll(n => n.props.testID === `appearance-${mode}` && n.props.onPress)[0];
  const checked = () => ['system', 'light', 'dark'].filter(mode => row(mode).props.accessibilityState.checked);
  return {setMode, row, checked};
};

afterEach(() => {
  delete NativeModules.ValuAppearance;
});

it('follows the phone when nothing was chosen', () => {
  expect(open('system').checked()).toEqual(['system']);
});

it('shows the choice kept from an earlier start', () => {
  expect(open('dark').checked()).toEqual(['dark']);
});

it('a tap keeps the new choice and marks it', () => {
  const {row, checked, setMode} = open('system');
  act(() => row('light').props.onPress());
  expect(setMode).toHaveBeenCalledWith('light');
  expect(checked()).toEqual(['light']);
  act(() => row('system').props.onPress());
  expect(setMode).toHaveBeenLastCalledWith('system');
  expect(checked()).toEqual(['system']);
});
