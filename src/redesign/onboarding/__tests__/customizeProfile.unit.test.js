// Customize your profile (Figma B1 to B5; Max's review 2026-12-15): the Valu ID is not the profile
// name. The name (default: the stored name, the ID name in readable form) can be edited; the Valu
// ID shows read-only under it with "Registering"; a refused claim offers another Valu ID. "Choose
// photo" opens the platform sheet (iOS: the system action sheet, no "Generate with ValuGuru"); with
// a photo the buttons are Continue and Change photo. Continue and Skip keep the name and the photo
// and open the icon step, whose rows start with the six of Figma and whose "Choose" keeps the icon
// and opens Welcome to ValuMe. No save drops the ID.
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

import CustomizeProfile, {PHOTO_ACTIONS} from '../screens/CustomizeProfile';
import ChooseProfileIcon from '../screens/ChooseProfileIcon';
import {readProfileLook, resetProfileLookCache, writeValuId} from '../../state/profileLook';
import {PROFILE_COLORS, PROFILE_EMOJIS, accountRows} from '../../accounts/accountList';

const HASH = 'ab12cd34ef56';
const pressable = (tree, id) => tree.root.findAll(n => n.props.testID === id && typeof n.props.onPress === 'function')[0];
const textOf = (tree, id) => {
  const node = tree.root.findAll(n => n.props.testID === id)[0];
  const flat = c => (Array.isArray(c) ? c.map(flat).join('') : typeof c === 'string' ? c : c?.props ? flat(c.props.children) : '');
  // The ID has invisible break points (credentials/breakableId.js).
  return node ? flat(node.props.children).replace(/\u200B/g, '') : null;
};
const nameInput = tree => tree.root.findAll(n => n.props.testID === 'profile-name-input' && typeof n.props.onChangeText === 'function')[0];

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

describe('Customize your profile: photo step', () => {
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

  it('shows the profile name and, under it, the Valu ID read-only with "Registering"; the name edit leaves the ID', async () => {
    await writeValuId(HASH, {fqn: 'bob_stones_4821.valuid@', label: 'bob_stones_4821', identityAddress: 'iX', network: 'VRSCTEST', status: 'registering'});
    tree = await mount(CustomizeProfile, navigation);
    expect(textOf(tree, 'profile-name')).toBe('Bob Stones');
    expect(textOf(tree, 'profile-valu-id')).toContain('bob_stones_4821.valuid@');
    expect(textOf(tree, 'profile-valu-id-status')).toBe('Registering');
    // The ID has no field: it cannot be edited here.
    expect(tree.root.findAll(n => n.props.value === 'bob_stones_4821.valuid@')).toHaveLength(0);
    act(() => pressable(tree, 'profile-name-edit').props.onPress());
    act(() => nameInput(tree).props.onChangeText('Robert'));
    act(() => nameInput(tree).props.onSubmitEditing());
    expect(textOf(tree, 'profile-name')).toBe('Robert');
    await act(async () => pressable(tree, 'profile-skip').props.onPress());
    expect(navigation.navigate).toHaveBeenCalledWith('ChooseProfileIcon', {name: 'Robert'});
    const look = await readProfileLook(HASH);
    expect(look).toMatchObject({name: 'Robert', photo: null, valuId: {fqn: 'bob_stones_4821.valuid@', status: 'registering'}});
    // "Select profile" shows the chosen name and the ID as its second line; the stored name stays the key.
    const [row] = accountRows(mockState.authentication.accounts, HASH, {}, {[HASH]: look});
    expect(row.name).toBe('Robert');
    expect(row.valuId).toBe('bob_stones_4821.valuid@');
  });

  it('an empty name keeps the one before', async () => {
    tree = await mount(CustomizeProfile, navigation);
    act(() => pressable(tree, 'profile-name-edit').props.onPress());
    act(() => nameInput(tree).props.onChangeText('   '));
    act(() => nameInput(tree).props.onBlur());
    expect(textOf(tree, 'profile-name')).toBe('Bob Stones');
  });

  it('Choose photo opens the iOS action sheet with Take photo and Choose photo only; then Continue and Change photo', async () => {
    expect(PHOTO_ACTIONS.map(a => a.title)).toEqual(['Take photo', 'Choose photo']);
    const sheet = jest.spyOn(ActionSheetIOS, 'showActionSheetWithOptions').mockImplementation((opts, cb) => cb(1));
    mockPick.mockResolvedValue({uri: 'file:///tmp/picked.jpg'});
    tree = await mount(CustomizeProfile, navigation);
    expect(pressable(tree, 'profile-change-photo')).toBeUndefined();
    await act(async () => pressable(tree, 'profile-choose-photo').props.onPress());
    expect(sheet.mock.calls[0][0]).toMatchObject({options: ['Take photo', 'Choose photo', 'Cancel'], cancelButtonIndex: 2, userInterfaceStyle: 'dark'});
    expect(sheet.mock.calls[0][0].options.join()).not.toMatch(/ValuGuru/);
    expect(mockPick).toHaveBeenCalledWith('library');
    expect(pressable(tree, 'profile-choose-photo')).toBeUndefined();
    expect(pressable(tree, 'profile-change-photo')).toBeDefined();
    await act(async () => pressable(tree, 'profile-continue').props.onPress());
    expect(navigation.navigate).toHaveBeenCalledWith('ChooseProfileIcon', {name: 'Bob Stones'});
    expect((await readProfileLook(HASH)).photo).toMatch(/^file:\/\/\/docs\/profilePhotos\/ab12cd34ef56-\d+\.jpg$/);
    sheet.mockRestore();
  });

  it('a refused claim shows its reason and "Choose another Valu ID" (Create your Valu ID in retry mode)', async () => {
    await writeValuId(HASH, {fqn: 'taken_4821.valuid@', label: 'taken_4821', identityAddress: 'iX', network: 'VRSCTEST', status: 'refused', refusal: 'unavailable'});
    tree = await mount(CustomizeProfile, navigation);
    expect(textOf(tree, 'profile-valu-id')).toBeNull();
    expect(tree.root.findAllByProps({testID: 'error-text'})[0].props.children).toBe('This name is not available. Try another name.');
    act(() => pressable(tree, 'profile-other-id').props.onPress());
    expect(navigation.navigate).toHaveBeenCalledWith('CreateValuId', {retry: true});
  });

  it('a refused camera permission shows the Settings sheet and saves nothing', async () => {
    const sheet = jest.spyOn(ActionSheetIOS, 'showActionSheetWithOptions').mockImplementation((opts, cb) => cb(0));
    mockPick.mockResolvedValue({error: 'denied'});
    tree = await mount(CustomizeProfile, navigation);
    await act(async () => pressable(tree, 'profile-choose-photo').props.onPress());
    expect(mockPick).toHaveBeenCalledWith('camera');
    expect(tree.root.findByProps({testID: 'profile-photo-error'}).props.visible).toBe(true);
    expect(await readProfileLook(HASH)).toBeNull();
    sheet.mockRestore();
  });
});

