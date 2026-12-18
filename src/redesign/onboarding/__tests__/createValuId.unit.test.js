// Choose your Valu ID (Max, 2026-12-17; replaces "Create a Valu@ address"): after Face ID. The user
// types a name; the screen says the name is public and permanent, and never shows the four random
// digits or ".valuid@" (not in the field, not in a preview, not for screen readers). The full label
// with the digits is still made, checked (debounced) and kept for Creating; Skip goes on with no
// ID. In retry mode (the wallet exists) the claim starts at once and the screen goes back.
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
const mockFoundBeforeClaim = jest.fn(() => false);
jest.mock('../../state/valuIdSearch', () => ({idFoundBeforeClaim: (...a) => mockFoundBeforeClaim(...a)}));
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
    Heading: ({title, body}) => (
      <View>
        <Text testID="heading">{title}</Text>
        <Text testID="heading-body">{body}</Text>
      </View>
    ),
    StepBlock: ({children}) => children,
    useFocusOnArrival: () => {},
    useRevealOnFocus: () => () => {},
  };
});
jest.mock('../../components/Sheet', () => ({__esModule: true, default: ({visible, testID}) => (visible ? require('react').createElement('View', {testID}) : null)}));
jest.mock('../../components/Icon', () => () => null);
jest.mock('../../components/StepIcons', () => () => null);

import CreateValuId, {VALU_ID_COPY} from '../screens/CreateValuId';
import {FREE_ID_NAME_MAX, ID_REFUSALS} from '../../credentials/freeValuId';
import {ID_CHECK_DELAY, ID_CHECK_TEXT} from '../../credentials/freeIdCheck';

const pressable = (tree, id) => tree.root.findAll(n => n.props.testID === id && typeof n.props.onPress === 'function')[0];
const input = tree => tree.root.findAll(n => n.props.testID === 'valu-id-input' && typeof n.props.onChangeText === 'function')[0];
const flat = c => (Array.isArray(c) ? c.map(flat).join('') : typeof c === 'string' ? c : c?.props ? flat(c.props.children) : '');
const textOf = (tree, id) => {
  const node = tree.root.findAll(n => n.props.testID === id && n.props.children != null)[0];
  // The ID has invisible break points (credentials/breakableId.js): the text is compared without them.
  return node ? flat(node.props.children).replace(/\u200B/g, '') : null;
};

// Every text the screen gives the user: shown text, screen reader labels and hints, placeholders,
// the field's value.
const allText = tree => {
  const out = [];
  tree.root.findAll(() => true).forEach(n => {
    const p = n.props ?? {};
    if (typeof p.children === 'string') out.push(p.children);
    if (Array.isArray(p.children)) p.children.forEach(c => typeof c === 'string' && out.push(c));
    ['accessibilityLabel', 'accessibilityHint', 'placeholder', 'value', 'title', 'body', 'label'].forEach(k => typeof p[k] === 'string' && out.push(p[k]));
  });
  return out.join(' | ');
};
const noSuffix = tree => {
  const text = allText(tree);
  expect(text).not.toMatch(/valuid/i);
  expect(text).not.toMatch(/4821|7302/);
  expect(text).not.toMatch(/Valu@/);
};

