// Backup 04 - Choose a way, with cloud backup (Paper p-5-0; Android: "Backup 04 Android wording").
// A sheet with a grabber: the large light tile "Save to iCloud" (Android "Save to Google Drive"),
// and the small tiles "Write on paper" and "To NFC chip". The NFC tile is left out on a phone
// without NFC, as the chip row of the screen without cloud.
import React from 'react';
import {SheetFrame} from '../components/Sheet';
import {BigTile, SmallTile, SmallTileRow, WaySheetTitle, useSheetStyles} from '../onboarding/import/ImportWaySheet';

// pending: the cloud tile is being checked; the sheet stays open and takes no other choice.
// onDismiss: iOS only, once the sheet is gone (SheetFrame).
export default function BackupWaySheet({visible, onClose, onDismiss, onChoose, copy, nfc, pending = false}) {
  const sheetStyles = useSheetStyles();
  const pick = way => !pending && onChoose(way);
  return (
    <SheetFrame
      visible={visible}
      onClose={onClose}
      onDismiss={onDismiss}
      grabber
      cardStyle={sheetStyles.card}
      testID="backup-way-sheet">
      <WaySheetTitle>Back up your profile</WaySheetTitle>
      <BigTile
        pending={pending}
        icon="cloudDark"
        title={copy.saveTile}
        body={copy.saveTileBody}
        onPress={() => pick('cloud')}
        testID="backup-way-cloud"
      />
      <SmallTileRow>
        <SmallTile icon="wayPaper" label="Write on paper" onPress={() => pick('words')} testID="backup-way-words" />
        {nfc ? <SmallTile icon="wayNfc" label="To NFC chip" onPress={() => pick('nfc')} testID="backup-way-nfc" /> : null}
      </SmallTileRow>
    </SheetFrame>
  );
}
