// Customize your profile (mockup v2, Max 2026-12-16): one screen. The big photo circle first (a tap
// opens the platform photo sheet; iOS: the system action sheet with Take photo and Choose photo), a
// chip on it with the chosen icon on the colour, the Icon and Color rows, a pair chosen at the
// start. Without a photo: "Add a photo" and "Continue without a photo"; with one: "Continue" and
// "Change photo". Continue keeps the name, the photo and the icon and opens Welcome to Valu Wallet. No
// save drops the ID.
import React from 'react';
import {ActionSheetIOS} from 'react-native';
import {act, create} from 'react-test-renderer';
import RNFS from 'react-native-fs';

const mockState = {
  authentication: {
    activeAccount: {id: 'Bob Stones', accountHash: 'ab12cd34ef56'},
    accounts: [{id: 'Bob Stones', accountHash: 'ab12cd34ef56'}],
  },
};
const mockPick = jest.fn();
jest.mock('react-redux', () => ({useSelector: fn => fn(mockState), useStore: () => ({getState: () => mockState})}));
jest.mock('../../components/Layout', () => {
  const {View, Text} = require('react-native');
  return {
    DenseScreen: ({children, footer}) => (
      <View>
        {children}
        {footer}
      </View>
    ),
    FadeView: ({children}) => <View>{children}</View>,
    TopBar: () => null,
    useRevealOnFocus: () => () => {},
    BACK_SIZE: 44,
    useTopBarTop: () => 0,
    useBottomGap: () => 0,
    useColumnWidth: () => 360,
    ErrorText: ({children}) => (children ? <Text testID="error-text">{children}</Text> : null),
  };
});
jest.mock('../../components/Sheet', () => ({__esModule: true, default: () => null, SheetFrame: ({children}) => children}));
jest.mock('../../components/Icon', () => () => null);
jest.mock('../../components/useAfterDismiss', () => ({AFTER_DISMISS: 'dismiss', useAfterDismiss: () => ({after: (k, fn) => fn(), dismissed: () => {}})}));
jest.mock('../../cloud/openSettingsThen', () => ({openSettingsThen: jest.fn()}));
jest.mock('../profilePhoto', () => ({pickProfilePhoto: (...a) => mockPick(...a)}));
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

import CustomizeProfile, {ITEM, ITEM_GAP, PHOTO_ACTIONS, rowOffsetFor} from '../screens/CustomizeProfile';
import {readProfileLook, resetProfileLookCache, writeValuId} from '../../state/profileLook';
import {PROFILE_COLORS, PROFILE_EMOJIS, accountRows, placeholderIcon} from '../../accounts/accountList';

const HASH = 'ab12cd34ef56';
const pressable = (tree, id) => tree.root.findAll(n => n.props.testID === id && typeof n.props.onPress === 'function')[0];
const textOf = (tree, id) => {
  const node = tree.root.findAll(n => n.props.testID === id)[0];
  const flat = c => (Array.isArray(c) ? c.map(flat).join('') : typeof c === 'string' ? c : c?.props ? flat(c.props.children) : '');
  // The ID has invisible break points (credentials/breakableId.js).
  return node ? flat(node.props.children).replace(/\u200B/g, '') : null;
};

const navigationMock = () => ({
  replace: jest.fn(),
  navigate: jest.fn(),
  goBack: jest.fn(),
  isFocused: () => true,
  addListener: () => () => {},
});

const mount = async (Screen, navigation, params = {}) => {
  let tree;
  await act(async () => {
    tree = create(<Screen navigation={navigation} route={{params}} />);
  });
  await act(async () => {});
  return tree;
};

