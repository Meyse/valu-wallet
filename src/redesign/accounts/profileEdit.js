// Rules of Edit profile (accounts/EditProfile.js; Max 2026-12-17, spec "Edit profile, option A").
// Pure: no storage, no React.
import {PROFILE_NAME_MAX, checkProfileRename} from '../logic/profileName';

export const EDIT_COPY = {
  title: 'Edit profile',
  done: 'Done',
  save: 'Save',
  cancel: 'Cancel',
  addPhoto: 'Add photo',
  changePhoto: 'Change photo',
  photoSheet: 'Profile photo',
  removePhoto: 'Remove photo',
  // iOS: the section header of the inset row. Android: the label above the app's field.
  nameLabelIos: 'Name',
  nameLabelAndroid: 'Profile name',
  placeholderIos: 'Required',
  placeholderAndroid: 'For example, Main profile',
  help: 'Only you see this name.',
  empty: 'Enter a name.',
  // The messages of the rename (RenameProfile.js of claude/auto-profile-name).
  duplicate: 'A profile with this name already exists. Choose a different name.',
  tooLong: `Use at most ${PROFILE_NAME_MAX} characters.`,
  failed: 'Your changes were not saved. Try again.',
  valuIdLabel: 'Valu ID',
  valuIdNote: "Your Valu ID name can't be changed. Others see it.",
  discardTitle: 'Discard changes?',
  discardBody: 'Your changes to this profile will be lost.',
  discard: 'Discard changes',
  keep: 'Keep editing',
};

const sameIcon = (a, b) => (a?.emoji ?? null) === (b?.emoji ?? null) && (a?.color ?? null) === (b?.color ?? null);

// The state of the page. value: the text of the Name field (null: not touched, the current name).
// current: the profile's shown name. others: the shown names of the other profiles. start/now:
// {icon, photo} when the page opened and now. error: the status of a refused or failed save
// ('duplicate' | 'tooLong' | 'failed' | null), until the name changes.
// Returns:
//   dirty: something changed (the name, its spaces at both ends not counted; the icon; the photo);
//   canSave: Done (iOS) or Save (Android) is on: a change, a name that passes, no save running;
//   nameError: 'empty' | 'duplicate' | 'tooLong' | null, the message of the Name field;
//   result: the rename check ({name, status}, status 'same' for an unchanged name).
export const editState = ({value = null, current = '', others = [], start = {}, now = {}, busy = false, error = null}) => {
  const raw = value ?? current;
  // Spaces at both ends do not count (a name kept from an older rule may have them).
  const nameChanged = raw.trim() !== (current ?? '').trim();
  // An unchanged name passes whatever its length (a name of the older 50 character rule).
  const result = nameChanged ? checkProfileRename(raw, others, current) : {name: current, status: 'same'};
  const dirty = nameChanged || !sameIcon(start.icon, now.icon) || (start.photo ?? null) !== (now.photo ?? null);
  const nameOk = result.status === 'valid' || result.status === 'same';
  const refused = error === 'duplicate' || error === 'tooLong';
  const canSave = dirty && nameOk && !busy && !refused;
  const nameError = refused ? error : ['empty', 'duplicate', 'tooLong'].includes(result.status) ? result.status : null;
  return {dirty, canSave, nameError, result};
};

// The text under the Name field.
// iOS: one footer: the error, else "16 of 16 characters. Only you see this name." at the limit, else
// the help text. The empty name has no message on iOS (the field shows "Required", Done is off).
// Android: the error (the empty name too: "Enter a name.") in the place of the help text; the count
// ("9/16") at the right.
export const nameFooter = ({ios, raw = '', nameError}) => {
  // UTF-16 units, as the field's maxLength and the name rule count them.
  const count = raw.length;
  const error = nameError === 'empty' ? (ios ? null : EDIT_COPY.empty) : nameError ? EDIT_COPY[nameError] : null;
  if (ios) {
    if (error) return {error, help: null, count: null};
    const full = count >= PROFILE_NAME_MAX ? `${count} of ${PROFILE_NAME_MAX} characters. ` : '';
    return {error: null, help: `${full}${EDIT_COPY.help}`, count: null};
  }
  return {error, help: error ? null : EDIT_COPY.help, count: `${count}/${PROFILE_NAME_MAX}`};
};

// Cancel, Back or a swipe down with unsaved changes (as iOS Contacts): the native alert asks
// "Discard changes?". alert: Alert.alert. onDiscard: leaves the page without saving.
export const askDiscard = (alert, onDiscard) =>
  alert(EDIT_COPY.discardTitle, EDIT_COPY.discardBody, [
    {text: EDIT_COPY.keep, style: 'cancel'},
    {text: EDIT_COPY.discard, style: 'destructive', onPress: onDiscard},
  ], {userInterfaceStyle: 'dark'});

// The photo actions: Take photo, Choose photo, and Remove photo when there is a photo.
export const photoActions = hasPhoto => [
  {key: 'camera', title: 'Take photo', body: 'Use the camera', icon: 'camera28'},
  {key: 'library', title: 'Choose photo', body: 'From your photos', icon: 'photo28'},
  ...(hasPhoto ? [{key: 'remove', title: EDIT_COPY.removePhoto, body: 'Show your first letter', icon: 'trash48', danger: true}] : []),
];

// Where to scroll so the Name group's bottom (groupBottom, in the content) and room under it stay
// above the end of the visible scroll area (viewport, from its layout, which ends at the keyboard
// top). null: it is in view already, nothing moves.
export const revealOffset = ({groupBottom, offset, viewport, room}) => {
  const over = groupBottom + room - (offset + viewport);
  return over > 1 ? offset + over : null;
};
