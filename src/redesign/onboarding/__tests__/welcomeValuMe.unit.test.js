// Welcome to Valu Wallet (Max 2026-12-17): the label under the icon is the full Valu ID of the claim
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
    // The shared bottom action area (Layout.js useBottomActions): a distinct pad shows the footer uses
    // it; 38 with a text button counted in it (bottomActions.js), 32 for a filled button alone.
    useBottomActions: () => {
      const {useCallback, useState} = require('react');
      const [links, setLinks] = useState(0);
      const register = useCallback(() => {
        setLinks(n => n + 1);
        return () => setLinks(n => n - 1);
      }, []);
      return {pad: links > 0 ? 38 : 32, register};
    },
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

describe('Welcome to Valu Wallet: the ID or the profile name', () => {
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
    expect(texts).toContain('Welcome to Valu Wallet, the home of your digital identity and self sovereignty.');
    expect(texts).toContain('You can add another profile at any time.');
    expect(texts.some(t => /new ID/.test(t))).toBe(false);
  });

  // Android QA 360 x 640, 2026-12-18: the gesture bar lay over "Get started" and the error text
  // touched the hexagon's lower outline. The error state uses the step's bottom action area.
  describe.each([
    ['a short phone', true, false],
    ['a tall phone', false, false],
    ['large text', false, true],
  ])('a refused claim, %s', (_n, short, stacked) => {
    beforeEach(() => {
      mockShort = short;
      mockStacked = stacked;
    });
    afterEach(() => {
      mockShort = false;
      mockStacked = null;
    });

    it('both buttons are in the pinned bottom action area (inset and room of the text button), outside the scroll area', async () => {
      await writeValuId(HASH, {fqn: FQN, label: 'bob_stones_4821', identityAddress: 'iX', network: 'VRSCTEST', status: 'refused', refusal: 'failed'});
      tree = await mount();
      expect(tree.root.findAll(n => typeof n.type === 'string' && n.props.testID === 'error-text')).toHaveLength(1);
      const pinned = byId(tree, 'welcome-done-buttons-pinned');
      expect(pinned).toBeTruthy();
      const style = Object.assign({}, ...[pinned.props.style].flat(Infinity).filter(Boolean));
      expect(style.paddingBottom).toBe(38);
      expect(pinned.findAll(n => n.props.testID === 'welcome-done-start').length).toBeGreaterThan(0);
      expect(pinned.findAll(n => n.props.testID === 'welcome-done-other-id').length).toBeGreaterThan(0);
      expect(tree.root.findAll(n => typeof n.type === 'string' && n.props.testID === 'welcome-done-buttons-inline')).toHaveLength(0);
      // The content (hexagon, error text, body) scrolls above it; the buttons are not in it.
      const scroll = tree.root.findAll(n => n.type === 'RCTScrollView')[0];
      expect(scroll.findAll(n => n.props.testID === 'welcome-done-start')).toHaveLength(0);
      expect(scroll.findAll(n => n.props.testID === 'error-text').length).toBeGreaterThan(0);
    });

    it('"Get started" pressed: the text button goes, its row stays counted, so the filled button does not move', async () => {
      await writeValuId(HASH, {fqn: FQN, label: 'bob_stones_4821', identityAddress: 'iX', network: 'VRSCTEST', status: 'refused', refusal: 'failed'});
      tree = await mount();
      const start = tree.root.findAll(n => n.props.testID === 'welcome-done-start' && typeof n.props.onPress === 'function')[0];
      await act(async () => start.props.onPress());
      const pinned = byId(tree, 'welcome-done-buttons-pinned');
      const style = Object.assign({}, ...[pinned.props.style].flat(Infinity).filter(Boolean));
      expect(style.paddingBottom).toBe(38);
      expect(pinned.findAll(n => n.props.testID === 'welcome-done-other-id')).toHaveLength(0);
      expect(pinned.findAll(n => n.props.testID === 'welcome-done-link-room').length).toBeGreaterThan(0);
    });

    it('the hexagon frame grows around the card with room for the error text at the bottom', async () => {
      await writeValuId(HASH, {fqn: FQN, label: 'bob_stones_4821', identityAddress: 'iX', network: 'VRSCTEST', status: 'refused', refusal: 'failed'});
      tree = await mount();
      const card = byId(tree, 'welcome-done-hexagon').findAll(n => typeof n.type === 'string' && typeof n.props.onLayout === 'function')[0];
      await act(async () => card.props.onLayout({nativeEvent: {layout: {height: 300}}}));
      const box = Object.assign({}, ...[byId(tree, 'welcome-done-hexagon').props.style].flat(Infinity).filter(Boolean));
      expect(box.height).toBe(300 + box.paddingTop + box.paddingBottom);
      expect(box.paddingBottom).toBeGreaterThan(box.paddingTop);
    });
  });

  it('large text without an error keeps the buttons at the end of the scrolling content', async () => {
    mockShort = false;
    mockStacked = true;
    try {
      await writeValuId(HASH, {fqn: FQN, label: 'bob_stones_4821', identityAddress: 'iX', network: 'VRSCTEST', status: 'registering'});
      tree = await mount();
      const scroll = tree.root.findAll(n => n.type === 'RCTScrollView')[0];
      expect(scroll.findAll(n => typeof n.type === 'string' && n.props.testID === 'welcome-done-buttons-inline')).toHaveLength(1);
      expect(tree.root.findAll(n => typeof n.type === 'string' && n.props.testID === 'welcome-done-buttons-pinned')).toHaveLength(0);
    } finally {
      mockStacked = null;
    }
  });

  it('not refused: the buttons stay pinned with the normal gap, and the hexagon box is the fixed one', async () => {
    mockShort = true;
    mockStacked = false;
    try {
      await writeValuId(HASH, {fqn: FQN, label: 'bob_stones_4821', identityAddress: 'iX', network: 'VRSCTEST', status: 'registering'});
      tree = await mount();
      const pinned = byId(tree, 'welcome-done-buttons-pinned');
      expect(pinned).toBeTruthy();
      const style = Object.assign({}, ...[pinned.props.style].flat(Infinity).filter(Boolean));
      expect(style.paddingBottom).toBe(0);
      const box = Object.assign({}, ...[byId(tree, 'welcome-done-hexagon').props.style].flat(Infinity).filter(Boolean));
      expect(box.paddingTop).toBeUndefined();
    } finally {
      mockShort = false;
      mockStacked = null;
    }
  });
});