describe('Customize your profile', () => {
  let navigation;
  let tree;
  beforeEach(async () => {
    const AsyncStorage = require('@react-native-async-storage/async-storage');
    await AsyncStorage.clear();
    resetProfileLookCache();
    RNFS.DocumentDirectoryPath = '/docs';
    RNFS.exists.mockResolvedValue(true);
    RNFS.copyFile.mockReset().mockResolvedValue(undefined);
    RNFS.readDir.mockResolvedValue([]);
    RNFS.unlink.mockResolvedValue(undefined);
    mockPick.mockReset();
    navigation = navigationMock();
  });
  afterEach(() => tree && act(() => tree.unmount()));

  const checked = (id) => tree.root.findAll(n => n.props.testID === id && n.props.accessibilityState)[0].props.accessibilityState.checked;

  it('a pair is chosen at the start (the profile placeholder pair); the rows start with the six of Figma', async () => {
    tree = await mount(CustomizeProfile, navigation);
    const start = placeholderIcon(HASH);
    const emoji = PROFILE_EMOJIS.find(e => e.emoji === start.emoji);
    const color = PROFILE_COLORS.find(c => c.color === start.color);
    expect(checked(`icon-emoji-${emoji.label}`)).toBe(true);
    expect(checked(`icon-color-${color.label}`)).toBe(true);
    expect(PROFILE_EMOJIS.slice(0, 6).map(e => e.emoji)).toEqual(['🎮', '🚀', '⚽', '☕', '🧁', '🧵']);
    expect(tree.root.findAll(n => n.props.testID === 'profile-chip')).not.toHaveLength(0);
    // No photo: the main button adds one; the quiet one goes on without.
    expect(pressable(tree, 'profile-add-photo')).toBeDefined();
    expect(pressable(tree, 'profile-no-photo')).toBeDefined();
    expect(pressable(tree, 'profile-continue')).toBeUndefined();
  });

  it('each row scrolls to its chosen item once its content has a size, and only once (Android QA of mockup v2)', async () => {
    jest.spyOn(global, 'requestAnimationFrame').mockImplementation(fn => {
      fn();
      return 0;
    });
    try {
      tree = await mount(CustomizeProfile, navigation);
      const rowWidth = 360;
      const start = placeholderIcon(HASH);
      const index = [PROFILE_EMOJIS.findIndex(e => e.emoji === start.emoji), PROFILE_COLORS.findIndex(c => c.color === start.color)];
      const count = [PROFILE_EMOJIS.length, PROFILE_COLORS.length];
      let moved = 0;
      // The outermost node of each row (the host and mock layers below it carry the same props).
      ['Icon', 'Color'].forEach((label, i) => {
        const row = tree.root.findAll(n => n.props.horizontal === true && n.props.accessibilityLabel === label)[0];
        expect(row.props.contentOffset).toBeUndefined();
        const inner = tree.root.findAll(n => n.props.accessibilityLabel === label && n.instance && n.props.horizontal === true)[0].instance;
        inner.scrollTo = jest.fn();
        act(() => row.props.onLayout({nativeEvent: {layout: {width: rowWidth}}}));
        act(() => row.props.onContentSizeChange(2000, 68));
        act(() => row.props.onContentSizeChange(2100, 68));
        const x = rowOffsetFor({index: index[i], count: count[i], rowWidth});
        if (x > 0) expect(inner.scrollTo.mock.calls).toEqual([[{x, animated: false}]]);
        else expect(inner.scrollTo).not.toHaveBeenCalled();
        moved += x > 0 ? 1 : 0;
      });
      // The test profile's pair is not at the start of both rows.
      expect(moved).toBeGreaterThan(0);
    } finally {
      global.requestAnimationFrame.mockRestore();
    }
  });

  it('"Continue without a photo" keeps the name and the chosen icon and opens Welcome to Valu Wallet; the ID stays', async () => {
    await writeValuId(HASH, {fqn: 'bob_stones_4821.valuid@', label: 'bob_stones_4821', identityAddress: 'iX', network: 'VRSCTEST', status: 'registering'});
    tree = await mount(CustomizeProfile, navigation);
    act(() => pressable(tree, 'icon-emoji-Rocket').props.onPress());
    act(() => pressable(tree, 'icon-color-Teal').props.onPress());
    expect(checked('icon-emoji-Rocket')).toBe(true);
    await act(async () => pressable(tree, 'profile-no-photo').props.onPress());
    expect(navigation.navigate).toHaveBeenCalledWith('WelcomeValuMe');
    resetProfileLookCache();
    const look = await readProfileLook(HASH);
    expect(look.name).toBe('Bob Stones');
    expect(look.icon).toEqual({emoji: '🚀', color: '#5DB9BA'});
    expect(look.photo).toBeNull();
    expect(look.valuId.fqn).toBe('bob_stones_4821.valuid@');
    expect(accountRows(mockState.authentication.accounts, HASH, {}, {[HASH]: look})[0].icon).toEqual({emoji: '🚀', color: '#5DB9BA'});
  });

  it('the photo circle and "Add a photo" open the iOS action sheet (Take photo, Choose photo); with a photo: Continue and Change photo', async () => {
    const sheet = jest.spyOn(ActionSheetIOS, 'showActionSheetWithOptions').mockImplementation((opts, cb) => cb(1));
    mockPick.mockResolvedValue({uri: 'file:///tmp/pick.jpg'});
    tree = await mount(CustomizeProfile, navigation);
    expect(PHOTO_ACTIONS.map(a => a.title)).toEqual(['Take photo', 'Choose photo']);
    await act(async () => pressable(tree, 'profile-photo-circle').props.onPress());
    expect(sheet.mock.calls[0][0].options).toEqual(['Take photo', 'Choose photo', 'Cancel']);
    expect(mockPick).toHaveBeenCalledWith('library');
    await act(async () => {});
    expect(pressable(tree, 'profile-continue')).toBeDefined();
    expect(pressable(tree, 'profile-change-photo')).toBeDefined();
    const circle = tree.root.findAll(n => n.props.testID === 'profile-photo-circle' && n.props.accessibilityLabel)[0];
    expect(circle.props.accessibilityLabel).toBe('Change photo');
    await act(async () => pressable(tree, 'profile-continue').props.onPress());
    expect(navigation.navigate).toHaveBeenCalledWith('WelcomeValuMe');
    resetProfileLookCache();
    expect((await readProfileLook(HASH)).photo).toMatch(/^file:\/\/\/docs\/profilePhotos\/ab12cd34ef56-\d+\.jpg$/);
    sheet.mockRestore();
  });

  it('a failed save says so and stays', async () => {
    const AsyncStorage = require('@react-native-async-storage/async-storage');
    const spy = jest.spyOn(AsyncStorage, 'setItem').mockRejectedValueOnce(new Error('disk'));
    tree = await mount(CustomizeProfile, navigation);
    await act(async () => pressable(tree, 'profile-no-photo').props.onPress());
    expect(textOf(tree, 'error-text')).toBe('Your profile was not saved. Try again.');
    expect(navigation.navigate).not.toHaveBeenCalled();
    spy.mockRestore();
  });
});

