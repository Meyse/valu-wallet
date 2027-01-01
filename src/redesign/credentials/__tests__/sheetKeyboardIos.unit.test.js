// iOS 26 and later: the scroll view has the size of the whole sheet, so the room for the keyboard is part of the inset.
import React from 'react';
import {Keyboard, Platform, ScrollView, StyleSheet, Text, TextInput, View} from 'react-native';
import {act, create} from 'react-test-renderer';

jest.mock('react-native-safe-area-context', () => ({useSafeAreaInsets: () => ({top: 0, bottom: 34, left: 0, right: 0})}));
jest.mock('../../components/Layout', () => ({BACK_SIZE: 44, BackButton: () => null, SheetConfirmButton: () => null}));
jest.mock('../../components/Text', () => ({...jest.requireActual('../../components/Text'), useStacked: () => false}));
jest.mock('../../components/nativeSheet', () => ({...jest.requireActual('../../components/nativeSheet'), NATIVE_SHEET: true, SYSTEM_BAR: true}));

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

const SHOW = 'keyboardWillShow';
const onPress = jest.fn();
async function open(props) {
  let tree;
  await act(async () => {
    tree = create(
      <NavigationContext.Provider value={navigation}>
        <SheetScreen title="Pay" onClose={() => {}} confirm={{label: 'Pay', onPress}} confirmAtBottom fields testID="sheet" {...props}>
          <FieldGroup><TextInput /><Text>Not enough</Text></FieldGroup>
        </SheetScreen>
      </NavigationContext.Provider>,
      {createNodeMock: () => ({})},
    );
  });
  const root = tree.root.findAll(n => n.type === View && n.props.testID === 'sheet')[0];
  const area = () => root.findAll(n => n.type === View && flat(n.props.style).paddingTop === 16 && flat(n.props.style).paddingHorizontal === 20)[0];
  return {tree, root, area, scroll: () => root.findByType(ScrollView), type: height => act(async () => listeners[SHOW]?.({endCoordinates: {height}}))};
}

it('puts the button above the keyboard and the end of the page above the button', async () => {
  const {root, area, scroll, type} = await open();
  const layout = height => act(async () => area().props.onLayout({nativeEvent: {layout: {height}}}));
  await layout(108);
  expect(flat(scroll().props.contentContainerStyle).paddingBottom).toBe(24 + 108 - 34);
  await type(336);
  await layout(78);
  expect(flat(area().props.style)).toMatchObject({position: 'absolute', bottom: 336, paddingBottom: 12});
  // The system adds the safe area by itself.
  expect(flat(scroll().props.contentContainerStyle).paddingBottom).toBe(24 + 78 + 336 - 34);
  expect(flat(root.props.style).paddingBottom).toBeUndefined();
  await act(async () => listeners.keyboardWillHide());
  expect(flat(area().props.style).bottom).toBe(0);
});
