// Import iCloud 03: the restore tries the backup files newest first and can open an older one.
// After a file opens, the screen shows the date of that file, not the date of the newest file.
import React from 'react';
import {Text} from 'react-native';
import {act, create} from 'react-test-renderer';

const mockOpen = jest.fn();
const mockOb = {
  mode: 'onboarding',
  biometry: null,
  setRecoverySecret: jest.fn(),
  // As the real state: the found file is dropped after the open.
  setCloudBackup: jest.fn(v => {
    mockOb.cloudBackup = v;
  }),
  sheetReturn: {current: null},
};
jest.mock('../OnboardingContext', () => ({useOnboarding: () => mockOb}));
jest.mock('../../../utils/cloudBackup/cloudBackup', () => ({
  ...jest.requireActual('../../../utils/cloudBackup/cloudBackup'),
  openAllCloudBackups: (...a) => mockOpen(...a),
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
    StepList: ({children}) => children,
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
  stepListFor: () => ({done: [], next: []}),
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
  it('shows the date of the file that opened, not of the newest file', async () => {
    mockOb.cloudBackup = {
      kind: 'icloud',
      backupId: 'b'.repeat(32),
      createdAt: NEWEST,
      candidates: [
        {backupId: 'b'.repeat(32), createdAt: NEWEST},
        {backupId: 'a'.repeat(32), createdAt: OLDER},
      ],
    };
    mockOpen.mockResolvedValue({wallets: [{seed: 'test seed', backupId: 'a'.repeat(32), createdAt: OLDER}], unread: 0});
    // replace: the screen stays on screen until the transition ends (the stack keeps it mounted
    // while it animates), then it is removed. The date is read in that time.
    const shown = [];
    const navigation = {addListener: () => () => {}, replace: jest.fn(), goBack: jest.fn()};
    let tree;
    await act(async () => {
      tree = create(<ImportCloud navigation={navigation} />);
    });
    expect(bodyText(tree)).toBe('The backup is from 9 December 2026.');
    const input = tree.root.findByProps({testID: 'cloud-unlock-input'});
    await act(async () => input.props.onChangeText('pw'));
    await act(async () => input.props.onSubmitEditing());
    expect(mockOb.setRecoverySecret).toHaveBeenCalledWith('test seed', {cloudBackupId: 'a'.repeat(32)});
    expect(navigation.replace).toHaveBeenCalledTimes(1);
    // The found file is gone (setCloudBackup(null)): the date can only come from the file that opened.
    expect(mockOb.cloudBackup).toBeNull();
    shown.push(bodyText(tree));
    act(() => tree.unmount());
    expect(shown).toEqual(['The backup is from 1 December 2026.']);
  });

  it('shows the date of the newest file when the newest file opens', async () => {
    mockOb.cloudBackup = {
      kind: 'icloud',
      backupId: 'b'.repeat(32),
      createdAt: NEWEST,
      candidates: [
        {backupId: 'b'.repeat(32), createdAt: NEWEST},
        {backupId: 'a'.repeat(32), createdAt: OLDER},
      ],
    };
    mockOpen.mockResolvedValue({wallets: [{seed: 'test seed', backupId: 'b'.repeat(32), createdAt: NEWEST}], unread: 0});
    const navigation = {addListener: () => () => {}, replace: jest.fn(), goBack: jest.fn()};
    let tree;
    await act(async () => {
      tree = create(<ImportCloud navigation={navigation} />);
    });
    const input = tree.root.findByProps({testID: 'cloud-unlock-input'});
    await act(async () => input.props.onChangeText('pw'));
    await act(async () => input.props.onSubmitEditing());
    expect(navigation.replace).toHaveBeenCalledTimes(1);
    expect(bodyText(tree)).toBe('The backup is from 9 December 2026.');
    act(() => tree.unmount());
  });

  it('one wallet and an unread file: the count waits for Creating', async () => {
    mockOb.setRecoverySecret.mockClear();
    mockOb.cloudBackup = {kind: 'icloud', backupId: 'a'.repeat(32), createdAt: OLDER, candidates: [], unread: 1};
    mockOpen.mockResolvedValue({wallets: [{seed: 'test seed', backupId: 'a'.repeat(32), createdAt: OLDER}], unread: 1});
    const navigation = {addListener: () => () => {}, replace: jest.fn(), goBack: jest.fn()};
    let tree;
    await act(async () => {
      tree = create(<ImportCloud navigation={navigation} />);
    });
    const input = tree.root.findByProps({testID: 'cloud-unlock-input'});
    await act(async () => input.props.onChangeText('pw'));
    await act(async () => input.props.onSubmitEditing());
    expect(mockOb.setRecoverySecret.mock.calls).toEqual([
      ['test seed', {cloudBackupId: 'a'.repeat(32), moreWallets: {kind: 'icloud', wallets: [], onPhone: 0, unread: 1}}],
    ]);
  });

  it('Back during the unlock stops the loop and drops the seeds that opened', async () => {
    mockOb.setRecoverySecret.mockClear();
    mockOb.cloudBackup = {kind: 'icloud', backupId: 'a'.repeat(32), createdAt: OLDER, candidates: []};
    let finish;
    let options;
    const opened = [{seed: 'fixture seed newest', backupId: 'b'.repeat(32), createdAt: NEWEST}];
    mockOpen.mockImplementation((found, pw, opts) => {
      options = opts;
      return new Promise(resolve => {
        finish = () => resolve({wallets: opened, unread: 0});
      });
    });
    const listeners = {};
    const navigation = {
      addListener: (name, cb) => {
        listeners[name] = cb;
        return () => {};
      },
      replace: jest.fn(),
      goBack: jest.fn(),
    };
    let tree;
    await act(async () => {
      tree = create(<ImportCloud navigation={navigation} />);
    });
    const input = tree.root.findByProps({testID: 'cloud-unlock-input'});
    await act(async () => input.props.onChangeText('pw'));
    act(() => {
      input.props.onSubmitEditing();
    });
    expect(options.isCancelled()).toBe(false);
    listeners.beforeRemove();
    expect(options.isCancelled()).toBe(true);
    await act(async () => finish());
    expect(mockOb.setRecoverySecret).not.toHaveBeenCalled();
    expect(navigation.replace).not.toHaveBeenCalled();
    expect(opened[0].seed).toBeNull();
    act(() => tree.unmount());
  });

  it('one wallet: gives the secret as before, with no other wallets', async () => {
    mockOb.setRecoverySecret.mockClear();
    mockOpen.mockReset();
    mockOb.cloudBackup = {kind: 'icloud', backupId: 'a'.repeat(32), createdAt: OLDER, candidates: []};
    mockOpen.mockResolvedValue({wallets: [{seed: 'test seed', backupId: 'a'.repeat(32), createdAt: OLDER}]});
    const navigation = {addListener: () => () => {}, replace: jest.fn(), goBack: jest.fn()};
    let tree;
    await act(async () => {
      tree = create(<ImportCloud navigation={navigation} />);
    });
    const input = tree.root.findByProps({testID: 'cloud-unlock-input'});
    await act(async () => input.props.onChangeText('pw'));
    await act(async () => input.props.onSubmitEditing());
    expect(mockOb.setRecoverySecret.mock.calls).toEqual([['test seed', {cloudBackupId: 'a'.repeat(32)}]]);
  });

  it('two wallets: the newest goes on through the flow, the other waits for Creating', async () => {
    mockOb.setRecoverySecret.mockClear();
    mockOb.cloudBackup = {kind: 'icloud', backupId: 'b'.repeat(32), createdAt: NEWEST, candidates: []};
    mockOpen.mockResolvedValue({
      wallets: [
        {seed: 'fixture seed newest', backupId: 'b'.repeat(32), createdAt: NEWEST},
        {seed: 'fixture seed older', backupId: 'a'.repeat(32), createdAt: OLDER},
      ],
    });
    const navigation = {addListener: () => () => {}, replace: jest.fn(), goBack: jest.fn()};
    let tree;
    await act(async () => {
      tree = create(<ImportCloud navigation={navigation} />);
    });
    const input = tree.root.findByProps({testID: 'cloud-unlock-input'});
    await act(async () => input.props.onChangeText('pw'));
    await act(async () => input.props.onSubmitEditing());
    expect(mockOb.setRecoverySecret.mock.calls).toEqual([
      [
        'fixture seed newest',
        {
          cloudBackupId: 'b'.repeat(32),
          moreWallets: {kind: 'icloud', wallets: [{seed: 'fixture seed older', backupId: 'a'.repeat(32)}], onPhone: 0, unread: 0},
        },
      ],
    ]);
    expect(navigation.replace).toHaveBeenCalled();
  });
});
