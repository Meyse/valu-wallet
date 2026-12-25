// "Choose a backup" (not in Paper; owner decision 2026-12-09): the restore from the cloud found more
// than one backup, or a file that did not read. One row per wallet, newest first: the account name
// (or "Backup" for a file without one) and "Backed up <date>". A tap goes to the password step of
// that backup. The list scrolls inside a sheet that fits the screen (as "Select account").
import React from 'react';
import {Text} from '../components/Text';
import {AccountRow} from '../accounts/AccountUi';
import {SheetDragArea, SheetFrame, SheetScroll} from '../components/Sheet';
import Icon from '../components/Icon';
import {type} from '../theme/tokens';
import {themedStyles} from '../theme/theme';
import {newerAppNote, unreadableNote} from './backupList';

export default function BackupListSheet({visible, onClose, onDismiss, title, rows = [], unreadable = 0, newerApp = 0, onPick}) {
  const styles = useStyles('sheet');
  const note = unreadableNote(unreadable);
  const update = newerAppNote(newerApp);
  return (
    <SheetFrame visible={visible} onClose={onClose} onDismiss={onDismiss} grabber fit cardStyle={styles.card} testID="cloud-backup-list">
      <SheetDragArea>
        <Text style={[type.titleSmall, styles.title]} accessibilityRole="header" numberOfLines={1}>
          {title}
        </Text>
      </SheetDragArea>
      <SheetScroll style={styles.scroll} contentContainerStyle={styles.list} plain bounces={false}>
        {rows.map((row, index) => (
          <AccountRow
            key={row.key}
            row={row}
            showBackup={false}
            trailing={<Icon name="chevronRightSmall" />}
            onPress={() => onPick(row)}
            testID={`cloud-backup-row-${index}`}
          />
        ))}
      </SheetScroll>
      {note ? (
        <Text style={[type.caption, styles.note]} testID="cloud-backup-list-unreadable">
          {note}
        </Text>
      ) : null}
      {update ? (
        <Text style={[type.caption, styles.note]} testID="cloud-backup-list-update">
          {update}
        </Text>
      ) : null}
    </SheetFrame>
  );
}

const useStyles = themedStyles(colors => ({
  card: {padding: 24, gap: 20},
  title: {color: colors.text},
  scroll: {flexShrink: 1, flexGrow: 0},
  list: {gap: 12},
  note: {color: colors.textSecondary},
}));
