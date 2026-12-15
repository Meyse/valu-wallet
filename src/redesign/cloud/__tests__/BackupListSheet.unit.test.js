// "Choose a backup" draws one tappable row per backup with its test id, the notes of the row, and
// the line about files that did not read. The sheet chrome (blur, gestures) is not under test.
import React from 'react';
import {Text} from 'react-native';
import {act, create} from 'react-test-renderer';
import BackupListSheet from '../BackupListSheet';
import {backupRows} from '../backupList';

jest.mock('../../components/Sheet', () => {
  const {View} = require('react-native');
  return {
    SheetFrame: ({visible, children, testID}) => (visible ? <View testID={testID}>{children}</View> : null),
    SheetDragArea: ({children}) => <View>{children}</View>,
    SheetScroll: ({children}) => <View>{children}</View>,
  };
});
jest.mock('../../components/Icon', () => () => null);

const W1 = '11111111111111111111111111111111';
const backups = [
  {file: {}, backupId: 'a'.repeat(32), createdAt: '2026-11-26T10:00:00Z', name: 'Main', walletId: W1, newerUnreadable: true},
  {file: {}, backupId: 'b'.repeat(32), createdAt: '2026-11-20T10:00:00Z', newerUnreadable: false},
];

it('shows a row per backup and passes the tapped row on', () => {
  const onPick = jest.fn();
  let tree;
  act(() => {
    tree = create(
      <BackupListSheet visible title="Choose a backup" rows={backupRows(backups, {walletIds: [W1]})} unreadable={1} newerApp={1} onPick={onPick} onClose={() => {}} />,
    );
  });
  const texts = tree.root.findAllByType(Text).map(t => [].concat(t.props.children).filter(c => typeof c === 'string').join(''));
  expect(texts).toEqual(expect.arrayContaining([
    'Choose a backup',
    'Main',
    'Backed up 26 November 2026',
    'A newer backup of this profile could not be read',
    'Already on this phone',
    'Backup',
    'Backed up 20 November 2026',
    'One backup could not be read.',
    'A newer version of Valu Wallet made one backup. Update the app to open it.',
  ]));
  act(() => tree.root.findByProps({testID: 'cloud-backup-row-1'}).props.onPress());
  expect(onPick.mock.calls[0][0].backup.backupId).toBe('b'.repeat(32));
  expect(tree.root.findAllByProps({testID: 'cloud-backup-list'}).length).toBeGreaterThan(0);
});
