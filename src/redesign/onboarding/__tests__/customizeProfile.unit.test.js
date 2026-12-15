// Customize your profile ("I'm new to Valu", Figma ap-18 to ap-20; Max 2026-12-15): the name the
// user types is the shown name of the profile (the stored name stays the default one); Skip goes on
// without a photo and keeps the name and the icon; an empty name does not go on; a picked photo is
// kept and shows in "Select profile". The look is cleared with the account's records. The free ID:
// the exact full ID shows under the field, Continue claims that one, a refusal shows at the field
// with new digits, and a name with no letter or number gives no ID.
import React from 'react';
import {act, create} from 'react-test-renderer';
import RNFS from 'react-native-fs';

const mockState = {
  authentication: {
    activeAccount: {id: 'My profile', accountHash: 'ab12cd34ef56'},
    accounts: [{id: 'My profile', accountHash: 'ab12cd34ef56'}],
  },
};
const mockPick = jest.fn();
const mockCheck = jest.fn();
const mockClaim = jest.fn();
const mockDigits = jest.fn();
jest.mock('react-redux', () => ({useSelector: fn => fn(mockState), useStore: () => ({getState: () => mockState})}));
jest.mock('../../credentials/freeValuId', () => ({
  ...jest.requireActual('../../credentials/freeValuId'),
  randomIdDigits: () => mockDigits(),
  checkFreeId: (...a) => mockCheck(...a),
  claimFreeValuId: (...a) => mockClaim(...a),
}));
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
    ErrorText: ({children}) => (children ? <Text testID="error-text">{children}</Text> : null),
    useRevealOnFocus: extra => () => mockReveal(extra),
  };
});
const mockReveal = jest.fn();
jest.mock('../../components/Sheet', () => ({__esModule: true, default: () => null, SheetFrame: ({children}) => children}));
jest.mock('../../components/Icon', () => () => null);
jest.mock('../../components/useAfterDismiss', () => ({AFTER_DISMISS: 'dismiss', useAfterDismiss: () => ({after: (k, fn) => fn(), dismissed: () => {}})}));
jest.mock('../../cloud/openSettingsThen', () => ({openSettingsThen: jest.fn()}));
jest.mock('../profilePhoto', () => ({pickProfilePhoto: (...a) => mockPick(...a)}));
jest.mock('../../accounts/AccountUi', () => ({ProfileIcon: () => null, GradientOutline: () => null, ProfilePhoto: () => null}));

import CustomizeProfile from '../screens/CustomizeProfile';
import {clearProfileLook, readProfileLook, resetProfileLookCache} from '../../state/profileLook';
import {accountRows} from '../../accounts/accountList';

const HASH = 'ab12cd34ef56';
const byTestID = (tree, id) => tree.root.findAll(n => n.props.testID === id && typeof n.props.onPress === 'function')[0];
const input = tree => tree.root.findAll(n => n.props.testID === 'profile-name-input' && typeof n.props.onChangeText === 'function')[0];

const navigationMock = () => ({
  replace: jest.fn(),
  navigate: jest.fn(),
  isFocused: () => true,
  addListener: () => () => {},
});

