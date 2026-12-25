// Edit profile on Android (360 x 640): the Name group is scrolled above the keyboard from the layout,
// not from Keyboard.isVisible(); the Name field keeps the normal text keyboard. Its own file: the
// page reads Platform.OS when it loads.
import React from 'react';
import {Keyboard, Platform, ScrollView} from 'react-native';
import {act, create} from 'react-test-renderer';

const HASH = 'ab12cd34ef56';
const PHOTO = `file:///docs/profilePhotos/${HASH}-1.jpg`;
const ICON = {emoji: '🚀', color: '#899BFF'};
const mockState = {
  authentication: {
    activeAccount: {id: 'Profile 1', accountHash: HASH},
    accounts: [
      {id: 'Profile 1', accountHash: HASH},
      {id: 'Profile 2', accountHash: 'ff00ff00ff00'},
    ],
  },
};
const mockLooks = {[HASH]: {name: 'Profile 1', icon: ICON, photo: PHOTO, valuId: {fqn: 'rowan_vale.valuid@', status: 'registered'}}};
const mockSave = jest.fn();

jest.mock('react-redux', () => ({useSelector: fn => fn(mockState)}));
jest.mock('react-native-safe-area-context', () => ({useSafeAreaInsets: () => ({top: 0, bottom: 0, left: 0, right: 0})}));
jest.mock('../../../hooks/useObjectSelector', () => ({useObjectSelector: fn => fn(mockState)}));
jest.mock('@react-navigation/native', () => ({
  usePreventRemove: () => {},
}));
jest.mock('../../state/profileLook', () => ({
  useProfileLooks: () => mockLooks,
  keepPickedPhoto: jest.fn(),
  discardPhoto: jest.fn(),
}));
jest.mock('../profileRename', () => ({saveProfileEdit: (...a) => mockSave(...a)}));
jest.mock('../../onboarding/profilePhoto', () => ({pickProfilePhoto: jest.fn(), cropProfilePhoto: jest.fn(), cleanCrop: jest.fn()}));
jest.mock('../../onboarding/screens/CustomizeProfile', () => ({IconColorRows: () => null}));
jest.mock('../../onboarding/import/ImportWaySheet', () => ({RowTile: () => null, WaySheetTitle: () => null, useSheetStyles: () => ({})}));
jest.mock('../../components/Sheet', () => ({SheetFrame: () => null}));
jest.mock('../../components/useAfterDismiss', () => ({AFTER_DISMISS: 1, useAfterDismiss: () => ({after: (k, fn) => fn(), dismissed: () => {}})}));
jest.mock('../../cloud/openSettingsThen', () => ({openSettingsThen: jest.fn()}));
jest.mock('../../components/Icon', () => () => null);
jest.mock('../../components/Layout', () => {
  const {Text} = require('react-native');
  return {
    BACK_LEFT_ANDROID: 20,
    BackButton: () => null,
    HeaderButton: () => null,
    useTopBarTop: () => 0,
    ErrorText: ({children}) => (children ? <Text testID="error-text">{children}</Text> : null),
  };
});
jest.mock('../../credentials/SheetScreen', () => {
  const {Pressable, Text, View} = require('react-native');
  return ({children, confirm, onClose}) => (
    <View>
      <Pressable testID="sheet-cancel" onPress={onClose} />
      <Pressable testID="sheet-done" onPress={confirm.onPress} accessibilityState={{disabled: confirm.disabled}}>
        <Text>{confirm.label}</Text>
      </Pressable>
      {children}
    </View>
  );
});

Platform.OS = 'android';
// Platform.select of the iOS file ignores Platform.OS.
Platform.select = spec => ('android' in spec ? spec.android : spec.default);

describe('Edit profile page (Android, 360 x 640)', () => {
  const EditProfile = require('../EditProfile').default;

  beforeEach(() => {
    jest.clearAllMocks();
  });

  const renderAndroid = () => {
    const handlers = {};
    jest.spyOn(Keyboard, 'addListener').mockImplementation((name, fn) => {
      handlers[name] = fn;
      return {remove: jest.fn()};
    });
    // Android: React Native's own Keyboard.isVisible() is always false (the old UI removes its
    // listeners); the page must not depend on it.
    jest.spyOn(Keyboard, 'isVisible').mockReturnValue(false);
    let tree;
    act(() => {
      tree = create(<EditProfile navigation={{goBack: jest.fn(), dispatch: jest.fn()}} />);
    });
    // The scroll area starts at 76 and ends at the keyboard top (312).
    const scrollView = tree.root.findByType(ScrollView);
    scrollView.instance.measureInWindow = cb => cb(0, 76, 360, 236);
    return {tree, scrollTo: scrollView.instance.scrollTo, scroll: scrollView, handlers};
  };

  it('scrolls the Name group above the keyboard although Keyboard.isVisible() says no', () => {
    jest.useFakeTimers();
    const {tree, scrollTo, scroll, handlers} = renderAndroid();
    // The group: 254 to 366 in the content. The page, at the keyboard top, leaves 236 for the scroll.
    const group = tree.root.findAll(n => n.props.collapsable === false && typeof n.props.onLayout === 'function')[0];
    act(() => group.props.onLayout({nativeEvent: {layout: {x: 0, y: 254, width: 320, height: 112}}}));
    act(() => handlers.keyboardDidShow({endCoordinates: {height: 304, screenY: 312}}));
    act(() => scroll.props.onLayout({nativeEvent: {layout: {x: 0, y: 76, width: 360, height: 236}}}));
    act(() => {
      jest.advanceTimersByTime(200);
    });
    // 366 + 16 room - 236 visible = 146 to scroll.
    expect(scrollTo).toHaveBeenCalledWith({y: 146, animated: true});
    jest.useRealTimers();
  });

  it('keeps the normal text keyboard: no visible-password type, no spellCheck off', () => {
    const {tree} = renderAndroid();
    const input = tree.root.findByProps({testID: 'edit-profile-name'});
    expect(input.props.keyboardType).toBeUndefined();
    expect(input.props.spellCheck).toBeUndefined();
    expect(input.props.autoComplete).toBe('off');
    expect(input.props.importantForAutofill).toBe('no');
  });
});
