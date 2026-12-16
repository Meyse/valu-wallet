// Create a Valu@ address on Android (Android QA of mockup v2): the pencil opens a field that focuses
// itself once it is in the window (autoFocus) and asks again when the keyboard has not come up; the
// keyboard closing leaves the field (blur), so a tap on the pill opens the keyboard again.
import React from 'react';

const mockState = {authentication: {activeAccount: {accountHash: 'ab12cd34ef56', testnetOverrides: {VRSC: 'VRSCTEST'}}}};
const mockOb = {testProfile: true, biometry: {biometry: true}, profileName: 'Bob Stones', valuIdChoice: null, setValuIdChoice: jest.fn()};
jest.mock('react-redux', () => ({useSelector: fn => fn(mockState), useStore: () => ({getState: () => mockState})}));
jest.mock('../OnboardingContext', () => ({useOnboarding: () => mockOb}));
jest.mock('../../credentials/freeValuId', () => ({
  ...jest.requireActual('../../credentials/freeValuId'),
  randomIdDigits: () => Promise.resolve('4821'),
  checkFreeIdPublic: () => Promise.resolve(undefined),
}));
jest.mock('../../state/valuIdClaim', () => ({startValuIdClaim: jest.fn()}));
jest.mock('../../accounts/AccountUi', () => ({useShownProfile: () => ({name: 'Penelope'})}));
jest.mock('../../components/Layout', () => {
  const {View} = require('react-native');
  return {
    DenseScreen: ({children, footer}) => (
      <View>
        {children}
        {footer}
      </View>
    ),
    TopBar: () => null,
    Heading: () => null,
    useFocusOnArrival: () => {},
    useRevealOnFocus: () => () => {},
  };
});
jest.mock('../../components/Sheet', () => ({__esModule: true, default: () => null}));
jest.mock('../../components/Icon', () => () => null);

let RN;
let act;
let create;
let CreateValuId;
const listeners = {};
let keyboardUp = false;
const node = {focused: false, focus: jest.fn(), blur: jest.fn(), isFocused: () => node.focused};

beforeAll(() => {
  RN = require('react-native');
  RN.Platform.OS = 'android';
  jest.spyOn(RN.Keyboard, 'addListener').mockImplementation((name, fn) => {
    listeners[name] = fn;
    return {remove: () => delete listeners[name]};
  });
  RN.Keyboard.isVisible = () => keyboardUp;
  ({act, create} = require('react-test-renderer'));
  CreateValuId = require('../screens/CreateValuId').default;
});

const input = tree => tree.root.findAll(n => n.props.testID === 'valu-id-input' && typeof n.props.onChangeText === 'function')[0];
// The field's ref (the TextInput instance) gets the fake focus methods.
const bind = tree => Object.assign(tree.root.findAll(n => n.props.testID === 'valu-id-input' && n.instance)[0].instance, {focus: node.focus, blur: node.blur, isFocused: node.isFocused});
const pressable = (tree, id) => tree.root.findAll(n => n.props.testID === id && typeof n.props.onPress === 'function')[0];

describe('Create a Valu@ address, Android focus', () => {
  let tree;
  beforeEach(async () => {
    jest.useFakeTimers();
    node.focused = false;
    node.focus.mockReset().mockImplementation(() => (node.focused = true));
    node.blur.mockReset().mockImplementation(() => (node.focused = false));
    keyboardUp = false;
    await act(async () => {
      tree = create(<CreateValuId navigation={{navigate: jest.fn(), goBack: jest.fn()}} route={{params: {}}} />);
    });
  });
  afterEach(() => {
    act(() => tree.unmount());
    jest.useRealTimers();
  });

  it('the pencil gives the field autoFocus, and asks for focus again when the keyboard has not come up', async () => {
    act(() => pressable(tree, 'valu-id-edit').props.onPress());
    bind(tree);
    expect(input(tree).props.autoFocus).toBe(true);
    // The native autoFocus focused the view, but the keyboard did not open.
    node.focused = true;
    await act(async () => jest.advanceTimersByTime(800));
    expect(node.blur).toHaveBeenCalledTimes(1);
    expect(node.focus).toHaveBeenCalledTimes(1);
  });

  it('a keyboard the user closed before the retry stays closed (Codex review)', async () => {
    act(() => pressable(tree, 'valu-id-edit').props.onPress());
    bind(tree);
    node.focused = true;
    act(() => listeners.keyboardDidShow());
    act(() => listeners.keyboardDidHide());
    await act(async () => jest.advanceTimersByTime(800));
    expect(node.focus).not.toHaveBeenCalled();
  });

  it('no second ask when the keyboard is up', async () => {
    act(() => pressable(tree, 'valu-id-edit').props.onPress());
    bind(tree);
    keyboardUp = true;
    await act(async () => jest.advanceTimersByTime(800));
    expect(node.focus).not.toHaveBeenCalled();
  });

  it('the keyboard closing blurs the field; a tap on the pill focuses it again (also when it kept the focus)', async () => {
    act(() => pressable(tree, 'valu-id-edit').props.onPress());
    bind(tree);
    keyboardUp = true;
    await act(async () => jest.advanceTimersByTime(800));
    node.focused = true;
    act(() => listeners.keyboardDidHide());
    expect(node.blur).toHaveBeenCalledTimes(1);
    expect(node.focused).toBe(false);
    act(() => pressable(tree, 'valu-id-field').props.onPress());
    expect(node.focus).toHaveBeenCalledTimes(1);
    // Still focused (a keyboard closed without the event): blur first, then focus.
    node.blur.mockClear();
    act(() => pressable(tree, 'valu-id-field').props.onPress());
    expect(node.blur).toHaveBeenCalledTimes(1);
    expect(node.focus).toHaveBeenCalledTimes(2);
  });
});
