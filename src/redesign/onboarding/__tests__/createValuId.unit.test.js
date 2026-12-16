// Create a Valu@ address (mockup v2, Max 2026-12-16): after Face ID, prepared from the profile name
// with four random digits; the pencil opens the field for the name part (the digits stay); the
// name is checked by itself (debounced, no Check availability button); Continue keeps the choice
// for Creating (no claim yet); Skip goes on with no ID. In retry mode (the wallet exists) the claim
// starts at once and the screen goes back.
import React from 'react';
import {act, create} from 'react-test-renderer';

const mockState = {authentication: {activeAccount: {accountHash: 'ab12cd34ef56', testnetOverrides: {VRSC: 'VRSCTEST'}}}};
const mockPublic = jest.fn();
const mockDigits = jest.fn();
const mockClaim = jest.fn();
const mockOb = {testProfile: true, biometry: {biometry: true}, profileName: 'Bob Stones', valuIdChoice: null, setValuIdChoice: jest.fn()};
const mockShown = {name: 'Penelope'};
jest.mock('react-redux', () => ({useSelector: fn => fn(mockState), useStore: () => ({getState: () => mockState})}));
jest.mock('../OnboardingContext', () => ({useOnboarding: () => mockOb}));
jest.mock('../../credentials/freeValuId', () => ({
  ...jest.requireActual('../../credentials/freeValuId'),
  randomIdDigits: () => mockDigits(),
  checkFreeIdPublic: (...a) => mockPublic(...a),
}));
jest.mock('../../state/valuIdClaim', () => ({startValuIdClaim: (...a) => mockClaim(...a)}));
jest.mock('../../accounts/AccountUi', () => ({useShownProfile: () => mockShown}));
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
    StepBlock: ({children}) => children,
    useFocusOnArrival: () => {},
    useRevealOnFocus: () => () => {},
  };
});
jest.mock('../../components/Sheet', () => ({__esModule: true, default: ({visible, testID}) => (visible ? require('react').createElement('View', {testID}) : null)}));
jest.mock('../../components/Icon', () => () => null);
jest.mock('../../components/StepIcons', () => () => null);

import CreateValuId from '../screens/CreateValuId';
import {ID_REFUSALS} from '../../credentials/freeValuId';
import {ID_CHECK_DELAY, ID_CHECK_TEXT} from '../../credentials/freeIdCheck';

const pressable = (tree, id) => tree.root.findAll(n => n.props.testID === id && typeof n.props.onPress === 'function')[0];
const input = tree => tree.root.findAll(n => n.props.testID === 'valu-id-input' && typeof n.props.onChangeText === 'function')[0];
const flat = c => (Array.isArray(c) ? c.map(flat).join('') : typeof c === 'string' ? c : c?.props ? flat(c.props.children) : '');
const textOf = (tree, id) => {
  const node = tree.root.findAll(n => n.props.testID === id && n.props.children != null)[0];
  // The ID has invisible break points (credentials/breakableId.js): the text is compared without them.
  return node ? flat(node.props.children).replace(/\u200B/g, '') : null;
};