describe('Choose your Valu ID', () => {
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
    mockFoundBeforeClaim.mockReset().mockReturnValue(false);
    mockOb.setValuIdChoice.mockReset();
    mockOb.valuIdChoice = null;
    mockOb.testProfile = true;
    navigation = {navigate: jest.fn(), goBack: jest.fn(), replace: jest.fn()};
  });
  afterEach(() => {
    act(() => tree.unmount());
    jest.useRealTimers();
  });

  it('says the name is public and permanent; the field starts empty; nothing is asked yet', async () => {
    await mount();
    expect(textOf(tree, 'heading')).toBe('Choose your Valu ID');
    expect(textOf(tree, 'heading-body')).toBe('People, apps and networks you interact with can see this name. You cannot change it later.');
    expect(VALU_ID_COPY.body).toMatch(/cannot change it later/);
    expect(input(tree).props.value).toBe('');
    expect(mockPublic).not.toHaveBeenCalled();
    expect(continueDisabled()).toBe(true);
    expect(tree.root.findAll(n => n.props.testID === 'valu-id-tag' || n.props.testID === 'valu-id-tail' || n.props.testID === 'valu-id-edit')).toHaveLength(0);
    noSuffix(tree);
  });

  it('checks the typed name with the digits after the pause, shows only the name, and Continue keeps the full label for Creating', async () => {
    await mount();
    await type('Bob Stones');
    expect(input(tree).props.value).toBe('bob_stones');
    expect(status()).toBe(ID_CHECK_TEXT.checking);
    expect(mockPublic).not.toHaveBeenCalled();
    await wait(ID_CHECK_DELAY - 1);
    expect(mockPublic).not.toHaveBeenCalled();
    await wait(1);
    expect(mockPublic).toHaveBeenCalledTimes(1);
    expect(mockPublic).toHaveBeenCalledWith('bob_stones_4821', 'VRSCTEST');
    expect(status()).toBe('');
    // No suffix and no digits anywhere, also not for screen readers.
    noSuffix(tree);
    expect(input(tree).props.accessibilityHint).toBeUndefined();
    act(() => pressable(tree, 'valu-id-continue').props.onPress());
    expect(mockOb.setValuIdChoice).toHaveBeenCalledWith({label: 'bob_stones_4821', name: 'bob_stones'});
    expect(navigation.navigate).toHaveBeenCalledWith('Creating');
    // The claim waits for the keys (Creating).
    expect(mockClaim).not.toHaveBeenCalled();
  });

  it('a free name shows no message and no check mark; Continue is on', async () => {
    await mount();
    await type('bob_stones');
    await wait();
    expect(mockPublic).toHaveBeenCalledTimes(1);
    expect(status()).toBe('');
    expect(allText(tree)).not.toMatch(/available/i);
    expect(ID_CHECK_TEXT.available).toBeUndefined();
    expect(tree.root.findAll(n => n.props.testID === 'valu-id-mark-ok' || n.props.testID === 'valu-id-mark-checking' || n.props.testID === 'valu-id-mark-error')).toHaveLength(0);
    expect(continueDisabled()).toBe(false);
  });

  it('a taken (or banned) name shows the taken message; Continue stays off', async () => {
    mockPublic.mockReset().mockRejectedValueOnce(Object.assign(new Error('x'), {refusal: 'unavailable'})).mockResolvedValue(undefined);
    await mount();
    await type('taken');
    await wait();
    expect(status()).toBe(ID_CHECK_TEXT.unavailable);
    expect(ID_CHECK_TEXT.unavailable).toBe('This name is taken. Try another one.');
    expect(continueDisabled()).toBe(true);
    expect(navigation.navigate).not.toHaveBeenCalled();
    noSuffix(tree);
  });

  it('a short name is not checked; "Use at least 3 characters." once the field is left or Continue is pressed', async () => {
    await mount();
    await act(async () => input(tree).props.onFocus());
    await type('ab');
    await wait();
    expect(mockPublic).not.toHaveBeenCalled();
    expect(status()).toBe('');
    expect(continueDisabled()).toBe(false);
    act(() => pressable(tree, 'valu-id-continue').props.onPress());
    expect(status()).toBe(ID_CHECK_TEXT.short);
    expect(navigation.navigate).not.toHaveBeenCalled();
    await type('abc');
    await act(async () => input(tree).props.onBlur());
    await type('ab');
    expect(status()).toBe(ID_CHECK_TEXT.short);
  });

  it('Back and forward again keeps the typed name and the digits for the run (Android QA of mockup v2)', async () => {
    mockOb.valuIdDraft = {current: null};
    try {
      await mount();
      await type('tess_wardx');
      act(() => tree.unmount());
      await mount();
      expect(input(tree).props.value).toBe('tess_wardx');
      // The digits mock would give 7302 for a new draw.
      expect(mockPublic).toHaveBeenLastCalledWith('tess_wardx_4821', 'VRSCTEST');
    } finally {
      delete mockOb.valuIdDraft;
    }
  });

  it('an offline check says so; Continue asks again', async () => {
    mockPublic.mockReset().mockRejectedValueOnce(Object.assign(new Error('x'), {refusal: 'offline'})).mockResolvedValue(undefined);
    await mount();
    await type('robert');
    await wait();
    expect(status()).toBe(ID_REFUSALS.offline);
    expect(continueDisabled()).toBe(false);
    await act(async () => pressable(tree, 'valu-id-continue').props.onPress());
    expect(mockPublic).toHaveBeenCalledTimes(2);
    expect(status()).toBe('');
    expect(navigation.navigate).not.toHaveBeenCalled();
  });

  it('an "_" or "-" at the end joins the digits: never a double separator; separators typed in a row become one', async () => {
    await mount();
    await type('alex_');
    await wait();
    expect(input(tree).props.value).toBe('alex_');
    expect(mockPublic).toHaveBeenLastCalledWith('alex_4821', 'VRSCTEST');
    act(() => pressable(tree, 'valu-id-continue').props.onPress());
    expect(mockOb.setValuIdChoice).toHaveBeenCalledWith({label: 'alex_4821', name: 'alex'});
    await type('alex__-');
    expect(input(tree).props.value).toBe('alex_');
    await type('alex-');
    await wait();
    expect(mockPublic).toHaveBeenLastCalledWith('alex-4821', 'VRSCTEST');
  });

  it('a long name is cut to the room the label has (with "_" and 4 digits); one tap on Continue goes on', async () => {
    await mount();
    await type('a'.repeat(FREE_ID_NAME_MAX + 10));
    await wait();
    const value = input(tree).props.value;
    expect(value.length).toBe(FREE_ID_NAME_MAX);
    expect(input(tree).props.maxLength).toBe(FREE_ID_NAME_MAX);
    act(() => pressable(tree, 'valu-id-continue').props.onPress());
    expect(mockOb.setValuIdChoice).toHaveBeenCalledWith({label: `${value}_4821`, name: value});
    expect(navigation.navigate).toHaveBeenCalledWith('Creating');
  });

  it('a tap anywhere on the field focuses the name field; the field has no autocorrect and no spell check', async () => {
    await mount();
    const field = pressable(tree, 'valu-id-field');
    expect(field).toBeDefined();
    // Not a screen reader stop of its own: the field inside is.
    expect(field.props.accessible).toBe(false);
    expect(() => act(() => field.props.onPress())).not.toThrow();
    expect(input(tree).props.autoCorrect).toBe(false);
    expect(input(tree).props.spellCheck).toBe(false);
    expect(input(tree).props.accessibilityLabel).toBe('Valu ID name');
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
    await type('robert');
    await wait();
    expect(mockPublic).not.toHaveBeenCalled();
    expect(tree.root.findAll(n => n.props.testID === 'valu-id-dev-block')).not.toHaveLength(0);
  });

  it('retry (the wallet exists): the claim starts at once and the screen goes back; no Skip; no suffix', async () => {
    await mount({retry: true});
    expect(textOf(tree, 'heading')).toBe('Choose another Valu ID');
    expect(pressable(tree, 'valu-id-skip')).toBeUndefined();
    await type('penelope');
    await wait();
    noSuffix(tree);
    act(() => pressable(tree, 'valu-id-continue').props.onPress());
    expect(mockClaim).toHaveBeenCalledWith('penelope_4821', expect.objectContaining({getState: expect.any(Function)}));
    expect(navigation.goBack).toHaveBeenCalled();
    expect(mockOb.setValuIdChoice).not.toHaveBeenCalled();
  });

  it('retry for a restored profile whose chain search found its ID (or several) while the step was open: no claim, back to Home', async () => {
    await mount({retry: true, fresh: true});
    await type('penelope');
    await wait();
    mockFoundBeforeClaim.mockReturnValue(true);
    act(() => pressable(tree, 'valu-id-continue').props.onPress());
    expect(mockFoundBeforeClaim).toHaveBeenCalledWith(expect.objectContaining({getState: expect.any(Function)}));
    expect(mockClaim).not.toHaveBeenCalled();
    expect(navigation.goBack).toHaveBeenCalled();
  });

  it('opened from the Home offer (fresh) and the search found nothing: Continue starts the claim and goes back', async () => {
    await mount({retry: true, fresh: true});
    await type('penelope');
    await wait();
    act(() => pressable(tree, 'valu-id-continue').props.onPress());
    expect(mockFoundBeforeClaim).toHaveBeenCalledWith(expect.objectContaining({getState: expect.any(Function)}));
    expect(mockClaim).toHaveBeenCalledWith('penelope_4821', expect.objectContaining({getState: expect.any(Function)}));
    expect(navigation.goBack).toHaveBeenCalled();
    expect(mockOb.setValuIdChoice).not.toHaveBeenCalled();
  });

  // Max, 2026-12-18 (idea A): the claim starts, then the page "Making your Valu ID" replaces this
  // screen (Back cannot return to the name); the sheet is raised by that page, not here.
  it('then identityCheck (Home identity check row, no Valu ID): the claim starts, the page "Making your Valu ID" replaces the name screen with the chosen ID; this screen raises no sheet', async () => {
    const sheets = {navigate: jest.fn()};
    navigation.getParent = () => sheets;
    await mount({retry: true, fresh: true, then: 'identityCheck'});
    await type('penelope');
    await wait();
    act(() => pressable(tree, 'valu-id-continue').props.onPress());
    expect(mockClaim).toHaveBeenCalledWith('penelope_4821', expect.anything());
    expect(navigation.replace).toHaveBeenCalledTimes(1);
    expect(navigation.replace).toHaveBeenCalledWith('RedesignMakingValuId', {fqn: 'penelope_4821.valuid@'});
    expect(sheets.navigate).not.toHaveBeenCalled();
    expect(navigation.goBack).not.toHaveBeenCalled();
    expect(navigation.navigate).not.toHaveBeenCalled();
    // The claim started before the page opens.
    expect(mockClaim.mock.invocationCallOrder[0]).toBeLessThan(navigation.replace.mock.invocationCallOrder[0]);
  });

  it('then identityCheck for a restored profile whose search found its ID while the step was open: no claim, no "Making your Valu ID" page, back to Home', async () => {
    await mount({retry: true, fresh: true, then: 'identityCheck'});
    await type('penelope');
    await wait();
    mockFoundBeforeClaim.mockReturnValue(true);
    act(() => pressable(tree, 'valu-id-continue').props.onPress());
    expect(mockFoundBeforeClaim).toHaveBeenCalledWith(expect.objectContaining({getState: expect.any(Function)}));
    expect(mockClaim).not.toHaveBeenCalled();
    expect(navigation.replace).not.toHaveBeenCalled();
    expect(navigation.goBack).toHaveBeenCalled();
  });

  it('then identityCheck: a name that is not free keeps the user on this screen (no page)', async () => {
    mockPublic.mockRejectedValue(Object.assign(new Error('taken'), {refusal: 'unavailable'}));
    await mount({retry: true, fresh: true, then: 'identityCheck'});
    await type('penelope');
    await wait();
    act(() => pressable(tree, 'valu-id-continue').props.onPress());
    expect(navigation.replace).not.toHaveBeenCalled();
    expect(mockClaim).not.toHaveBeenCalled();
  });

  it('opened from the Home offer after Skip: "Choose your Valu ID"', async () => {
    await mount({retry: true, fresh: true});
    expect(textOf(tree, 'heading')).toBe('Choose your Valu ID');
  });
});
