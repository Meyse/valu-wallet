// The appearance setting of the phone in tests (debug/setupJest.js): dark, the look the screen tests
// were written for. A test of the light set, or of a change while a screen is open, calls
// setColorScheme inside act(). Each test file starts dark (its own global).
const {useSyncExternalStore} = require('react');

const store = (global.mockColorScheme = global.mockColorScheme || {value: 'dark', subs: new Set()});

const setColorScheme = value => {
  store.value = value;
  store.subs.forEach(fn => fn());
};
const subscribe = fn => {
  store.subs.add(fn);
  return () => store.subs.delete(fn);
};
const useColorScheme = () => useSyncExternalStore(subscribe, () => store.value);

module.exports = {setColorScheme, useColorScheme, getColorScheme: () => store.value};
