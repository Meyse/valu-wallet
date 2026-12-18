// Import iCloud 03: the restore tries the backup files newest first and can open an older one.
// After a file opens, the next screen gets the date and name of that file, not of the newest file.
// Back during the open stops it before the next key derivation.
import React from 'react';
import {Text} from 'react-native';
import {act, create} from 'react-test-renderer';

const mockOpen = jest.fn();
const mockOb = {
  mode: 'onboarding',
  biometry: null,
  setRecoverySecret: jest.fn(),
  setCloudBackup: jest.fn(),
  sheetReturn: {current: null},
  importFlow: () => ({biometry: false, add: false, deviceLock: false, lockChoice: null}),
};
jest.mock('../OnboardingContext', () => ({useOnboarding: () => mockOb}));
jest.mock('../../../utils/cloudBackup/cloudBackup', () => ({
  ...jest.requireActual('../../../utils/cloudBackup/cloudBackup'),
  openCloudBackup: (...a) => mockOpen(...a),
}));
jest.mock('../../cloud/useCloudStore', () => ({
  cloudCopy: () => ({
    unlockTitle: 'Unlock',
    unlockBody: date => (date ? `The backup is from ${date}.` : 'Enter the backup password.'),
    wrongPassword: 'wrong',
    updateBody: 'update',
    damagedBody: 'damaged',
  }),
}));
jest.mock('../../components/Layout', () => {
  const {Text: T, View} = require('react-native');
  return {
    DenseScreen: ({children, footer}) => (
      <View>
        {children}
        {footer}
      </View>
    ),
    ErrorText: ({children}) => (children ? <T>{children}</T> : null),
    Heading: ({title, body}) => (
      <View>
        <T>{title}</T>
        <T>{body}</T>
      </View>
    ),
    StepBlock: ({children}) => children,
    TopBar: () => null,
    useFocusOnArrival: () => {},
  };
});
jest.mock('../../components/ValuButton', () => () => null);
jest.mock('../../components/Icon', () => () => null);
jest.mock('../../components/StepIcons', () => () => null);
jest.mock('../../components/useSecureScreen', () => () => {});
jest.mock('../../logic/biometry', () => ({biometryName: () => 'Face ID'}));
jest.mock('../../logic/steps', () => ({
  ROUTES: {importCloud: 'ImportCloud'},
  nextRoute: () => 'Name',
}));
import ImportCloud from '../screens/ImportCloud';

const NEWEST = '2026-12-09T12:00:00Z';
const OLDER = '2026-12-01T12:00:00Z';
const bodyText = tree =>
  tree.root
    .findAllByType(Text)
    .map(t => [].concat(t.props.children).join(''))
    .find(s => s.startsWith('The backup is from') || s.startsWith('Enter the backup password'));

describe('Import iCloud 03', () => {
  it('opens the file and goes on to the next step; the name in the backup goes to the run (Creating shows it)', async () => {
    mockOb.cloudBackup = {
      kind: 'icloud',
      backupId: 'b'.repeat(32),
      createdAt: NEWEST,
      candidates: [
        {backupId: 'b'.repeat(32), createdAt: NEWEST},
        {backupId: 'a'.repeat(32), createdAt: OLDER},
      ],
    };
    mockOpen.mockResolvedValue({seed: 'test seed', backupId: 'a'.repeat(32), createdAt: OLDER, name: 'Main'});
    const navigation = {addListener: () => () => {}, replace: jest.fn(), goBack: jest.fn()};
    let tree;
    await act(async () => {
      tree = create(<ImportCloud navigation={navigation} />);
    });
    expect(bodyText(tree)).toBe('The backup is from 9 December 2026.');
    const input = tree.root.findByProps({testID: 'cloud-unlock-input'});
    await act(async () => input.props.onChangeText('pw'));
    await act(async () => input.props.onSubmitEditing());
    expect(mockOb.setRecoverySecret).toHaveBeenCalledWith('test seed', {cloudBackupId: 'a'.repeat(32), cloudWalletId: null, name: 'Main', createdAt: OLDER});
    expect(navigation.replace).toHaveBeenCalledWith('Name');
  });

  it('Back during the open: the open is told to stop, and its result is dropped', async () => {
    mockOb.cloudBackup = {kind: 'icloud', backupId: 'b'.repeat(32), createdAt: NEWEST};
    mockOb.setRecoverySecret.mockClear();
    let beforeRemove = null;
    const navigation = {
      addListener: (event, fn) => {
        if (event === 'beforeRemove') beforeRemove = fn;
        return () => {};
      },
      replace: jest.fn(),
      goBack: jest.fn(),
    };
    let finish;
    let isCancelled;
    mockOpen.mockImplementation((found, password, options) => {
      isCancelled = options?.isCancelled;
      return new Promise(resolve => {
        finish = resolve;
      });
    });
    let tree;
    await act(async () => {
      tree = create(<ImportCloud navigation={navigation} />);
    });
    const input = tree.root.findByProps({testID: 'cloud-unlock-input'});
    await act(async () => input.props.onChangeText('pw'));
    let pending;
    await act(async () => {
      pending = input.props.onSubmitEditing();
    });
    expect(isCancelled()).toBe(false);
    beforeRemove();
    expect(isCancelled()).toBe(true);
    await act(async () => {
      finish({seed: 'test seed', backupId: 'b'.repeat(32), createdAt: NEWEST});
      await pending;
    });
    expect(mockOb.setRecoverySecret).not.toHaveBeenCalled();
    expect(navigation.replace).not.toHaveBeenCalled();
  });
});
