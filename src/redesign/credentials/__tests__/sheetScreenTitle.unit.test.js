// iosTitle false (the credential view): iOS shows no title text and one close control; the title
// stays the screen reader name of the sheet. iOS 26 and later: in the system bar's title view.
// iOS 15.1 to 18: an empty header element in the row the screen draws.
jest.mock('react-native-safe-area-context', () => ({useSafeAreaInsets: () => ({top: 0, bottom: 0, left: 0, right: 0})}));
jest.mock('../../components/Layout', () => ({BACK_SIZE: 44, BackButton: () => null, SheetConfirmButton: () => null}));
let mockSystemBar = false;
jest.mock('../../components/nativeSheet', () => ({
  ...jest.requireActual('../../components/nativeSheet'),
  NATIVE_SHEET: true,
  get SYSTEM_BAR() {
    return mockSystemBar;
  },
}));

import React from 'react';
import {Platform, Text, View} from 'react-native';
import {act, create} from 'react-test-renderer';
import {NavigationContext} from '@react-navigation/native';
import SheetScreen from '../SheetScreen';

const fakeNavigation = () => ({isFocused: () => true, addListener: () => () => {}, setOptions: jest.fn()});

// The jest preset runs as iOS (the title is centred, not next to the X).
const load = systemBar => {
  mockSystemBar = systemBar;
  return SheetScreen;
};

const render = async (Screen, props, navigation) => {
  let tree;
  await act(async () => {
    tree = create(
      <NavigationContext.Provider value={navigation}>
        <Screen title="Pass" onClose={jest.fn()} testID="credential-detail" {...props} />
      </NavigationContext.Provider>,
    );
  });
  return tree;
};

const shownTitles = tree => tree.root.findAll(n => n.type === Text && n.props.children === 'Pass');

describe('SheetScreen iosTitle', () => {
  it('runs as iOS', () => expect(Platform.OS).toBe('ios'));

  it('iOS 26: the system bar has no title text, one xmark, and a header named by the title', async () => {
    const Screen = load(true);
    const navigation = fakeNavigation();
    const tree = await render(Screen, {iosTitle: false}, navigation);
    const options = navigation.setOptions.mock.calls.at(-1)[0];
    expect(options.title).toBe('Pass');
    expect(options.unstable_headerLeftItems()).toHaveLength(1);
    const titleView = options.headerTitle({children: 'Pass'});
    expect(titleView.type).toBe(View);
    expect(titleView.props).toMatchObject({accessible: true, accessibilityRole: 'header', accessibilityLabel: 'Pass'});
    expect(titleView.props.children).toBeUndefined();
    // The screen draws no row of its own: no second close control, no title text.
    expect(shownTitles(tree)).toHaveLength(0);
    expect(tree.root.findAll(n => n.props.testID === 'credential-detail-title')).toHaveLength(0);
  });

  it('iOS 26 with the title: the system bar shows the title as text', async () => {
    const Screen = load(true);
    const navigation = fakeNavigation();
    await render(Screen, {}, navigation);
    const options = navigation.setOptions.mock.calls.at(-1)[0];
    expect(options.title).toBe('Pass');
    expect(options.headerTitle).toBeUndefined();
  });

  it('iOS before 26: the drawn row has an empty header element named by the title', async () => {
    const Screen = load(false);
    const navigation = fakeNavigation();
    const tree = await render(Screen, {iosTitle: false}, navigation);
    expect(navigation.setOptions).not.toHaveBeenCalled();
    expect(shownTitles(tree)).toHaveLength(0);
    const place = tree.root.find(n => n.type === View && n.props.testID === 'credential-detail-title');
    expect(place.props).toMatchObject({accessible: true, accessibilityRole: 'header', accessibilityLabel: 'Pass'});
  });
});
