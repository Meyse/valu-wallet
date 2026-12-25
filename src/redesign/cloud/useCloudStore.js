// The cloud store for the backup and import sheets, and the copy that names it (Paper: iCloud on
// iOS, Google Drive on Android). mode: null while it loads, then 'none' | 'off' | 'ready'
// (src/utils/cloudBackup/store.js). 'none' shows the sheets without cloud.
import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {Platform} from 'react-native';
import {providerName, resolveCloudStore} from '../../utils/cloudBackup/store';

// refresh() resolves the store again (the debug store switch on the hidden testnet sheet).
export function useCloudStore() {
  const [state, setState] = useState({mode: null, store: null});
  const run = useRef(0);
  const refresh = useCallback(() => {
    const mine = ++run.current;
    resolveCloudStore()
      .then(r => mine === run.current && setState(r))
      .catch(() => mine === run.current && setState({mode: 'none', store: null}));
  }, []);
  useEffect(() => {
    refresh();
    return () => {
      run.current += 1;
    };
  }, [refresh]);
  return useMemo(() => ({...state, refresh}), [state, refresh]);
}

const IS_ANDROID = Platform.OS === 'android';

// All cloud copy in one place. iOS: Paper p-5-0 and p-2-0. Android: Paper gives only the tile
// names ("Save to Google Drive", "From Google Drive"); the rest swaps the names the same way.
export const cloudCopy = (kind = IS_ANDROID ? 'gdrive' : 'icloud') => {
  const name = providerName(kind);
  const android = kind === 'gdrive';
  return {
    name,
    saveTile: `Save to ${name}`,
    saveTileBody: 'Locked with your password',
    restoreTile: `From ${name}`,
    restoreTileBody: 'Needs your backup password',
    passwordTitle: 'Create a backup password',
    passwordBody: `It locks your backup in ${name}.`,
    // Only when the account already has a cloud backup (Max, 2026-12-09, option A).
    replaceLine: `This replaces your ${name} backup.`,
    passwordHelper: 'Nobody can reset this password. If you forget it, you cannot restore this backup.',
    saveButton: `Save to ${name}`,
    savingTitle: 'Saving your backup',
    savingBody: 'This takes a few seconds.',
    doneTitle: `Backup saved to ${name}`,
    doneBody: android
      ? 'To restore, you need the same Google account and your backup password.'
      : 'To restore, you need the same iCloud account and your backup password.',
    // The Google screen ended without access ('cancelled': the user closed it, or Google refused).
    // The save comes back to the password screen with this line. Google Drive only.
    noAccessLine: android ? 'Google did not give access to Google Drive. Try again.' : null,
    notSavedTitle: 'Backup not saved',
    notSavedBody: android
      ? 'Your phone could not reach Google Drive. Check your connection, then try again.'
      : 'Your iPhone could not reach iCloud. Check your connection, then try again.',
    offTitle: android ? 'No Google account' : 'iCloud Drive is off',
    offBody: android
      ? 'Add a Google account in Settings. Then come back to save the backup.'
      : 'Turn on iCloud Drive in Settings. Then come back to save the backup.',
    offRestoreBody: android
      ? 'Add a Google account in Settings. Then come back to restore your profile.'
      : 'Turn on iCloud Drive in Settings. Then come back to restore your profile.',
    unlockTitle: `Unlock your ${name} backup`,
    // name: the account name in the backup (cleaned), when the file has one.
    unlockBody: (date, name) => {
      const ask = name ? `Enter the backup password for ${name}.` : 'Enter the backup password.';
      return date ? `${ask} The backup is from ${date}.` : ask;
    },
    chooseTitle: 'Choose a backup',
    wrongPassword: 'This password is not correct. Try again.',
    noBackupTitle: android ? 'No backup in this Google Drive' : 'No backup in this iCloud',
    noBackupBody: android
      ? 'Sign in with the Google account that holds the backup. Or import in a different way.'
      : 'Sign in with the Apple Account that holds the backup. Or import in a different way.',
    lookingTitle: 'Looking for your backup',
    lookingBody: 'This takes a few seconds.',
    // The store did not answer (network, or no token): it says nothing about a backup.
    unreachableTitle: 'Could not look for a backup',
    unreachableBody: android
      ? 'Your phone could not reach Google Drive. Check your connection, then try again.'
      : 'Your iPhone could not reach iCloud. Check your connection, then try again.',
    damagedTitle: 'This backup is damaged',
    damagedBody: 'Valu Wallet cannot open it. Import your profile in a different way.',
    updateTitle: 'Update Valu Wallet',
    updateBody: 'A newer version of Valu Wallet made this backup. Update the app, then try again.',
  };
};