// iOS QA of mockup v2: the preselected icon and colour were off screen on the first view. Each row
// starts scrolled so the chosen item shows, in the middle of the row when it can.
describe('rowOffsetFor (the start position of the Icon and Color rows)', () => {
  const count = 20;
  const rowWidth = 375;
  const content = 20 * 2 + count * ITEM + (count - 1) * ITEM_GAP;

  it('the first items need no scroll; an unknown width gives 0', () => {
    expect(rowOffsetFor({index: 0, count, rowWidth})).toBe(0);
    expect(rowOffsetFor({index: 1, count, rowWidth})).toBe(0);
    expect(rowOffsetFor({index: 8, count, rowWidth: 0})).toBe(0);
    expect(rowOffsetFor({index: -1, count, rowWidth})).toBe(0);
  });

  it('a later item is centred, so it and its check mark are in view', () => {
    const x = rowOffsetFor({index: 8, count, rowWidth});
    const left = 20 + 8 * (ITEM + ITEM_GAP) - x;
    expect(left).toBeGreaterThanOrEqual(0);
    expect(left + ITEM).toBeLessThanOrEqual(rowWidth);
    expect(Math.abs(left + ITEM / 2 - rowWidth / 2)).toBeLessThanOrEqual(1);
  });

  it('the last item: the row scrolls to its end, not past it', () => {
    const x = rowOffsetFor({index: count - 1, count, rowWidth});
    expect(x).toBe(content - rowWidth);
  });
});