describe('Customize your profile', () => {
  let tree;
  let navigation;
  beforeEach(async () => {
    const AsyncStorage = require('@react-native-async-storage/async-storage');
    await AsyncStorage.clear();
    resetProfileLookCache();
    RNFS.DocumentDirectoryPath = '/docs';
    RNFS.exists.mockResolvedValue(true);
    RNFS.copyFile.mockReset();
    RNFS.copyFile.mockResolvedValue(undefined);
    RNFS.readDir.mockResolvedValue([]);
    RNFS.unlink.mockResolvedValue(undefined);
    mockPick.mockReset();
    mockCheck.mockReset().mockResolvedValue(undefined);
    mockClaim.mockReset().mockImplementation(async label => ({
      fqn: `${label}.valuid@`,
      label,
      identityAddress: 'iNewId',
      network: 'VRSCTEST',
    }));
    mockDigits.mockReset().mockResolvedValueOnce('4821').mockResolvedValue('7302');
    navigation = navigationMock();
    await act(async () => {
      tree = create(<CustomizeProfile navigation={navigation} route={{params: {}}} />);
    });
  });
  afterEach(() => act(() => tree.unmount()));

  it('starts with the default name; Skip keeps the name the user typed and goes on to Welcome to ValuMe', async () => {
    expect(input(tree).props.value).toBe('My profile');
    act(() => input(tree).props.onChangeText('Penelope'));
    await act(async () => byTestID(tree, 'profile-skip').props.onPress());
    expect(navigation.replace).toHaveBeenCalledWith('WelcomeValuMe');
    const look = await readProfileLook(HASH);
    expect(look).toEqual({name: 'Penelope', icon: null, photo: null, valuId: null});
    // Skip claims no ID.
    expect(mockClaim).not.toHaveBeenCalled();
    // "Select profile" shows the chosen name, the stored name stays the key.
    const [row] = accountRows(mockState.authentication.accounts, HASH, {}, {[HASH]: look});
    expect(row.name).toBe('Penelope');
    expect(row.accountHash).toBe(HASH);
  });

  it('an empty name does not go on and says what to do', async () => {
    act(() => input(tree).props.onChangeText('   '));
    await act(async () => byTestID(tree, 'profile-skip').props.onPress());
    expect(navigation.replace).not.toHaveBeenCalled();
    expect(tree.root.findByProps({testID: 'error-text'}).props.children).toBe('Enter a name for your profile.');
    expect(await readProfileLook(HASH)).toBeNull();
  });

  it('a picked photo is kept in the app folder; Continue saves it; removing the account clears the look', async () => {
    mockPick.mockResolvedValue({uri: 'file:///tmp/picked.jpg'});
    await act(async () => byTestID(tree, 'profile-choose-photo').props.onPress());
    await act(async () => byTestID(tree, 'profile-photo-library').props.onPress());
    expect(mockPick).toHaveBeenCalledWith('library');
    expect(RNFS.copyFile).toHaveBeenCalledWith('/tmp/picked.jpg', expect.stringMatching(/^\/docs\/profilePhotos\/ab12cd34ef56-\d+\.jpg$/));
    // With a photo: "Change photo" under it.
    expect(byTestID(tree, 'profile-change-photo')).toBeDefined();
    await act(async () => byTestID(tree, 'profile-continue').props.onPress());
    expect(navigation.replace).toHaveBeenCalledWith('WelcomeValuMe');
    const look = await readProfileLook(HASH);
    expect(look.photo).toMatch(/^file:\/\/\/docs\/profilePhotos\/ab12cd34ef56-\d+\.jpg$/);
    expect(accountRows(mockState.authentication.accounts, HASH, {}, {[HASH]: look})[0].photo).toBe(look.photo);

    await clearProfileLook(HASH);
    expect(await readProfileLook(HASH)).toBeNull();
  });

  it('a refused camera permission shows the Settings sheet and saves nothing', async () => {
    mockPick.mockResolvedValue({error: 'denied'});
    await act(async () => byTestID(tree, 'profile-photo-camera').props.onPress());
    expect(RNFS.copyFile).not.toHaveBeenCalled();
    expect(byTestID(tree, 'profile-choose-photo')).toBeDefined();
    expect(navigation.replace).not.toHaveBeenCalled();
  });

  it('focus on the name keeps the free ID preview in view with the keyboard open (a short phone)', () => {
    act(() => input(tree).props.onFocus());
    expect(mockReveal).toHaveBeenCalledWith(72);
  });

  it('shows the exact free ID under the field; Continue claims that ID and goes on with it registering', async () => {
    act(() => input(tree).props.onChangeText('Bob Stones'));
    const idText = () => tree.root.findAll(n => n.props.testID === 'profile-free-id-text' && typeof n.props.children === 'string')[0];
    expect(idText().props.children).toBe('bob_stones_4821.valuid@');
    // The digits stay while the user types.
    act(() => input(tree).props.onChangeText('Bob Stone'));
    expect(idText().props.children).toBe('bob_stone_4821.valuid@');
    await act(async () => byTestID(tree, 'profile-continue').props.onPress());
    expect(mockCheck).toHaveBeenCalledWith('bob_stone_4821');
    expect(mockClaim).toHaveBeenCalledWith('bob_stone_4821', expect.anything());
    expect(navigation.replace).toHaveBeenCalledWith('WelcomeValuMe');
    const look = await readProfileLook(HASH);
    // The shown name keeps what the user typed.
    expect(look.name).toBe('Bob Stone');
    expect(look.valuId).toEqual({fqn: 'bob_stone_4821.valuid@', label: 'bob_stone_4821', identityAddress: 'iNewId', network: 'VRSCTEST', status: 'registering'});
  });

  it('a refused name (banned or taken) shows one plain message at the field and new digits; nothing is claimed', async () => {
    act(() => input(tree).props.onChangeText('Patricia'));
    const err = new Error('This name is not available. Try another name.');
    err.refusal = 'unavailable';
    mockCheck.mockRejectedValueOnce(err);
    await act(async () => byTestID(tree, 'profile-continue').props.onPress());
    expect(mockClaim).not.toHaveBeenCalled();
    expect(navigation.replace).not.toHaveBeenCalled();
    expect(tree.root.findByProps({testID: 'error-text'}).props.children).toBe('This name is not available. Try another name.');
    const idText = tree.root.findAll(n => n.props.testID === 'profile-free-id-text' && typeof n.props.children === 'string')[0];
    expect(idText.props.children).toBe('patricia_7302.valuid@');
  });

  it('a name with no letter or number: Continue is off with a hint; Skip still goes on', async () => {
    act(() => input(tree).props.onChangeText('☕ !!'));
    const continueButton = tree.root.findAll(n => n.props.testID === 'profile-continue' && n.props.accessibilityState)[0];
    expect(continueButton.props.accessibilityState.disabled).toBe(true);
    expect(tree.root.findAll(n => n.props.testID === 'profile-free-id-hint').length).toBeGreaterThan(0);
    await act(async () => byTestID(tree, 'profile-skip').props.onPress());
    expect(navigation.replace).toHaveBeenCalledWith('WelcomeValuMe');
  });

  it('a claimed ID is never dropped or claimed twice: a failed save, then Skip, keeps it', async () => {
    const AsyncStorage = require('@react-native-async-storage/async-storage');
    const setItem = jest.spyOn(AsyncStorage, 'setItem').mockRejectedValueOnce(new Error('disk full'));
    await act(async () => byTestID(tree, 'profile-continue').props.onPress());
    expect(mockClaim).toHaveBeenCalledTimes(1);
    expect(navigation.replace).not.toHaveBeenCalled();
    expect(tree.root.findByProps({testID: 'error-text'}).props.children).toBe('Your profile was not saved. Try again.');
    // The name is fixed now; Skip saves the ID that was claimed.
    expect(input(tree).props.editable).toBe(false);
    await act(async () => byTestID(tree, 'profile-skip').props.onPress());
    expect(mockClaim).toHaveBeenCalledTimes(1);
    expect((await readProfileLook(HASH)).valuId).toMatchObject({fqn: 'my_profile_4821.valuid@', status: 'registering'});
    setItem.mockRestore();
  });
});
