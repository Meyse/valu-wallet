/* eslint-env jest */
// For tests only (no app file imports it): the pages of Send and Convert on the small chain of engine/testKit.js.
// The pages, the engine and the signing are real; the navigators, the sheet chrome, the camera and the native
// parts are plain. The mocks are at the top of __tests__/screens.unit.test.js.
import React, {useMemo, useRef, useState} from 'react';
import {View} from 'react-native';
import {act, create} from 'react-test-renderer';
import {Provider} from 'react-redux';

export const nav = {removeStopped: false, closed: 0, current: null};

// A stack that shows its top page.
export const mockStack = () => {
  const Screen = () => null;
  const Navigator = ({children, initialRouteName}) => {
    const {NavigationContext} = require('@react-navigation/native');
    const pages = Object.fromEntries(React.Children.toArray(children).map(c => [c.props.name, c.props.component]));
    const [routes, setRoutes] = useState([{key: 'first', name: initialRouteName ?? Object.keys(pages)[0]}]);
    const now = useRef(routes);
    now.current = routes;
    const next = useRef(1);
    const change = list => {
      now.current = list;
      setRoutes(list);
    };
    // The pages under the top one stay mounted, as in the app.
    const forKey = useMemo(() => new Map(), []);
    const navigationOf = key => {
      if (!forKey.has(key)) {
        forKey.set(key, {
          navigate: name => {
            const at = now.current.findIndex(r => r.name === name);
            change(at >= 0 ? now.current.slice(0, at + 1) : [...now.current, {key: `page-${next.current++}`, name}]);
          },
          goBack: () => {
            if (!nav.removeStopped && now.current.length > 1) change(now.current.slice(0, -1));
          },
          reset: ({routes: list}) => change(list.map(r => ({...r, key: `page-${next.current++}`}))),
          isFocused: () => now.current[now.current.length - 1].key === key,
          getState: () => ({index: now.current.findIndex(r => r.key === key), routes: now.current}),
          addListener: () => () => {},
          setOptions: () => {},
        });
      }
      return forKey.get(key);
    };
    nav.current = routes[routes.length - 1].name;
    return routes.map((r, i) => {
      const Page = pages[r.name];
      return (
        <NavigationContext.Provider key={r.key} value={navigationOf(r.key)}>
          <View testID={i === routes.length - 1 ? 'top-page' : 'under-page'} style={i === routes.length - 1 ? {flex: 1} : {display: 'none'}}>
            <Page navigation={navigationOf(r.key)} route={r} />
          </View>
        </NavigationContext.Provider>
      );
    });
  };
  return {Navigator, Screen};
};

export const settle = async (ms = 0) => {
  await act(async () => {
    await jest.advanceTimersByTimeAsync(ms);
  });
  for (let i = 0; i < 12; i += 1) {
    await act(async () => {
      await jest.advanceTimersByTimeAsync(0);
    });
  }
};

export async function open(entry) {
  const {default: TransferSheet} = require('./TransferSheet');
  const {openTransfer} = require('./openTransfer');
  const {default: store} = require('../../store');
  let params;
  openTransfer({navigate: (name, p) => (params = p)}, entry);
  Object.assign(nav, {removeStopped: false, closed: 0, current: null});
  const navigation = {goBack: () => (nav.closed += 1), addListener: () => () => {}, setOptions: () => {}};
  let tree;
  await act(async () => {
    tree = create(
      <Provider store={store}>
        <TransferSheet navigation={navigation} route={{params}} />
      </Provider>,
    );
  });
  await settle(500);
  return screen(tree);
}

export const screen = tree => {
  const top = () => tree.root.findAll(n => n.props.testID === 'top-page' && typeof n.type === 'string')[0] ?? tree.root;
  const find = id => top().findAll(n => n.props.testID === id && typeof n.type !== 'string')[0] ?? null;
  const pressable = id => top().findAll(n => n.props.testID === id && typeof n.props.onPress === 'function')[0] ?? null;
  const textOf = node => (typeof node === 'string' ? node : node.children.map(textOf).join(''));
  const api = {
    tree,
    has: id => find(id) != null,
    text: id => {
      const node = id ? find(id) : top();
      return node ? node.findAll(n => n.type === 'Text').map(textOf).join(' | ') : null;
    },
    off: id => find(id)?.props.disabled === true || pressable(id) == null,
    press: async id => {
      const node = pressable(id);
      if (!node) throw new Error(`Nothing to press: ${id}. Page: ${nav.current}. ${api.text()}`);
      await act(async () => {
        node.props.onPress();
      });
      await settle();
    },
    type: async (id, value) => {
      const node = top().findAll(n => n.props.testID === id && typeof n.props.onChangeText === 'function')[0];
      await act(async () => {
        node.props.onChangeText(value);
      });
      await settle(1200);
    },
    keys: async text => {
      for (const c of text) await api.press(`key-${c === '.' ? 'decimal' : c}`);
      await settle(800);
    },
    close: () => act(() => tree.unmount()),
  };
  return api;
};