describe('Customize your profile: icon and colour step (Figma B4, B5)', () => {
  let navigation;
  let tree;
  beforeEach(async () => {
    const AsyncStorage = require('@react-native-async-storage/async-storage');
    await AsyncStorage.clear();
    resetProfileLookCache();
    navigation = navigationMock();
  });
  afterEach(() => tree && act(() => tree.unmount()));

  it('the rows start with the six of Figma, in order, then the rest of the app set; both scroll sideways', async () => {
    expect(PROFILE_EMOJIS.slice(0, 6).map(e => e.emoji)).toEqual(['🎮', '🚀', '⚽', '☕', '🧁', '🧵']);
    expect(PROFILE_COLORS.slice(0, 6).map(c => c.color)).toEqual(['#FF2651', '#FF6B1B', '#FFD56F', '#899BFF', '#5DB9BA', '#5DCFE6']);
    expect(PROFILE_EMOJIS.length).toBeGreaterThan(6);
    expect(PROFILE_COLORS.length).toBeGreaterThan(6);
    tree = await mount(ChooseProfileIcon, navigation, {name: 'Bob Stones'});
    const rows = tree.root.findAll(n => n.props.horizontal === true && n.props.accessibilityRole === 'radiogroup', {deep: false});
    expect(rows.map(r => r.props.accessibilityLabel)).toEqual(['Icon', 'Color']);
    const radios = tree.root.findAll(n => n.props.accessibilityRole === 'radio' && typeof n.props.onPress === 'function');
    expect(radios.map(r => r.props.accessibilityLabel).slice(0, 6)).toEqual(['Game controller', 'Rocket', 'Football', 'Coffee', 'Cupcake', 'Thread']);
  });

  it('Choose is off until both are chosen; it keeps the icon with the name and photo, never the ID, and opens Welcome to ValuMe', async () => {
    await writeValuId(HASH, {fqn: 'bob_4821.valuid@', label: 'bob_4821', identityAddress: 'iX', network: 'VRSCTEST', status: 'registering'});
    const {saveProfileLook} = require('../../state/profileLook');
    await saveProfileLook(HASH, {name: 'Robert', icon: null, photo: null});
    tree = await mount(ChooseProfileIcon, navigation, {name: 'Robert'});
    expect(textOf(tree, 'profile-valu-id')).toContain('bob_4821.valuid@');
    const choose = () => tree.root.findAll(n => n.props.testID === 'icon-choose' && n.props.accessibilityState)[0];
    expect(choose().props.accessibilityState.disabled).toBe(true);
    act(() => pressable(tree, 'icon-emoji-Coffee').props.onPress());
    expect(choose().props.accessibilityState.disabled).toBe(true);
    act(() => pressable(tree, 'icon-color-Teal').props.onPress());
    expect(tree.root.findAll(n => n.props.testID === 'icon-emoji-Coffee-check').length).toBeGreaterThan(0);
    expect(tree.root.findAll(n => n.props.testID === 'icon-color-Teal-check').length).toBeGreaterThan(0);
    expect(choose().props.accessibilityState.disabled).toBe(false);
    await act(async () => choose().props.onPress());
    expect(navigation.replace).toHaveBeenCalledWith('WelcomeValuMe');
    expect(await readProfileLook(HASH)).toMatchObject({
      name: 'Robert',
      icon: {emoji: '☕', color: '#5DB9BA'},
      valuId: {fqn: 'bob_4821.valuid@', status: 'registering'},
    });
  });
});
