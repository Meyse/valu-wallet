// "Choose a backup" (not in Paper; owner decision 2026-12-09): the restore from the cloud found more
// than one backup, or a file that did not read. One row per wallet, newest first: the account name
// (or "Backup" for a file without one) and "Backed up <date>". A tap goes to the password step of
// that backup. The list scrolls inside a sheet that fits the screen (as "Select account").
import React from 'react';
import {ScrollView, StyleSheet, Text} from 'react-native';
import {SheetClose, AccountRow} from '../accounts/AccountUi';
import {SheetDragArea, SheetFrame} from '../components/Sheet';
import Icon from '../components/Icon';
import {colors, type} from '../theme/tokens';
import {newerAppNote, unreadableNote} from './backupList';

export default function BackupListSheet({visible, onClose, onDismiss, title, rows = [], unreadable = 0, newerApp = 0, onPick}) {
  const note = unreadableNote(unreadable);
  const update = newerAppNote(newerApp);
  return (
    <SheetFrame visible={visible} onClose={onClose} onDismiss={onDismiss} grabber fit cardStyle={styles.card} testID="cloud-backup-list">
      <SheetDragArea style={styles.head}>
        <Text style={[type.titleSmall, styles.title]} accessibilityRole="header" numberOfLines={1}>
          {title}
        </Text>
        <SheetClose onPress={onClose} testID="cloud-backup-list-close" />
      </SheetDragArea>
      <ScrollView style={styles.scroll} contentContainerStyle={styles.list} bounces={false} nestedScrollEnabled>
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
      </ScrollView>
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

const styles = StyleSheet.create({
  card: {padding: 24, gap: 20},
  head: {flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, minHeight: 44},
  title: {color: colors.text, flexShrink: 1},
  scroll: {flexShrink: 1, flexGrow: 0},
  list: {gap: 12},
  note: {color: colors.textSecondary},
});
