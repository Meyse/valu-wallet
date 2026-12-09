// QA 2026-12-08, D1: Add account > "Create a new wallet" closed itself. The first focus of Welcome
// arrives after its mount effects (the parent navigator sends it), so it found the return marker
// that start('create') had just set and left Add account. These tests use the real navigation core
// and a Welcome stand-in with the same effect order as Welcome.js (return listener, then start).
import React, {useEffect} from 'react';
import {act, create} from 'react-test-renderer';
import {
  BaseNavigationContainer,
  StackRouter,
  createNavigationContainerRef,
  createNavigatorFactory,
  useNavigationBuilder,
} from '@react-navigation/core';
import {returnAction, useReturnFocus} from '../returnFocus';

function MiniStack({children, initialRouteName}) {
  const {state, descriptors, NavigationContent} = useNavigationBuilder(StackRouter, {children, initialRouteName});
  // As a stack: every route in the state stays mounted.
  return (
    <NavigationContent>
      {state.routes.map(route => (
        <React.Fragment key={route.key}>{descriptors[route.key].render()}</React.Fragment>
      ))}
    </NavigationContent>
  );
}
const Outer = createNavigatorFactory(MiniStack)();
const Inner = createNavigatorFactory(MiniStack)();

const setup = ({add, path}) => {
  const events = [];
  const marker = {current: null};
  function Welcome({navigation}) {
    useReturnFocus(navigation, () => {
      const action = returnAction({add, which: marker.current});
      if (!action) return;
      marker.current = null;
      events.push(action);
    });
    // Welcome.js: start(path) at once in Add account.
    useEffect(() => {
      if (!add) return;
      if (path === 'create') {
        marker.current = 'choose';
        navigation.navigate('Name');
      }
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);
    return null;
  }
  function Name() {
    useEffect(() => {
      events.push('name');
    }, []);
    return null;
  }
  const Onboarding = () => (
    <Inner.Navigator>
      <Inner.Screen name="Welcome" component={Welcome} />
      <Inner.Screen name="Name" component={Name} />
    </Inner.Navigator>
  );
  const Tabs = () => null;
  const ref = createNavigationContainerRef();
  let renderer;
  act(() => {
    renderer = create(
      <BaseNavigationContainer ref={ref}>
        <Outer.Navigator initialRouteName={add ? 'Tabs' : 'Onboarding'}>
          <Outer.Screen name="Tabs" component={Tabs} />
          <Outer.Screen name="Onboarding" component={Onboarding} />
        </Outer.Navigator>
      </BaseNavigationContainer>,
    );
  });
  return {events, marker, ref, unmount: () => act(() => renderer.unmount())};
};

describe('Welcome return focus', () => {
  it('Add account, create: the name step shows and Add account stays open', () => {
    const {events, ref, unmount} = setup({add: true, path: 'create'});
    act(() => ref.navigate('Onboarding'));
    expect(events).toEqual(['name']);
    expect(ref.getCurrentRoute().name).toBe('Name');
    unmount();
  });

  it('Add account, create: Back from the name step leaves Add account', () => {
    const {events, ref, unmount} = setup({add: true, path: 'create'});
    act(() => ref.navigate('Onboarding'));
    act(() => ref.goBack());
    expect(events).toEqual(['name', 'exit']);
    unmount();
  });

  it('first-time onboarding: the first focus does nothing, Back from the name step shows V10 again', () => {
    const {events, marker, ref, unmount} = setup({add: false});
    expect(events).toEqual([]);
    marker.current = 'choose';
    act(() => ref.navigate('Name'));
    act(() => ref.goBack());
    expect(events).toEqual(['name', 'choose']);
    unmount();
  });

  it('returnAction', () => {
    expect(returnAction({add: true, which: 'choose'})).toBe('exit');
    expect(returnAction({add: true, which: 'ways'})).toBe('ways');
    expect(returnAction({add: false, which: 'choose'})).toBe('choose');
    expect(returnAction({add: false, which: null})).toBe(null);
    // Back from the password step of a backup picked on "Choose a backup": the list again.
    expect(returnAction({add: true, which: 'backups'})).toBe('backups');
    expect(returnAction({add: false, which: 'backups'})).toBe('backups');
  });
});
