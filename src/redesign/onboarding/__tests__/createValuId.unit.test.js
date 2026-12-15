// Create your Valu ID (Figma A; Max's review 2026-12-15): the first step of "I'm new to Valu", before
// the wallet exists. The full ID with its four digits shows live; "Check availability" asks the
// public name check (no account); a free name shows "Valu@ address available" with the ID in a tag;
// "Claim this address" keeps the choice for Creating (no claim yet) and opens Create password; a
// refused name says so at the field and gets new digits; Skip goes on with no ID. In retry mode (a
// refused claim, the wallet exists) the claim starts at once and the screen goes back.
import React from 'react';
import {act, create} from 'react-test-renderer';

const mockState = {authentication: {activeAccount: {accountHash: 'ab12cd34ef56', testnetOverrides: {VRSC: 'VRSCTEST'}}}};
const mockPublic = jest.fn();
const mockDigits = jest.fn();
const mockClaim = jest.fn();
const mockOb = {testProfile: true, biometry: {biometry: true}, valuIdChoice: null, setValuIdChoice: jest.fn()};
jest.mock('react-redux', () => ({useSelector: fn => fn(mockState), useStore: () => ({getState: () => mockState})}));
jest.mock('../OnboardingContext', () => ({useOnboarding: () => mockOb}));
jest.mock('../../credentials/freeValuId', () => ({
  ...jest.requireActual('../../credentials/freeValuId'),
  randomIdDigits: () => mockDigits(),
  checkFreeIdPublic: (...a) => mockPublic(...a),
}));
jest.mock('../../state/valuIdClaim', () => ({startValuIdClaim: (...a) => mockClaim(...a)}));
jest.mock('../../components/Layout', () => {
  const {View, Text} = require('react-native');
  return {
    DenseScreen: ({children, footer}) => (
      <View>
        {children}
        {footer}
      </View>
    ),
    TopBar: () => null,
    Heading: ({title}) => <Text testID="heading">{title}</Text>,
    StepList: ({children}) => children,
    useFocusOnArrival: () => {},
    useRevealOnFocus: () => () => {},
    ErrorText: ({children}) => (children ? <Text testID="error-text">{children}</Text> : null),
  };
});
jest.mock('../../components/Sheet', () => ({__esModule: true, default: ({visible, testID}) => (visible ? require('react').createElement('View', {testID}) : null)}));
jest.mock('../../components/Icon', () => () => null);
jest.mock('../../components/StepIcons', () => () => null);

import CreateValuId from '../screens/CreateValuId';
import {ID_REFUSALS} from '../../credentials/freeValuId';

const pressable = (tree, id) => tree.root.findAll(n => n.props.testID === id && typeof n.props.onPress === 'function')[0];
const input = tree => tree.root.findAll(n => n.props.testID === 'valu-id-input' && typeof n.props.onChangeText === 'function')[0];
const flat = c => (Array.isArray(c) ? c.map(flat).join('') : typeof c === 'string' ? c : c?.props ? flat(c.props.children) : '');
const textOf = (tree, id) => {
  const node = tree.root.findAll(n => n.props.testID === id && n.props.children != null)[0];
  // The ID has invisible break points (credentials/breakableId.js): the text is compared without them.
  return node ? flat(node.props.children).replace(/\u200B/g, '') : null;
};

