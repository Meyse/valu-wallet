// Backup: the wallet secret when it is not a 24-word phrase (secretLane.js). The old app took any
// text as a seed, so this shows a shorter phrase, a private key or free text exactly as stored, in
// the layout of Write down (WritePhrase), with no word quiz. "Done" records the backup as the words
// lane does after Verify (method 'words': the user wrote the secret on paper), but only when the
// redesign import can restore the secret (a phrase or a key) and the wallet has no second key for
// private funds that it leaves out. Else a line says why, and "Done" closes with no record: the
// reminder stays. The text is not selectable: every copy goes through Copy and its clear.
// The secret lives only in BackupContext while this screen is open: "Done", Back and unmount drop
// it. Android: the window is secure while the screen is mounted (useSecureScreen).
import React, {useEffect, useRef, useState} from 'react';
import {Platform, View} from 'react-native';
import {Text} from '../../components/Text';
import ValuButton from '../../components/ValuButton';
import {DenseScreen, ErrorText, Heading, StepList, TopBar} from '../../components/Layout';
import StepIcon from '../../components/StepIcons';
import useSecureScreen from '../../components/useSecureScreen';
import {radius, type} from '../../theme/tokens';
import {themedStyles} from '../../theme/theme';
import {markBackedUp} from '../../state/backupState';
import {copyToClipboard} from '../../../utils/clipboard/clipboard';
import {BACKUP_STEPS, useBackup} from '../BackupContext';
import {secretCopy} from '../secretLane';
import BackupDone from './BackupDone';

// The copied secret leaves the clipboard after this time. The clear does not read the clipboard
// first (Android 12+ shows a toast on a read, iOS 16+ asks the user), so it also clears a later copy
// made within the minute. A module timer: it runs on after this screen is gone; it holds no secret.
const CLIPBOARD_CLEAR_MS = 60 * 1000;
const COPIED_LABEL_MS = 2000;
let clipboardTimer = null;

const copySecret = text => {
  copyToClipboard(text);
  clearTimeout(clipboardTimer);
  clipboardTimer = setTimeout(() => {
    clipboardTimer = null;
    try {
      copyToClipboard('');
    } catch (e) {
      // Nothing to report: the clear is a best effort.
    }
  }, CLIPBOARD_CLEAR_MS);
};

const MONO = Platform.select({ios: 'Menlo', default: 'monospace'});

// Why "Done" does not end the backup reminder.
const NOTE = {
  secondKey:
    'This profile also has a second key for private funds. This screen cannot show it, so the backup reminder stays.',
  notImportable: 'Valu Wallet cannot import a profile from this text, so the backup reminder stays.',
};

const DONE_BODY = {
  phrase: 'If you lose this phone, use your recovery phrase to restore your profile.',
  key: 'If you lose this phone, use your private key to restore your profile.',
  text: 'If you lose this phone, use your recovery text to restore your profile.',
};

export default function ShowSecret({navigation}) {
  const styles = useStyles();
  useSecureScreen();
  const {secret, setSecret, accountHash, finish} = useBackup();
  // The kind is not secret: the title stays while "Done" shows, after the secret is dropped.
  const [kind] = useState(() => secret?.kind ?? 'text');
  const [counts] = useState(() => secret?.importable === true && secret?.losesKey !== true);
  const [secondKey] = useState(() => secret?.losesKey === true);
  const copy = secretCopy(kind);
  const [saving, setSaving] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);
  const [done, setDone] = useState(false);
  const [copied, setCopied] = useState(false);
  const copiedTimer = useRef(null);

  // However this screen goes (Back, the end of the run, a deeplink over the flow), the secret does
  // not stay in memory.
  useEffect(
    () => () => {
      clearTimeout(copiedTimer.current);
      setSecret(null);
    },
    [setSecret],
  );

  const onCopy = () => {
    if (!secret?.text) return;
    copySecret(secret.text);
    setCopied(true);
    clearTimeout(copiedTimer.current);
    copiedTimer.current = setTimeout(() => setCopied(false), COPIED_LABEL_MS);
  };

  const onDone = async () => {
    if (saving || done) return;
    if (!counts) {
      setSecret(null);
      finish();
      return;
    }
    setSaving(true);
    setSaveFailed(false);
    try {
      await markBackedUp(accountHash, 'words');
      setSecret(null);
      setDone(true);
    } catch (e) {
      setSaveFailed(true);
    } finally {
      setSaving(false);
    }
  };

  return (
    <DenseScreen
      topBar={<TopBar onBack={() => navigation.goBack()} />}
      footer={
        <View style={styles.buttons}>
          <ValuButton
            label={copied ? 'Copied' : 'Copy'}
            variant="subtle"
            onPress={onCopy}
            disabled={!secret?.text || done}
            testID="secret-copy"
          />
          <ValuButton label="Done" onPress={onDone} loading={saving} disabled={!secret?.text || done} testID="secret-done" />
        </View>
      }>
      <StepList done={[BACKUP_STEPS.words[0]]}>
        <View style={styles.content}>
          <Heading icon={<StepIcon name="write" />} title={copy.title} body={copy.body} />
          {saveFailed ? <ErrorText>The app could not save the backup. Try again.</ErrorText> : null}
          {counts ? null : (
            <Text style={[type.body, styles.note]} testID="secret-not-counted">
              {secondKey ? NOTE.secondKey : NOTE.notImportable}
            </Text>
          )}
          {secret?.text ? (
            <View style={styles.block}>
              <Text style={styles.secret} testID="secret-text">
                {secret.text}
              </Text>
            </View>
          ) : null}
        </View>
      </StepList>
      <BackupDone visible={done} title="Profile backed up" body={DONE_BODY[kind] ?? DONE_BODY.text} onDone={finish} />
    </DenseScreen>
  );
}

const useStyles = themedStyles(colors => ({
  content: {gap: 32},
  buttons: {gap: 8},
  // The fill and radius of the word cells (PhraseGrid). Monospace (a sans face on both platforms):
  // a key or free text is read character by character. Spaces and line breaks show as stored.
  block: {
    borderRadius: radius.lg,
    backgroundColor: colors.fillSubtle,
    paddingHorizontal: 20,
    paddingVertical: 16,
  },
  secret: {fontFamily: MONO, fontSize: 16, lineHeight: 24, color: colors.text},
  // The footnote style of the backup password screen (CloudPassword).
  note: {color: colors.textSecondary, opacity: colors.opacityQuiet},
}));
