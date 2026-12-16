// A page one level down in a sheet (Android hardware Back) owns Back only while its route has focus:
// when another sheet covers it (a second request opened by a deeplink), Back is that sheet's.
/* eslint-disable global-require */
jest.mock('react-native-safe-area-context', () => ({useSafeAreaInsets: () => ({top: 0, bottom: 0, left: 0, right: 0})}));
jest.mock('../../components/Layout', () => ({BACK_SIZE: 44, BackButton: () => null, SheetConfirmButton: () => null}));

import React from 'react';
import {BackHandler} from 'react-native';
import {act, create} from 'react-test-renderer';
import {NavigationContext} from '@react-navigation/native';
import SheetScreen from '../SheetScreen';

const fakeNavigation = (focused = true) => {
  const listeners = {};
  const navigation = {
    isFocused: () => focused,
    addListener: (name, fn) => {
      listeners[name] = fn;
      return () => delete listeners[name];
    },
    setOptions: jest.fn(),
  };
  return {navigation, emit: name => listeners[name]?.()};
};

describe('Back of a second-level sheet page', () => {
  let handlers;
  let spy;
  beforeEach(() => {
    handlers = [];
    spy = jest.spyOn(BackHandler, 'addEventListener').mockImplementation((name, fn) => {
      handlers.push(fn);
      return {remove: () => handlers.splice(handlers.indexOf(fn), 1)};
    });
  });
  afterEach(() => spy.mockRestore());

  it('is registered only while the route has focus', async () => {
    const onBack = jest.fn();
    const {navigation, emit} = fakeNavigation(true);
    await act(async () => {
      create(
        <NavigationContext.Provider value={navigation}>
          <SheetScreen title="All fields" onClose={jest.fn()} onBack={onBack} testID="s" />
        </NavigationContext.Provider>,
      );
    });
    expect(handlers).toHaveLength(1);
    // Another sheet opens over this one: its Back is not ours.
    await act(async () => emit('blur'));
    expect(handlers).toHaveLength(0);
    await act(async () => emit('focus'));
    expect(handlers).toHaveLength(1);
    await act(async () => {
      expect(handlers[0]()).toBe(true);
    });
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it('is not registered at all when the route starts without focus', async () => {
    const {navigation} = fakeNavigation(false);
    await act(async () => {
      create(
        <NavigationContext.Provider value={navigation}>
          <SheetScreen title="All fields" onClose={jest.fn()} onBack={jest.fn()} testID="s" />
        </NavigationContext.Provider>,
      );
    });
    expect(handlers).toHaveLength(0);
  });

  it('works with no navigation context', async () => {
    await act(async () => {
      create(<SheetScreen title="All fields" onClose={jest.fn()} onBack={jest.fn()} testID="s" />);
    });
    expect(handlers).toHaveLength(1);
  });
});
