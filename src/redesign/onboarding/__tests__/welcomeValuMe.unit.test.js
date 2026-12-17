// Welcome to ValuMe (Max 2026-12-17): the label under the icon is the full Valu ID of the claim
// (<name>_<4 digits>.valuid@, as Home's Valu ID row shows it) in the place of the profile name. With
// no ID (the user skipped the step, or the claim was refused or failed) it is the profile name.
// Never both. The ID has its own screen reader label; it is not cut at large text.
import React from 'react';
import {act, create} from 'react-test-renderer';

const mockState = {
  authentication: {
    activeAccount: {id: 'Profile 1', accountHash: 'ab12cd34ef56'},
    accounts: [{id: 'Profile 1', accountHash: 'ab12cd34ef56'}],
  },
};
jest.mock('react-redux', () => ({useSelector: fn => fn(mockState), useStore: () => ({getState: () => mockState})}));
jest.mock('react-native-safe-area-context', () => ({useSafeAreaInsets: () => ({top: 0, bottom: 0})}));
jest.mock('react-native-svg', () => {
  const {View} = require('react-native');
  const Stub = ({children}) => <View>{children}</View>;
  return {__esModule: true, default: Stub, ClipPath: Stub, Defs: Stub, G: Stub, Path: Stub};
});
jest.mock('../../components/Layout', () => {
  const {View, Text} = require('react-native');
  return {
    FadeView: ({children}) => <View>{children}</View>,
    ErrorText: ({children}) => (children ? <Text testID="error-text">{children}</Text> : null),
    useBottomGap: () => 0,
    useColumnWidth: () => 360,
    useTopBarTop: () => 0,
  };
});
jest.mock('../../accounts/AccountUi', () => {
  const {profileShown} = jest.requireActual('../../accounts/accountList');
  const {useProfileLook} = jest.requireActual('../../state/profileLook');
  return {
    ProfileIcon: () => null,
    GradientOutline: () => null,
    ProfilePhoto: () => null,
    useShownProfile: () => profileShown(mockState.authentication.activeAccount, useProfileLook('ab12cd34ef56')),
  };
});
let mockShort = false;
// Standard text size in the layout tests (the test renderer's window says large text).
let mockStacked = null;
jest.mock('../../components/Text', () => {
  const actual = jest.requireActual('../../components/Text');
  return {...actual, useStacked: () => (mockStacked == null ? actual.useStacked() : mockStacked)};
});
jest.mock('../../components/shortScreen', () => ({...jest.requireActual('../../components/shortScreen'), isShortScreen: () => mockShort}));
jest.mock('../../state/valuIdClaim', () => ({useValuIdRecheck: () => {}}));
jest.mock('../../state/redesignState', () => ({setHoldOnboarding: jest.fn()}));
jest.mock('../OnboardingContext', () => ({useOnboarding: () => ({reset: jest.fn()})}));

import WelcomeValuMe from '../screens/WelcomeValuMe';
import {resetProfileLookCache, writeValuId} from '../../state/profileLook';

const HASH = 'ab12cd34ef56';
const FQN = 'bob_stones_4821.valuid@';
const navigation = {navigate: jest.fn(), addListener: () => () => {}, isFocused: () => true};
const flat = c => (Array.isArray(c) ? c.map(flat).join('') : typeof c === 'string' ? c : c?.props ? flat(c.props.children) : '');
const byId = (tree, id) => tree.root.findAll(n => n.props.testID === id && typeof n.type === 'string')[0];
const plain = node => flat(node.props.children).replace(/\u200B/g, '');

let tree;
const mount = async () => {
  await act(async () => {
    tree = create(<WelcomeValuMe navigation={navigation} />);
  });
  await act(async () => {});
  return tree;
};

