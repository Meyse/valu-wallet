// Back up this profile to an NFC card (CreateWalletBackupDetails; mock-up nfc). The backup is the one of
// the backup screens (backup/chipBackup.js): the 24 words, encrypted with a password, on one card. It
// goes to the card only: nothing goes to the requester, as in the old screen (WalletBackupRequestInfo.js).
import React, {useEffect, useRef} from 'react';
import {StyleSheet, View} from 'react-native';
import {CREATE_WALLET_BACKUP_DETAILS_VDXF_KEY, SPENDABLE_KEY_DETAILS_VDXF_KEY} from 'verus-typescript-primitives';
import {Choice, IdRow, InfoRow, Notice, RowsCard, useOpenProfile} from '../parts';
import {problemError} from '../problems';

const NO_NFC = {
  kind: 'noNfc',
  final: false,
  title: 'This phone cannot use NFC',
  text: 'A card backup needs NFC. Open this request on a phone with NFC, or back up this profile in another way in Valu Wallet.',
};
const NO_PHRASE = {
  kind: 'noPhrase',
  final: false,
  title: 'No recovery phrase to write',
  text: 'This profile was not made from 24 words. A card backup needs the 24 words.',
};

const SECOND_SEED = {
  kind: 'secondSeed',
  final: false,
  title: 'The card cannot hold this profile',
  text: 'This profile has a second seed for private funds. A card holds one seed only, so a restore would lose those funds. Nothing was written.',
};

// Loaded when the page needs them: the registry is also read where nothing is drawn.
const card = () => require('../cardBackup');

// The open page of a request, by its detail: `answer` asks for the password through it, so that a
// password is never in the choice, which can be kept.
const openPages = new WeakMap();

// A card with funds asks for a backup before the claim. The user may leave the backup out (old screen:
// "Claim to existing profile").
const canSkip = request => request.details.some(d => d.getIAddressKey() === SPENDABLE_KEY_DETAILS_VDXF_KEY.vdxfid);
const skips = ({request, loaded, choice}) => canSkip(request) && (choice.skip === true || loaded?.nfc === 'none');

function Page(a) {
  const {request, detail, loaded, setChoice} = a;
  const profile = useOpenProfile();
  const sheets = useRef(null);
  useEffect(() => {
    openPages.set(detail, sheets);
    return () => {
      openPages.delete(detail);
    };
  }, [detail]);
  if (loaded.done) return <Notice text="The backup for this request is on a card already. Go on with the next step." testID="backup-done-before" />;
  const skip = skips(a);
  const CardBackupSheets = require('../CardBackupSheets').default;
  return (
    <>
      {profile ? <IdRow identity={{name: profile.name}} verb="Back up profile" testID="backup-profile" /> : null}
      {canSkip(request) && loaded.nfc !== 'none' ? (
        <View accessibilityRole="radiogroup" style={styles.choices}>
          <Choice label="Back up to a card" selected={!skip} onPress={() => setChoice({skip: false})} testID="backup-do" />
          <Choice label="Go on without a backup" selected={skip} onPress={() => setChoice({skip: true})} testID="backup-skip" />
        </View>
      ) : null}
      {skip ? null : (
        <RowsCard testID="backup-rows">
          <InfoRow icon="lockSmall" tone="key" label="Locked with your password" value="You need it to restore" testID="backup-lock" />
          <InfoRow icon="rowWarning" tone="warning" label="Card data is replaced" value="The old data cannot come back" testID="backup-replace" />
          <InfoRow icon="rowPerson" tone="quiet" label="Stays with you" value="The backup goes to the card only, not to the requester" testID="backup-private" />
        </RowsCard>
      )}
      {loaded.nfc === 'none' ? <Notice text="This phone cannot use NFC, so it cannot write a card backup. You can go on without it." testID="backup-no-nfc" /> : null}
      {loaded.nfc === 'off' && !skip ? <Notice text="NFC is off. Turn on NFC in the settings of your phone before you write the card." testID="backup-nfc-off" /> : null}
      <CardBackupSheets ref={sheets} />
    </>
  );
}

const styles = StyleSheet.create({choices: {gap: 12}});

