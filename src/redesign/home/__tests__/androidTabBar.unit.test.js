// Android tab bar labels (accessibility rule 6): the labels are measured out of sight at the size they
// are shown at, and the size steps down until the widest label fits its tab. The selected label is
// SemiBold. (Android test, 200 % font, maximum display size: "Credential..".)
import React from 'react';
import {StyleSheet} from 'react-native';
import {act, create} from 'react-test-renderer';
import AndroidTabBar, {nextLabelSize} from '../AndroidTabBar';

jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true,
  default: () => ({width: 412, height: 923, scale: 3, fontScale: 2}),
}));
jest.mock('react-native-safe-area-context', () => ({useSafeAreaInsets: () => ({top: 0, bottom: 0, left: 0, right: 0})}));
jest.mock('../AndroidTabIcon', () => ({
  __esModule: true,
  default: () => null,
  usePillStyle: () => ({}),
  usePopStyle: () => ({}),
  useTabMotion: () => ({}),
}));
jest.mock('../../accounts/AccountUi', () => ({
  AccountTile: () => null,
  ProfileIcon: () => null,
  ProfilePhoto: () => null,
  useShownProfile: () => ({name: 'Main'}),
}));
jest.mock('../../accounts/AccountsContext', () => ({useAccounts: () => null}));
jest.mock('react-native-reanimated', () => {
  const {View} = require('react-native');
  return {__esModule: true, default: {View}};
});

const names = ['Home', 'Money', 'Credentials', 'Scan', 'Account'];
const state = {index: 2, routes: names.map(name => ({key: name, name}))};
const descriptors = Object.fromEntries(names.map(name => [name, {options: {tabBarLabel: name}}]));

const render = () => {
  let r;
  act(() => {
    r = create(<AndroidTabBar state={state} descriptors={descriptors} navigation={{emit: () => ({}), navigate: () => {}}} />);
  });
  return r;
};
const measureView = r => r.root.findByProps({pointerEvents: 'none'});
const measured = r => measureView(r).findAll(n => n.props.fixedLines && n.props.children === 'Credentials')[0];
const sizeOf = node => StyleSheet.flatten(node.props.style).fontSize;

describe('AndroidTabBar label size', () => {
  it('measures the labels in the style they are shown in (SemiBold, same size)', () => {
    const r = render();
    const shown = [measured(r), r.root.findAll(n => n.props.fixedLines && n.props.children === 'Credentials').pop()];
    const flat = shown.map(n => StyleSheet.flatten(n.props.style));
    expect(new Set(flat.map(s => s.fontFamily)).size).toBe(1);
    expect(new Set(flat.map(s => s.fontSize)).size).toBe(1);
  });

  it('steps the size down while the widest label is wider than its tab, then stops', () => {
    const r = render();
    const start = sizeOf(measured(r));
    // The tab is 412 / 5 - 8 = 74.4 wide; the label measures 90 at the start size.
    act(() => measureView(r).props.onLayout({nativeEvent: {layout: {width: 98}}}));
    const next = sizeOf(measured(r));
    expect(next).toBeLessThan(start);
    // At the new size the label fits: no further step.
    act(() => measureView(r).props.onLayout({nativeEvent: {layout: {width: 80}}}));
    expect(sizeOf(measured(r))).toBe(next);
    // Every label shown has that size.
    const shown = r.root.findAll(n => n.props.fixedLines && typeof n.props.children === 'string').map(n => sizeOf(n));
    expect(new Set(shown)).toEqual(new Set([next]));
  });

  it('nextLabelSize: unchanged when it fits, at least one step down when it does not', () => {
    expect(nextLabelSize(12, 70, 74)).toBe(12);
    expect(nextLabelSize(12, 74.1, 74)).toBeLessThanOrEqual(11.75);
    expect(nextLabelSize(12, 120, 60)).toBe(6);
  });
});