describe('Welcome to ValuMe: the ID or the profile name', () => {
  beforeEach(async () => {
    await require('@react-native-async-storage/async-storage').clear();
    resetProfileLookCache();
  });
  afterEach(() => tree && act(() => tree.unmount()));

  it('a claim (registering): the full ID in the place of the name, with its own label', async () => {
    await writeValuId(HASH, {fqn: FQN, label: 'bob_stones_4821', identityAddress: 'iX', network: 'VRSCTEST', status: 'registering'});
    tree = await mount();
    expect(plain(byId(tree, 'welcome-done-id'))).toBe(FQN);
    expect(byId(tree, 'welcome-done-id').props.accessibilityLabel).toBe(`Valu ID ${FQN}`);
    expect(tree.root.findAll(n => n.props.testID === 'welcome-done-name')).toHaveLength(0);
    // Not cut at large text: the ID's text has no line limit.
    const text = tree.root.findAll(n => n.type === 'Text' && plain(n) === FQN);
    expect(text).toHaveLength(1);
    expect(text[0].props.numberOfLines).toBeUndefined();
  });

  it('skipped (no ID record): the profile name, no ID', async () => {
    tree = await mount();
    expect(flat(byId(tree, 'welcome-done-name').props.children)).toBe('Profile 1');
    expect(tree.root.findAll(n => n.props.testID === 'welcome-done-id')).toHaveLength(0);
  });

  it.each([
    ['refused', {status: 'refused', refusal: 'taken'}],
    ['failed', {status: 'failed'}],
  ])('a %s claim: the profile name, no ID', async (_n, extra) => {
    await writeValuId(HASH, {fqn: FQN, label: 'bob_stones_4821', identityAddress: 'iX', network: 'VRSCTEST', ...extra});
    tree = await mount();
    expect(flat(byId(tree, 'welcome-done-name').props.children)).toBe('Profile 1');
    expect(tree.root.findAll(n => n.props.testID === 'welcome-done-id')).toHaveLength(0);
  });

  it('the body says another profile can be added, not another ID (one Valu ID per profile)', async () => {
    tree = await mount();
    const texts = tree.root.findAll(n => n.type === 'Text').map(n => plain(n));
    expect(texts).toContain('Welcome to ValuMe, the home of your digital identity and self sovereignty.');
    expect(texts).toContain('You can add another profile at any time.');
    expect(texts.some(t => /new ID/.test(t))).toBe(false);
  });

  // A short phone (360 x 640, 2026-12-18): the error text and "Choose another Valu ID" cut the last
  // body line under the pinned buttons. In the error state the content scrolls with the buttons at
  // its end, and the hexagon box grows around the card (no fixed height around text).
  it('a refused claim on a short phone: the buttons end the scrolling content, the frame holds the card', async () => {
    mockShort = true;
    mockStacked = false;
    try {
      await writeValuId(HASH, {fqn: FQN, label: 'bob_stones_4821', identityAddress: 'iX', network: 'VRSCTEST', status: 'refused', refusal: 'failed'});
      tree = await mount();
      expect(tree.root.findAll(n => typeof n.type === 'string' && n.props.testID === 'error-text')).toHaveLength(1);
      const inline = byId(tree, 'welcome-done-buttons-inline');
      expect(inline).toBeTruthy();
      expect(tree.root.findAll(n => typeof n.type === 'string' && n.props.testID === 'welcome-done-buttons-pinned')).toHaveLength(0);
      // The buttons are inside the scroll view, after the body text.
      const scroll = tree.root.findAll(n => n.type === 'RCTScrollView')[0];
      expect(scroll.findAll(n => typeof n.type === 'string' && n.props.testID === 'welcome-done-buttons-inline')).toHaveLength(1);
      expect(inline.findAll(n => n.props.testID === 'welcome-done-start').length).toBeGreaterThan(0);
      expect(inline.findAll(n => n.props.testID === 'welcome-done-other-id').length).toBeGreaterThan(0);
      // The hexagon box takes its height from the card (hexFrameFor), not the fixed scaled one.
      const card = byId(tree, 'welcome-done-hexagon').findAll(n => typeof n.type === 'string' && typeof n.props.onLayout === 'function')[0];
      await act(async () => card.props.onLayout({nativeEvent: {layout: {height: 400}}}));
      const box = Object.assign({}, ...[byId(tree, 'welcome-done-hexagon').props.style].flat(Infinity).filter(Boolean));
      expect(box.height).toBeGreaterThan(400);
    } finally {
      mockShort = false;
      mockStacked = null;
    }
  });

  it('not refused on a short phone, or refused on a tall one: the buttons stay pinned', async () => {
    mockShort = true;
    mockStacked = false;
    try {
      await writeValuId(HASH, {fqn: FQN, label: 'bob_stones_4821', identityAddress: 'iX', network: 'VRSCTEST', status: 'registering'});
      tree = await mount();
      expect(byId(tree, 'welcome-done-buttons-pinned')).toBeTruthy();
    } finally {
      mockShort = false;
    }
    act(() => tree.unmount());
    await writeValuId(HASH, {fqn: FQN, label: 'bob_stones_4821', identityAddress: 'iX', network: 'VRSCTEST', status: 'refused', refusal: 'failed'});
    tree = await mount();
    expect(byId(tree, 'welcome-done-buttons-pinned')).toBeTruthy();
    mockStacked = null;
  });
});
