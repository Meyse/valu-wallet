// A text field on a tall sheet (Android, QA round 1): the button was behind the keyboard, or the page under the status bar.
import React from 'react';
import {Keyboard, Platform, ScrollView, StyleSheet, Text, TextInput, View} from 'react-native';
import {act, create} from 'react-test-renderer';

jest.mock('react-native-safe-area-context', () => ({useSafeAreaInsets: () => ({top: 0, bottom: 24, left: 0, right: 0})}));
jest.mock('../../components/Layout', () => ({BACK_SIZE: 48, BACK_LEFT_ANDROID: 20, BackButton: () => null, SheetConfirmButton: () => null}));
const mockRelease = jest.fn();
const mockHold = jest.fn(() => mockRelease);
jest.mock('../../components/windowPan', () => ({holdNoWindowPan: () => mockHold()}));
let mockFontScale = 1;
jest.mock('../../components/Text', () => ({...jest.requireActual('../../components/Text'), useStacked: () => mockFontScale >= 1.3}));
Platform.OS = 'android';
Platform.select = spec => ('android' in spec ? spec.android : spec.default);
Object.defineProperty(Platform, 'Version', {configurable: true, get: () => 36});

const {default: SheetScreen} = require('../SheetScreen');
const {FieldGroup} = require('../sheetKeyboard');
const {NavigationContext} = require('@react-navigation/native');
const {default: ValuButton} = require('../../components/ValuButton');

const navigation = {isFocused: () => true, addListener: () => () => {}, setOptions: () => {}};
const flat = style => StyleSheet.flatten(style) ?? {};
let listeners;
beforeEach(() => {
  jest.useFakeTimers();
  listeners = {};
  jest.spyOn(Keyboard, 'addListener').mockImplementation((name, fn) => {
    listeners[name] = fn;
    return {remove: () => delete listeners[name]};
  });
  jest.spyOn(Keyboard, 'dismiss').mockImplementation(() => {});
});
afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

const SHOW = 'keyboardDidShow';
const onPress = jest.fn();
// The field with its status line, and the scroll area, in the window.
const boxes = {group: [0, 0], scroll: [100, 200]};
const scrollTo = jest.fn();
const measure = name => done => done(0, boxes[name][0], 320, boxes[name][1]);
async function open(props) {
  let tree;
  await act(async () => {
    tree = create(
      <NavigationContext.Provider value={navigation}>
        <SheetScreen title="Pay" onClose={() => {}} confirm={{label: 'Pay', onPress}} confirmAtBottom fields testID="sheet" {...props}>
          {props?.children ?? <FieldGroup><TextInput /><Text>Not enough</Text></FieldGroup>}
        </SheetScreen>
      </NavigationContext.Provider>,
      {createNodeMock: () => ({})},
    );
  });
  const root = tree.root.findAll(n => n.type === View && n.props.testID === 'sheet')[0];
  const area = () => root.findAll(n => n.type === View && flat(n.props.style).paddingTop === 16 && flat(n.props.style).paddingHorizontal === 20)[0];
  return {tree, root, area, scroll: () => root.findByType(ScrollView), type: height => act(async () => listeners[SHOW]?.({endCoordinates: {height}}))};
}

it('ends the page at the keyboard, with the button above it, and does not let the window pan', async () => {
  const {root, area, scroll, tree, type} = await open();
  expect(mockHold).toHaveBeenCalledTimes(1);
  expect(flat(root.props.style).paddingBottom).toBeUndefined();
  await type(280);
  // The reported height is without the navigation bar.
  expect(flat(root.props.style).paddingBottom).toBe(304);
  expect(area().findByType(ValuButton).props.label).toBe('Pay');
  expect(scroll().props.keyboardShouldPersistTaps).toBe('handled');
  await act(async () => area().findByType(ValuButton).props.onPress());
  expect(Keyboard.dismiss).toHaveBeenCalled();
  expect(onPress).toHaveBeenCalled();
  await act(async () => listeners.keyboardDidHide());
  expect(flat(root.props.style).paddingBottom).toBeUndefined();
  await act(async () => tree.unmount());
  expect(mockRelease).toHaveBeenCalledTimes(1);
});

