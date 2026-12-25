// Edit profile (Max 2026-12-17): Done (iOS) / Save (Android) is off until something changes and
// while the name is empty or taken; Cancel with changes asks "Discard changes?"; Remove photo goes
// back to the letter placeholder; the name limit is 16. The storage side (a rename keeps the
// account id) is in profileRename.unit.test.js.
import React from 'react';
import {Appearance, ActionSheetIOS, Alert} from 'react-native';
import {act, create} from 'react-test-renderer';
import {PROFILE_NAME_MAX} from '../../logic/profileName';
import {EDIT_COPY, askDiscard, editState, nameFooter, photoActions, revealOffset} from '../profileEdit';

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
let mockPrevent = null;

jest.mock('react-redux', () => ({useSelector: fn => fn(mockState)}));
jest.mock('react-native-safe-area-context', () => ({useSafeAreaInsets: () => ({top: 0, bottom: 0, left: 0, right: 0})}));
jest.mock('../../../hooks/useObjectSelector', () => ({useObjectSelector: fn => fn(mockState)}));
jest.mock('@react-navigation/native', () => ({
  usePreventRemove: (prevent, callback) => {
    mockPrevent = {prevent, callback};
  },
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

describe('the Done / Save rule', () => {
  const start = {icon: ICON, photo: PHOTO};
  const base = {current: 'Profile 1', others: ['Profile 2'], start, now: start};

  it('is off until something changes', () => {
    expect(editState(base)).toMatchObject({dirty: false, canSave: false, nameError: null});
    // Spaces at both ends are no change.
    expect(editState({...base, value: '  Profile 1 '}).dirty).toBe(false);
    expect(editState({...base, value: 'Main profile'}).canSave).toBe(true);
    expect(editState({...base, now: {icon: {...ICON, color: '#FF2651'}, photo: PHOTO}}).canSave).toBe(true);
    // Remove photo is a change.
    expect(editState({...base, now: {icon: ICON, photo: null}}).canSave).toBe(true);
  });

  it('is off for an empty or taken name, and while a save runs', () => {
    expect(editState({...base, value: '   '})).toMatchObject({dirty: true, canSave: false, nameError: 'empty'});
    expect(editState({...base, value: 'Profile 2'})).toMatchObject({canSave: false, nameError: 'duplicate'});
    expect(editState({...base, value: 'Main', busy: true}).canSave).toBe(false);
    // A refused save keeps it off until the name changes.
    expect(editState({...base, value: 'Main', error: 'duplicate'})).toMatchObject({canSave: false, nameError: 'duplicate'});
  });

  it('takes 16 characters; a longer name of the older rule passes while it is unchanged', () => {
    expect(PROFILE_NAME_MAX).toBe(16);
    expect(editState({...base, value: 'Wedding week pot'}).canSave).toBe(true);
    expect(editState({...base, value: 'Wedding week pots'})).toMatchObject({canSave: false, nameError: 'tooLong'});
    // Spaces at both ends of a kept name are no change.
    expect(editState({...base, current: ' Main ', value: null}).dirty).toBe(false);
    const old = {...base, current: 'A name from the older longer rule'};
    expect(editState({...old, now: {icon: {...ICON, emoji: '⚽'}, photo: PHOTO}}).canSave).toBe(true);
  });
});

describe('the text under the Name field', () => {
  it('iOS: the help text, the count at 16, the error in its place; no message for an empty name', () => {
    expect(nameFooter({ios: true, raw: 'Profile 1', nameError: null})).toEqual({error: null, help: 'Only you see this name.', count: null});
    expect(nameFooter({ios: true, raw: 'Wedding week pot', nameError: null}).help).toBe('16 of 16 characters. Only you see this name.');
    expect(nameFooter({ios: true, raw: '', nameError: 'empty'}).error).toBeNull();
    expect(nameFooter({ios: true, raw: 'Profile 2', nameError: 'duplicate'}).error).toBe(EDIT_COPY.duplicate);
  });

  it('Android: the count under the field; "Enter a name." for an empty name', () => {
    expect(nameFooter({ios: false, raw: 'Profile 1', nameError: null})).toEqual({error: null, help: 'Only you see this name.', count: '9/16'});
    expect(nameFooter({ios: false, raw: '', nameError: 'empty'})).toEqual({error: 'Enter a name.', help: null, count: '0/16'});
  });
});

describe('Discard changes?', () => {
  it('asks with the native alert; only "Discard changes" leaves', () => {
    const alert = jest.fn();
    const onDiscard = jest.fn();
    askDiscard(alert, onDiscard);
    const [title, , buttons] = alert.mock.calls[0];
    expect(title).toBe('Discard changes?');
    expect(buttons.map(b => [b.text, b.style])).toEqual([
      ['Keep editing', 'cancel'],
      ['Discard changes', 'destructive'],
    ]);
    expect(onDiscard).not.toHaveBeenCalled();
    buttons[1].onPress();
    expect(onDiscard).toHaveBeenCalledTimes(1);
  });

  it('offers Remove photo only when there is a photo', () => {
    expect(photoActions(false).map(a => a.key)).toEqual(['camera', 'library']);
    expect(photoActions(true).map(a => a.key)).toEqual(['camera', 'library', 'remove']);
  });
});

describe('the letter placeholder', () => {
  const {ProfilePhoto} = jest.requireActual('../AccountUi');
  it('shows the first letter of the name without a photo, the photo with one', () => {
    let tree;
    act(() => {
      tree = create(<ProfilePhoto size={40} uri={null} name="main profile" />);
    });
    expect(tree.root.findAllByProps({testID: 'profile-photo-placeholder'}).length).toBeGreaterThan(0);
    expect(tree.root.findByProps({testID: 'profile-photo-letter'}).props.children).toBe('M');
    act(() => tree.update(<ProfilePhoto size={40} uri={PHOTO} name="main profile" />));
    expect(tree.root.findAllByProps({testID: 'profile-photo-placeholder'})).toHaveLength(0);
  });
});

describe('Edit profile page (iOS)', () => {
  const EditProfile = require('../EditProfile').default;
  const navigation = {goBack: jest.fn(), dispatch: jest.fn()};
  const render = () => {
    let tree;
    act(() => {
      tree = create(<EditProfile navigation={navigation} />);
    });
    return tree;
  };
  const doneOff = tree => tree.root.findByProps({testID: 'sheet-done'}).props.accessibilityState.disabled;

  beforeEach(() => {
    jest.clearAllMocks();
    mockSave.mockResolvedValue({name: 'Profile 1', status: 'same'});
  });

  it('Remove photo shows the letter placeholder, turns Done on and saves no photo', async () => {
    const sheet = jest.spyOn(ActionSheetIOS, 'showActionSheetWithOptions').mockImplementation((options, done) => {
      expect(options.options).toEqual(['Take photo', 'Choose photo', 'Remove photo', 'Cancel']);
      expect(options.destructiveButtonIndex).toBe(2);
      done(2);
    });
    const tree = render();
    expect(doneOff(tree)).toBe(true);
    expect(tree.root.findAllByProps({testID: 'profile-photo'}).length).toBeGreaterThan(0);
    act(() => tree.root.findByProps({testID: 'edit-profile-photo'}).props.onPress());
    expect(tree.root.findAllByProps({testID: 'profile-photo'})).toHaveLength(0);
    expect(tree.root.findByProps({testID: 'profile-photo-letter'}).props.children).toBe('P');
    expect(doneOff(tree)).toBe(false);
    await act(async () => tree.root.findByProps({testID: 'sheet-done'}).props.onPress());
    expect(mockSave).toHaveBeenCalledWith(HASH, 'Profile 1', {photo: null});
    expect(navigation.goBack).toHaveBeenCalled();
    sheet.mockRestore();
  });

  it('Cancel with a changed name asks "Discard changes?" and leaves only on Discard', () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    const tree = render();
    expect(mockPrevent.prevent).toBe(false);
    act(() => tree.root.findByProps({testID: 'edit-profile-name'}).props.onChangeText('Main profile'));
    expect(mockPrevent.prevent).toBe(true);
    expect(doneOff(tree)).toBe(false);
    const action = {type: 'GO_BACK'};
    act(() => mockPrevent.callback({data: {action}}));
    expect(alert.mock.calls[0][0]).toBe('Discard changes?');
    expect(navigation.dispatch).not.toHaveBeenCalled();
    act(() => alert.mock.calls[0][2][1].onPress());
    expect(navigation.dispatch).toHaveBeenCalledWith(action);
    alert.mockRestore();
  });

  it('Discard after a new photo removes the unsaved copy; a running save blocks leaving', async () => {
    const look = require('../../state/profileLook');
    const photos = require('../../onboarding/profilePhoto');
    photos.pickProfilePhoto.mockResolvedValue({uri: 'file:///tmp/pick.jpg'});
    photos.cropProfilePhoto.mockResolvedValue({uri: 'file:///cache/crop.jpg'});
    look.keepPickedPhoto.mockResolvedValue(`file:///docs/profilePhotos/${HASH}-2.jpg`);
    const sheet = jest.spyOn(ActionSheetIOS, 'showActionSheetWithOptions').mockImplementation((o, done) => done(1));
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    const tree = render();
    await act(async () => tree.root.findByProps({testID: 'edit-profile-photo'}).props.onPress());
    expect(photos.cropProfilePhoto).toHaveBeenCalledWith('file:///tmp/pick.jpg');
    expect(photos.cleanCrop).toHaveBeenCalledWith('file:///cache/crop.jpg');
    expect(doneOff(tree)).toBe(false);
    // A save that never ends: Back is ignored meanwhile (no Discard prompt).
    mockSave.mockReturnValue(new Promise(() => {}));
    await act(async () => {
      tree.root.findByProps({testID: 'sheet-done'}).props.onPress();
    });
    expect(mockSave).toHaveBeenCalledWith(HASH, 'Profile 1', {photo: `file:///docs/profilePhotos/${HASH}-2.jpg`});
    act(() => mockPrevent.callback({data: {action: {type: 'GO_BACK'}}}));
    expect(alert).not.toHaveBeenCalled();
    expect(navigation.dispatch).not.toHaveBeenCalled();
    act(() => tree.unmount());
    sheet.mockRestore();
    alert.mockRestore();
  });

  it('Discard after a new photo deletes the copy', async () => {
    const look = require('../../state/profileLook');
    const photos = require('../../onboarding/profilePhoto');
    photos.pickProfilePhoto.mockResolvedValue({uri: 'file:///tmp/pick.jpg'});
    photos.cropProfilePhoto.mockResolvedValue({uri: 'file:///cache/crop.jpg'});
    const copy = `file:///docs/profilePhotos/${HASH}-3.jpg`;
    look.keepPickedPhoto.mockResolvedValue(copy);
    const sheet = jest.spyOn(ActionSheetIOS, 'showActionSheetWithOptions').mockImplementation((o, done) => done(1));
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    const tree = render();
    await act(async () => tree.root.findByProps({testID: 'edit-profile-photo'}).props.onPress());
    act(() => mockPrevent.callback({data: {action: {type: 'GO_BACK'}}}));
    act(() => alert.mock.calls[0][2][1].onPress());
    act(() => tree.unmount());
    expect(look.discardPhoto).toHaveBeenCalledWith(copy);
    sheet.mockRestore();
    alert.mockRestore();
  });

  it('an empty name keeps Done off and shows "Required"', () => {
    const tree = render();
    const input = () => tree.root.findByProps({testID: 'edit-profile-name'});
    act(() => input().props.onChangeText(''));
    expect(input().props.placeholder).toBe('Required');
    expect(doneOff(tree)).toBe(true);
  });
});

describe('the round crop step', () => {
  const {cropProfilePhoto} = jest.requireActual('../../onboarding/profilePhoto');
  afterEach(() => jest.restoreAllMocks());
  it('opens a round crop with Set, gives a file URI, and reads Cancel as cancelled', async () => {
    const scheme = jest.spyOn(Appearance, 'getColorScheme').mockReturnValue('dark');
    const openCropper = jest.fn().mockResolvedValue({path: '/cache/crop.jpg'});
    expect(await cropProfilePhoto('file:///tmp/pick.jpg', () => ({openCropper}), 'android')).toEqual({uri: 'file:///cache/crop.jpg'});
    const options = openCropper.mock.calls[0][0];
    expect(options).toMatchObject({path: 'file:///tmp/pick.jpg', cropperCircleOverlay: true, cropperChooseText: 'Set', width: 512, height: 512});
    // Dark toolbar: the status bar is not the light one (uCrop: true is dark icons).
    expect(options).toMatchObject({cropperStatusBarLight: false, cropperNavigationBarLight: false, cropperToolbarColor: '#292929', cropperToolbarWidgetColor: '#FFFFFF', cropperActiveWidgetColor: '#2E91FA'});
    // The phone in light: a light toolbar with dark icons, also in the system bars.
    scheme.mockReturnValue('light');
    await cropProfilePhoto('file:///tmp/pick.jpg', () => ({openCropper}), 'android');
    expect(openCropper.mock.calls[1][0]).toMatchObject({cropperStatusBarLight: true, cropperNavigationBarLight: true, cropperToolbarColor: '#F2F2F7', cropperToolbarWidgetColor: '#111113'});
    // One output file (no second compression).
    expect(options.compressImageQuality).toBeUndefined();
    openCropper.mockRejectedValueOnce(Object.assign(new Error('x'), {code: 'E_PICKER_CANCELLED'}));
    expect(await cropProfilePhoto('file:///tmp/pick.jpg', () => ({openCropper}), 'android')).toEqual({cancelled: true});
    openCropper.mockRejectedValueOnce(new Error('broken'));
    expect(await cropProfilePhoto('file:///tmp/pick.jpg', () => ({openCropper}), 'android')).toEqual({error: 'failed'});
  });
});

describe('the Name group above the keyboard', () => {
  it('scrolls only as far as the group, with its room, needs above the end of the visible area', () => {
    // Group ends at 330 (+16 room), visible area 236 high at offset 0: 110 over.
    expect(revealOffset({groupBottom: 330, offset: 0, viewport: 236, room: 16})).toBe(110);
    // Already scrolled 42: only the rest.
    expect(revealOffset({groupBottom: 330, offset: 42, viewport: 236, room: 16})).toBe(110);
    // In view (with its room): nothing moves.
    expect(revealOffset({groupBottom: 330, offset: 110, viewport: 236, room: 16})).toBeNull();
    expect(revealOffset({groupBottom: 200, offset: 0, viewport: 236, room: 16})).toBeNull();
  });
});