describe('Create a Valu@ address', () => {
  let tree;
  let navigation;
  const mount = async (params = {}) => {
    await act(async () => {
      tree = create(<CreateValuId navigation={navigation} route={{params}} />);
    });
  };
  const status = () => textOf(tree, 'valu-id-status') ?? '';
  const continueDisabled = () => tree.root.findAll(n => n.props.testID === 'valu-id-continue' && n.props.accessibilityState)[0].props.accessibilityState.disabled;
  const type = async text => {
    await act(async () => input(tree).props.onChangeText(text));
  };
  const wait = async (ms = ID_CHECK_DELAY) => {
    await act(async () => {
      jest.advanceTimersByTime(ms);
    });
  };
  beforeEach(() => {
    jest.useFakeTimers();
    mockPublic.mockReset().mockResolvedValue(undefined);
    mockDigits.mockReset().mockResolvedValueOnce('4821').mockResolvedValue('7302');
    mockClaim.mockReset();
    mockOb.setValuIdChoice.mockReset();
    mockOb.valuIdChoice = null;
    mockOb.testProfile = true;
    mockOb.profileName = 'Bob Stones';
    navigation = {navigate: jest.fn(), goBack: jest.fn()};
  });
  afterEach(() => {
    act(() => tree.unmount());
    jest.useRealTimers();
  });

  it('prepares the address from the name, checks it at once with the public check, and Continue keeps the choice for Creating', async () => {
    await mount();
    expect(textOf(tree, 'heading')).toBe('Create a Valu@ address');
    expect(textOf(tree, 'valu-id-tag-text')).toBe('bob_stones_4821.valuid@');
    expect(mockPublic).toHaveBeenCalledWith('bob_stones_4821', 'VRSCTEST');
    expect(status()).toBe(ID_CHECK_TEXT.available);
    expect(continueDisabled()).toBe(false);
    act(() => pressable(tree, 'valu-id-continue').props.onPress());
    expect(mockOb.setValuIdChoice).toHaveBeenCalledWith({label: 'bob_stones_4821', name: 'bob_stones', from: 'Bob Stones'});
    expect(navigation.navigate).toHaveBeenCalledWith('Creating');
    // The claim waits for the keys (Creating).
    expect(mockClaim).not.toHaveBeenCalled();
  });

  it('the pencil opens the name part; the four digits stay; a change shows Checking at once and asks after the pause', async () => {
    await mount();
    act(() => pressable(tree, 'valu-id-edit').props.onPress());
    expect(input(tree).props.value).toBe('bob_stones');
    expect(textOf(tree, 'valu-id-tail')).toBe('_4821.valuid@');
    mockPublic.mockClear();
    await type('Robert Ö');
    expect(input(tree).props.value).toBe('robert_o');
    expect(status()).toBe(ID_CHECK_TEXT.checking);
    expect(mockPublic).not.toHaveBeenCalled();
    await type('robert');
    await wait(ID_CHECK_DELAY - 1);
    expect(mockPublic).not.toHaveBeenCalled();
    await wait(1);
    // Only the last name is asked, with the same digits.
    expect(mockPublic).toHaveBeenCalledTimes(1);
    expect(mockPublic).toHaveBeenCalledWith('robert_4821', 'VRSCTEST');
    expect(textOf(tree, 'valu-id-tail')).toBe('_4821.valuid@');
    expect(status()).toBe(ID_CHECK_TEXT.available);
  });

  it('a taken (or banned) prepared name opens the field with the taken message; Continue stays off; the digits stay', async () => {
    mockPublic.mockReset().mockRejectedValueOnce(Object.assign(new Error('x'), {refusal: 'unavailable'})).mockResolvedValue(undefined);
    await mount();
    expect(input(tree)).toBeDefined();
    expect(status()).toBe(ID_CHECK_TEXT.unavailable);
    expect(ID_CHECK_TEXT.unavailable).toBe('This name is taken. Try another one.');
    expect(continueDisabled()).toBe(true);
    expect(textOf(tree, 'valu-id-tail')).toBe('_4821.valuid@');
    expect(navigation.navigate).not.toHaveBeenCalled();
  });

  it('a name with no letters or numbers opens with an empty field and asks nothing; no hint before an error', async () => {
    mockOb.profileName = '🙂🙂';
    await mount();
    expect(input(tree).props.value).toBe('');
    expect(status()).toBe('');
    expect(mockPublic).not.toHaveBeenCalled();
  });

  it('a short name is not checked; "Use at least 3 characters." once the field is left', async () => {
    mockOb.profileName = 'Al';
    await mount();
    expect(input(tree).props.value).toBe('al');
    act(() => input(tree).props.onFocus());
    expect(status()).toBe('');
    act(() => input(tree).props.onBlur());
    expect(status()).toBe(ID_CHECK_TEXT.short);
    expect(ID_CHECK_TEXT.short).toBe('Use at least 3 characters.');
    await wait();
    expect(mockPublic).not.toHaveBeenCalled();
  });

  it('a short name: Continue stays on while the field has the focus; a tap shows "Use at least 3 characters." and asks nothing (Android QA of mockup v2)', async () => {
    await mount();
    act(() => pressable(tree, 'valu-id-edit').props.onPress());
    act(() => input(tree).props.onFocus());
    await type('ab');
    expect(status()).toBe('');
    expect(continueDisabled()).toBe(false);
    act(() => pressable(tree, 'valu-id-continue').props.onPress());
    expect(status()).toBe(ID_CHECK_TEXT.short);
    expect(navigation.navigate).not.toHaveBeenCalled();
    // No letters at all: nothing to say, Continue off.
    await type('_');
    expect(continueDisabled()).toBe(true);
  });

  it('Back and forward again keeps the edited name part and the digits for the run (Android QA of mockup v2)', async () => {
    mockOb.valuIdDraft = {current: null};
    try {
      await mount();
      act(() => pressable(tree, 'valu-id-edit').props.onPress());
      await type('tess_wardx');
      act(() => tree.unmount());
      await mount();
      // The digits mock would give 7302 for a new draw.
      expect(textOf(tree, 'valu-id-tag-text')).toBe('tess_wardx_4821.valuid@');
      act(() => tree.unmount());
      // A changed profile name prepares a new name part; the digits stay.
      mockOb.profileName = 'Ann Lee';
      await mount();
      expect(textOf(tree, 'valu-id-tag-text')).toBe('ann_lee_4821.valuid@');
    } finally {
      delete mockOb.valuIdDraft;
    }
  });

  it('an offline check says so; Continue asks again', async () => {
    mockPublic.mockReset().mockRejectedValueOnce(Object.assign(new Error('x'), {refusal: 'offline'})).mockResolvedValue(undefined);
    await mount();
    expect(status()).toBe(ID_REFUSALS.offline);
    expect(continueDisabled()).toBe(false);
    await act(async () => pressable(tree, 'valu-id-continue').props.onPress());
    expect(mockPublic).toHaveBeenCalledTimes(2);
    expect(status()).toBe(ID_CHECK_TEXT.available);
    expect(navigation.navigate).not.toHaveBeenCalled();
  });

  it('an "_" or "-" at the end joins the digits: never a double separator; one tap on Continue claims what the field shows', async () => {
    await mount();
    act(() => pressable(tree, 'valu-id-edit').props.onPress());
    await type('alex_');
    await wait();
    expect(input(tree).props.value).toBe('alex_');
    // iOS QA of mockup v2: "mira_" showed as "mira__7832".
    expect(textOf(tree, 'valu-id-tail')).toBe('4821.valuid@');
    expect(mockPublic).toHaveBeenLastCalledWith('alex_4821', 'VRSCTEST');
    expect(status()).toBe(ID_CHECK_TEXT.available);
    act(() => pressable(tree, 'valu-id-continue').props.onPress());
    expect(mockOb.setValuIdChoice).toHaveBeenCalledWith({label: 'alex_4821', name: 'alex', from: 'Bob Stones'});
    expect(navigation.navigate).toHaveBeenCalledTimes(1);
  });

  it('a "-" at the end is kept as the separator before the digits; separators typed in a row become one', async () => {
    await mount();
    act(() => pressable(tree, 'valu-id-edit').props.onPress());
    await type('alex__-');
    expect(input(tree).props.value).toBe('alex_');
    await type('alex-');
    await wait();
    expect(textOf(tree, 'valu-id-tail')).toBe('4821.valuid@');
    expect(mockPublic).toHaveBeenLastCalledWith('alex-4821', 'VRSCTEST');
    act(() => pressable(tree, 'valu-id-continue').props.onPress());
    expect(mockOb.setValuIdChoice).toHaveBeenCalledWith({label: 'alex-4821', name: 'alex-', from: 'Bob Stones'});
  });

  it('a long name: one tap on Continue goes on (iOS QA: the first tap only showed the tag); the field wraps to show the whole address', async () => {
    await mount();
    act(() => pressable(tree, 'valu-id-edit').props.onPress());
    await type('alexandra_konstantinopoulou');
    await wait();
    expect(input(tree).props.multiline).toBe(true);
    expect(textOf(tree, 'valu-id-tail')).toBe('_4821.valuid@');
    act(() => pressable(tree, 'valu-id-continue').props.onPress());
    expect(mockOb.setValuIdChoice).toHaveBeenCalledWith({label: 'alexandra_konstantinopoulou_4821', name: 'alexandra_konstantinopoulou', from: 'Bob Stones'});
    expect(navigation.navigate).toHaveBeenCalledWith('Creating');
  });

  it('a tap anywhere on the field (the added part, the empty room) focuses the name field', async () => {
    await mount();
    act(() => pressable(tree, 'valu-id-edit').props.onPress());
    const field = pressable(tree, 'valu-id-field');
    expect(field).toBeDefined();
    // Not a screen reader stop of its own: the field inside is.
    expect(field.props.accessible).toBe(false);
    expect(() => act(() => field.props.onPress())).not.toThrow();
  });

  it('the name field has no autocorrect and no spell check (QA 2: "qa onb zed" became "saving zed")', async () => {
    mockOb.profileName = '';
    await mount();
    expect(input(tree).props.autoCorrect).toBe(false);
    expect(input(tree).props.spellCheck).toBe(false);
  });

  it('Skip goes on with no ID', async () => {
    await mount();
    act(() => pressable(tree, 'valu-id-skip').props.onPress());
    expect(mockOb.setValuIdChoice).toHaveBeenCalledWith(null);
    expect(navigation.navigate).toHaveBeenCalledWith('Creating');
  });

  it('a dev build with a mainnet profile shows the testnet-only sheet and asks nothing', async () => {
    mockOb.testProfile = false;
    await mount();
    expect(mockPublic).not.toHaveBeenCalled();
    expect(tree.root.findAll(n => n.props.testID === 'valu-id-dev-block')).not.toHaveLength(0);
  });

  it('retry (the wallet exists): starts from the shown name; the claim starts at once and the screen goes back; no Skip', async () => {
    await mount({retry: true});
    expect(textOf(tree, 'heading')).toBe('Choose another Valu ID');
    expect(pressable(tree, 'valu-id-skip')).toBeUndefined();
    expect(textOf(tree, 'valu-id-tag-text')).toBe('penelope_4821.valuid@');
    act(() => pressable(tree, 'valu-id-continue').props.onPress());
    expect(mockClaim).toHaveBeenCalledWith('penelope_4821', expect.objectContaining({getState: expect.any(Function)}));
    expect(navigation.goBack).toHaveBeenCalled();
    expect(mockOb.setValuIdChoice).not.toHaveBeenCalled();
  });

  it('opened from the Home offer after Skip: "Create a Valu@ address"', async () => {
    await mount({retry: true, fresh: true});
    expect(textOf(tree, 'heading')).toBe('Create a Valu@ address');
  });
});