it('scrolls the field in use and its status line above the button, also when that line grows', async () => {
  const {tree, scroll, type} = await open();
  const group = tree.root.findByType(FieldGroup).findAll(n => n.type === View && n.props.onFocus && n.props.onLayout)[0];
  group.instance.measureInWindow = measure('group');
  Object.assign(scroll().instance, {scrollTo, measureInWindow: measure('scroll')});
  const settle = () => act(async () => jest.advanceTimersByTime(200));
  boxes.group = [220, 100];
  await act(async () => group.props.onFocus({}));
  await settle();
  expect(scrollTo).not.toHaveBeenCalled(); // the keyboard is closed
  await type(280);
  await settle();
  expect(scrollTo).toHaveBeenLastCalledWith({y: 36, animated: true});
  await act(async () => scroll().props.onScroll({nativeEvent: {contentOffset: {y: 36}}}));
  boxes.group = [184, 140];
  await act(async () => group.props.onLayout({}));
  await settle();
  expect(scrollTo).toHaveBeenLastCalledWith({y: 36 + 40, animated: true});
  // Another field, or none: nothing moves.
  await act(async () => group.props.onBlur({}));
  scrollTo.mockClear();
  await act(async () => group.props.onLayout({}));
  await settle();
  expect(scrollTo).not.toHaveBeenCalled();
});

it('brings a new problem into view and sends the screen reader to it, with no keyboard', async () => {
  const {Notice} = require('../../requests/parts');
  const {AccessibilityInfo} = require('react-native');
  const focus = jest.spyOn(AccessibilityInfo, 'sendAccessibilityEvent').mockImplementation(() => {});
  const page = alert => <Notice testID="problem" text="Balance too low." alert={alert} />;
  let setAlert;
  const Page = () => {
    const [alert, set] = React.useState(null);
    setAlert = set;
    return page(alert);
  };
  const {tree, scroll} = await open({children: <Page />});
  const box = tree.root.findAll(n => n.type === View && n.props.testID === 'problem')[0];
  box.instance.measureInWindow = measure('group');
  Object.assign(scroll().instance, {scrollTo, measureInWindow: measure('scroll')});
  scrollTo.mockClear();
  await act(async () => scroll().props.onScroll({nativeEvent: {contentOffset: {y: 500}}}));
  boxes.group = [-150, 120]; // above the visible part, which starts at 100
  const problem = () => act(async () => {
    setAlert({text: 'low'});
  });
  await problem();
  await act(async () => jest.advanceTimersByTime(200));
  expect(scrollTo).toHaveBeenLastCalledWith({y: 250, animated: true});
  expect(focus).toHaveBeenCalledTimes(1);
  expect(focus.mock.calls[0][1]).toBe('focus');
  // The same problem again after a retry; nothing moves when it is in view.
  boxes.group = [110, 120];
  await problem();
  await act(async () => jest.advanceTimersByTime(200));
  expect(scrollTo).toHaveBeenCalledTimes(1);
  expect(focus).toHaveBeenCalledTimes(2);
});

it('at a large text size the button ends the content while the keyboard is open', async () => {
  mockFontScale = 2;
  const {scroll, area, type} = await open();
  expect(scroll().findAllByType(ValuButton)).toHaveLength(0);
  await type(280);
  expect(area()).toBeUndefined();
  expect(scroll().findByType(ValuButton).props.label).toBe('Pay');
  mockFontScale = 1;
});

it('a sheet with no field does not listen', async () => {
  mockHold.mockClear();
  await open({fields: false});
  expect(mockHold).not.toHaveBeenCalled();
  expect(listeners).toEqual({});
});
