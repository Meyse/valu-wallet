// Welcome to ValuMe on a short screen (Android QA 2026-12-15, 360 x 640 dp: "You can add another
// profile at any time" was hidden behind "Get started"): smaller hexagon and gaps, the body in the
// smaller text style, the scroll indicator on. A tall screen keeps the design sizes.
import React from 'react';
import {act, create} from 'react-test-renderer';
import * as RN from 'react-native';

let mockHeight = 640;
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true,
  default: () => ({width: 360, height: mockHeight, scale: 2, fontScale: 1}),
}));
jest.mock('react-native-svg', () => ({__esModule: true, default: ({children}) => children ?? null, Polygon: () => null}));
jest.mock('../../components/Text', () => {
  const {Text} = require('react-native');
  return {Text, useStacked: () => false};
});
jest.mock('../../components/ValuButton', () => ({__esModule: true, default: () => null}));
jest.mock('../../components/Layout', () => ({
  FadeView: ({children}) => children,
  useBottomGap: () => 64,
  useColumnWidth: () => 288,
  useTopBarTop: () => 32,
}));
jest.mock('../../accounts/AccountUi', () => ({
  ProfileIcon: () => null,
  useShownProfile: () => ({name: 'qa new user', icon: null, photo: null, valuId: null}),
}));
jest.mock('../../state/redesignState', () => ({setHoldOnboarding: () => {}}));
jest.mock('../../state/profileLook', () => ({markValuIdRegistered: () => {}}));
jest.mock('../../credentials/freeValuId', () => ({isIdRegistered: async () => false}));
jest.mock('react-redux', () => ({useSelector: fn => fn({authentication: {activeAccount: {accountHash: 'h1'}}})}));
jest.mock('../OnboardingContext', () => ({useOnboarding: () => ({reset: () => {}})}));
jest.mock('../profileParts', () => {
  const {Text} = require('react-native');
  return {CenteredTitle: ({children}) => <Text>{children}</Text>, ProfileAvatar: () => null, useNoWayBack: () => {}};
});

import WelcomeValuMe from '../screens/WelcomeValuMe';
import {type} from '../../theme/tokens';

const render = () => {
  let tree;
  act(() => {
    tree = create(<WelcomeValuMe navigation={{}} />);
  });
  return tree;
};
const more = tree => tree.root.findAll(n => n.props.testID === 'welcome-done-more')[0];
const flat = style => RN.StyleSheet.flatten(style);

describe('Welcome to ValuMe sizes', () => {
  it('a 640 dp high screen: compact sizes, smaller body text, scroll indicator on', () => {
    mockHeight = 640;
    const tree = render();
    expect(flat(more(tree).props.style).fontSize).toBe(type.body.fontSize);
    expect(tree.root.findByType(RN.ScrollView).props.showsVerticalScrollIndicator).toBe(true);
  });

  it('a tall screen keeps the design sizes', () => {
    mockHeight = 900;
    const tree = render();
    expect(flat(more(tree).props.style).fontSize).toBe(type.bodyLarge.fontSize);
    expect(tree.root.findByType(RN.ScrollView).props.showsVerticalScrollIndicator).toBe(false);
  });
});
