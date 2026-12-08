// V10 "Choose - Create or recover" (Paper page "Onboarding - Valu login (draft 2026-12-08)"): a sheet
// with a grabber over Welcome, in the style of "Import 02 - Choose a way" (ImportWaySheet). The large
// light tile "Create a new wallet" and the dark row "Recover a wallet". A swipe down, a tap on the
// backdrop or Back closes it.
import React from 'react';
import {SheetFrame} from '../../components/Sheet';
import {BigTile, RowTile, sheetStyles} from './ImportWaySheet';

export default function ChooseSheet({visible, onClose, onCreate, onRecover}) {
  return (
    <SheetFrame visible={visible} onClose={onClose} grabber cardStyle={sheetStyles.card} testID="choose-sheet">
      <BigTile
        icon="wayCreate"
        title="Create a new wallet"
        body="Start fresh on this phone"
        onPress={onCreate}
        testID="choose-create"
      />
      <RowTile
        icon="wayRecover"
        title="Recover a wallet"
        body="Phrase, QR, key, chip or cloud"
        onPress={onRecover}
        testID="choose-recover"
      />
    </SheetFrame>
  );
}