// Writes, then reads the card back. Returns true when the card was checked, false when the user left the
// check out.
async function writeAndCheck({sheets, assertActive}) {
  const {cardLosesPrivateSeed, checkCard, phraseOf, stopped, writeCard} = card();
  const {isStopped} = sheets;
  const unlocked = await sheets.unlock();
  assertActive();
  if (!unlocked) throw stopped();
  const mnemonic = phraseOf(unlocked.seeds);
  if (!mnemonic) throw problemError(NO_PHRASE);
  if (cardLosesPrivateSeed(unlocked.seeds)) throw problemError(SECOND_SEED);
  let written;
  // Words while nobody knows if the card holds the backup.
  let problem;
  try {
    ({written, problem} = await writeCard({mnemonic, password: unlocked.password, onStage: sheets.stage, assertActive, isStopped}));
  } finally {
    sheets.stage(null);
  }
  // In doubt until a read finds the backup: the write was not confirmed, or a read found something else.
  let doubt = problem != null;
  for (;;) {
    assertActive();
    const again = await sheets.askCheck(problem);
    assertActive();
    if (!again) {
      if (doubt) throw Object.assign(new Error('Valu Wallet could not confirm the backup on the card. Write it again, or use another card.'), {plain: true});
      return false;
    }
    let found;
    sheets.stage('reading');
    try {
      found = await checkCard(written, isStopped);
    } finally {
      sheets.stage(null);
    }
    if (found === 'same') return true;
    if (found === 'other') doubt = true;
    problem = found === 'other' ? 'This card does not hold the new backup. Hold the card that you just wrote.' : found.unread ?? (doubt ? problem : null);
  }
}

const keyOf = (request, index) => {
  const store = require('../../../store').default;
  const {getWalletBackupCompletionKey} = require('../../../utils/walletBackup/walletBackupCompletionStorage');
  return getWalletBackupCompletionKey(request, index, store.getState().authentication.activeAccount?.accountHash);
};

// The mark of a card that was written for this request. Not readable: no backup is claimed.
const hasMark = async (request, index) => {
  const {hasCompletedWalletBackupRequest} = require('../../../utils/walletBackup/walletBackupCompletionStorage');
  return hasCompletedWalletBackupRequest(keyOf(request, index)).catch(() => false);
};

export default {
  id: 'backup',
  status: 'ready',
  detailKeys: [CREATE_WALLET_BACKUP_DETAILS_VDXF_KEY.vdxfid],
  title: 'Backup',
  needsId: false,
  noReply: true,
  verb: 'back up this profile to a card',
  // A printed code with no number of its own can be used for a second card.
  repeats: request => !request.hasRequestID(),

  // The type of backup is checked by the validator: NFC is the only one.
  read: () => ({}),
  load: async ({request, index}) => {
    // With more steps: the backup of an earlier look at this request counts (the mark of the old screen).
    const done = request.details.length > 1 && (await hasMark(request, index));
    const nfc = await card().nfcState();
    if (nfc === 'none' && !done && !canSkip(request)) throw problemError(NO_NFC);
    return {nfc, done};
  },

  topic: () => 'Back up to a card',
  summary: () => 'Save this profile on your NFC card.',
  step: () => ({icon: 'lockSmall', tone: 'key', label: 'Back up to a card', value: 'Your recovery words, locked with a password'}),
  Page,
  button: a => (a.loaded?.done || skips(a) ? 'Continue' : 'Write to card'),

  answer: async a => {
    const {request, detail, index, loaded, assertActive, resumed} = a;
    // resumed: passed in an earlier look at this request. Never a second card by itself. What that look did is in the
    // choice that it kept; the mark of a written card ends after a day.
    if (resumed || loaded?.done || skips(a)) {
      const before = a.choice.cardWritten === true || (loaded?.done ?? (await hasMark(request, index)));
      return {details: [], value: {written: false, before}, choice: {...a.choice, cardWritten: before}};
    }
    const sheets = openPages.get(detail)?.current;
    if (!sheets) throw Object.assign(new Error('Open the backup page and try again.'), {plain: true});
    const store = require('../../../store').default;
    const {accountHash} = store.getState().authentication.activeAccount;
    const completionKey = keyOf(request, index);
    const checked = await writeAndCheck({sheets, assertActive});
    // The card holds the backup now. A mark that cannot be kept changes nothing of that.
    const {markBackedUp} = require('../../state/backupState');
    const {markWalletBackupRequestComplete} = require('../../../utils/walletBackup/walletBackupCompletionStorage');
    await markBackedUp(accountHash, 'nfc').catch(() => {});
    await markWalletBackupRequestComplete(completionKey).catch(() => {});
    return {details: [], value: {written: true, checked}, choice: {...a.choice, cardWritten: true}};
  },

  result: ({value}) => ({
    title: value?.checked ? 'Backup written and checked' : 'Backup written, not checked',
    body: 'Keep the card in a safe place. To restore, you need the card and the password. The backup did not go to:',
  }),
  homeLine: () => 'Asks you to back up to a card',
  leftOut: ({value}) => (value?.written || value?.before ? null : {title: 'Done, without a backup', text: 'No card was written, so there is no backup from this request.'}),
  doneLine: ({value}) =>
    value?.written ? `You backed up this profile to a card${value.checked ? '' : ', and the card was not checked'}` : value?.before ? 'The backup for this request was on a card already' : null,
  activityLine: ({value}) => (value?.written ? 'You backed up this profile to a card' : null),
};