describe('Create your Valu ID', () => {
  let tree;
  let navigation;
  const mount = async (params = {}) => {
    await act(async () => {
      tree = create(<CreateValuId navigation={navigation} route={{params}} />);
    });
  };
  beforeEach(() => {
    mockPublic.mockReset().mockResolvedValue(undefined);
    mockDigits.mockReset().mockResolvedValueOnce('4821').mockResolvedValue('7302');
    mockClaim.mockReset();
    mockOb.setValuIdChoice.mockReset();
    mockOb.valuIdChoice = null;
    mockOb.testProfile = true;
    navigation = {navigate: jest.fn(), goBack: jest.fn()};
  });
  afterEach(() => act(() => tree.unmount()));

  it('shows the full ID with its four digits live; Check availability asks the public check; Claim keeps the choice and opens Create password', async () => {
    await mount();
    expect(textOf(tree, 'heading')).toBe('Create your Valu ID');
    act(() => input(tree).props.onChangeText('Penelope Kourias'));
    expect(textOf(tree, 'valu-id-live')).toBe('penelope_kourias_4821.valuid@');
    await act(async () => pressable(tree, 'valu-id-check').props.onPress());
    expect(mockPublic).toHaveBeenCalledWith('penelope_kourias_4821', 'VRSCTEST');
    expect(textOf(tree, 'heading')).toBe('Valu@ address available');
    expect(tree.root.findAll(n => n.props.testID === 'valu-id-available')).not.toHaveLength(0);
    act(() => pressable(tree, 'valu-id-claim').props.onPress());
    expect(mockOb.setValuIdChoice).toHaveBeenCalledWith({label: 'penelope_kourias_4821', name: 'Penelope Kourias'});
    expect(navigation.navigate).toHaveBeenCalledWith('CreatePassword');
    // The claim waits for the keys (Creating).
    expect(mockClaim).not.toHaveBeenCalled();
  });

  it('a refused name says so at the field, gets new digits and stays on the screen; X on the tag goes back to the field', async () => {
    mockPublic.mockRejectedValueOnce(Object.assign(new Error('x'), {refusal: 'unavailable'}));
    await mount();
    act(() => input(tree).props.onChangeText('admin'));
    await act(async () => pressable(tree, 'valu-id-check').props.onPress());
    expect(textOf(tree, 'error-text')).toBe(ID_REFUSALS.unavailable);
    expect(textOf(tree, 'valu-id-live')).toBe('admin_7302.valuid@');
    expect(navigation.navigate).not.toHaveBeenCalled();
    await act(async () => pressable(tree, 'valu-id-check').props.onPress());
    act(() => pressable(tree, 'valu-id-change').props.onPress());
    expect(input(tree)).toBeDefined();
  });

  it('a name with fewer than 3 letters or numbers cannot be checked', async () => {
    await mount();
    act(() => input(tree).props.onChangeText('Al'));
    const check = tree.root.findAll(n => n.props.testID === 'valu-id-check' && n.props.accessibilityState)[0];
    expect(check.props.accessibilityState.disabled).toBe(true);
    expect(mockPublic).not.toHaveBeenCalled();
  });

  it('the name field has no autocorrect and no spell check (QA 2: "qa onb zed" became "saving zed")', async () => {
    await mount();
    expect(input(tree).props.autoCorrect).toBe(false);
    expect(input(tree).props.spellCheck).toBe(false);
  });

  it('Skip goes on with no ID', async () => {
    await mount();
    act(() => pressable(tree, 'valu-id-skip').props.onPress());
    expect(mockOb.setValuIdChoice).toHaveBeenCalledWith(null);
    expect(navigation.navigate).toHaveBeenCalledWith('CreatePassword');
  });

  it('a dev build with a mainnet profile shows the testnet-only sheet and asks nothing', async () => {
    mockOb.testProfile = false;
    await mount();
    act(() => input(tree).props.onChangeText('Penelope'));
    await act(async () => pressable(tree, 'valu-id-check').props.onPress());
    expect(mockPublic).not.toHaveBeenCalled();
    expect(tree.root.findAll(n => n.props.testID === 'valu-id-dev-block')).not.toHaveLength(0);
  });

  it('retry (a refused claim, the wallet exists): the claim starts at once and the screen goes back; no Skip', async () => {
    await mount({retry: true});
    expect(pressable(tree, 'valu-id-skip')).toBeUndefined();
    act(() => input(tree).props.onChangeText('Penelope'));
    await act(async () => pressable(tree, 'valu-id-check').props.onPress());
    act(() => pressable(tree, 'valu-id-claim').props.onPress());
    expect(mockClaim).toHaveBeenCalledWith('penelope_4821', expect.objectContaining({getState: expect.any(Function)}));
    expect(navigation.goBack).toHaveBeenCalled();
    expect(mockOb.setValuIdChoice).not.toHaveBeenCalled();
  });
});
