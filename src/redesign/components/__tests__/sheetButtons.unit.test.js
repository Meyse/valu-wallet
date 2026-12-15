// In a sheet the filled button is blue, alone or in a pair (Max, 2026-12-15): the one button of a
// question sheet and of a full-height sheet footer is the accent button, unless the caller names its
// own variant. The system sheet (react-native-screens) is mocked as in sheetGrabber.unit.test.js.
/* eslint-disable global-require */
jest.mock('react-native-safe-area-context', () => ({useSafeAreaInsets: () => ({top: 0, bottom: 0, left: 0, right: 0})}));
jest.mock('react-native-screens', () => {
  const React = require('react');
  const {View} = require('react-native');
  return {
    ScreenStack: ({children}) => React.createElement(View, {testID: 'sheet-stack'}, children),
    ScreenStackItem: ({children, screenId, ...props}) => React.createElement(View, {...props, testID: `screen-${screenId}`}, children),
  };
});
jest.mock('react-native-reanimated', () => ({__esModule: true, default: {View: require('react-native').View}}));
jest.mock('react-native-gesture-handler', () => ({}));
// SheetScreen's top row; not part of this test.
jest.mock('../Layout', () => ({BACK_SIZE: 44, BackButton: () => null, SheetConfirmButton: () => null}));

import React from 'react';
import {act, create} from 'react-test-renderer';
import Sheet from '../Sheet';
import ValuButton from '../ValuButton';
import {SheetButton} from '../../credentials/SheetScreen';

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

const variantsOf = element => {
  let tree;
  act(() => {
    tree = create(element);
  });
  act(() => jest.runOnlyPendingTimers());
  act(() => jest.runOnlyPendingTimers());
  return tree.root.findAllByType(ValuButton).map(b => b.props.variant);
};

it('a question sheet: the lone button is blue; in a pair the second button is dark; a variant of the caller wins', () => {
  const sheet = buttons => <Sheet visible onClose={jest.fn()} title="Title" buttons={buttons} />;
  expect(variantsOf(sheet([{label: 'Done', onPress: jest.fn()}]))).toEqual(['accent']);
  expect(variantsOf(sheet([{label: 'Remove', variant: 'danger', onPress: jest.fn()}]))).toEqual(['danger']);
  expect(
    variantsOf(
      sheet([
        {label: 'Send', variant: 'accent', onPress: jest.fn()},
        {label: 'Cancel', onPress: jest.fn()},
      ]),
    ),
  ).toEqual(['accent', 'subtle']);
});

it('a full-height sheet footer: the lone button is blue, the second of a pair is dark', () => {
  expect(variantsOf(<SheetButton alone second label="Close" onPress={jest.fn()} />)).toEqual(['accent']);
  expect(variantsOf(<SheetButton second label="Decline" onPress={jest.fn()} />)).toEqual(['subtle']);
  expect(variantsOf(<SheetButton alone variant="danger" label="Remove" onPress={jest.fn()} />)).toEqual(['danger']);
});
