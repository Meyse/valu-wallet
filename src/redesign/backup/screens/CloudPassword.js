// Backup iCloud 05 - Create backup password, and its states Too weak and No match (Paper p-5-0).
// Android says Google Drive. The gate is the shared rule (logic/password.js) at the cloud level,
// CLOUD_BACKUP_MIN_SCORE (Good): Fair keeps the button off and shows the weak hint.
// "Save to iCloud": the wallet check (Face ID or the wallet password, as before the words) gives
// the seed; the seed and the backup password go to the Saving screen in memory only.
// One form step only, so the step list shows just the current block (flow note, round 10).
// When the account already has a cloud backup, the body adds "This replaces your iCloud backup."
// (Max, 2026-12-09; no Paper state for it, the line uses the body style of the heading). Save stays
// off until the backup record is read; a failed read shows an error line instead.
// Google Drive: a save that comes back from a Google screen with no access shows one line
// (noAccessLine) until the user types or taps Save again.
import React, {useEffect, useRef, useState} from 'react';
import {View} from 'react-native';
import {Text} from '../../components/Text';
import ValuButton from '../../components/ValuButton';
import {DenseScreen, ErrorText, Heading, StepList, TopBar, useFocusOnArrival} from '../../components/Layout';
import {METER_ROOM, Meter, PasswordField} from '../../components/PasswordFields';
import StepIcon from '../../components/StepIcons';
import useSecureScreen from '../../components/useSecureScreen';
import {CLOUD_BACKUP_MIN_SCORE, getPasswordGate, warmPasswordScorer} from '../../logic/password';
import {ELECTRUM} from '../../../utils/constants/intervalConstants';
import {backupLosesPrivateKey} from '../../../utils/cloudBackup/cloudBackup';
import {mayHaveCloudBackup, readBackupStrict} from '../../state/backupState';
import {type} from '../../theme/tokens';
import {themedStyles} from '../../theme/theme';
import {BACKUP_ROUTES, useBackup} from '../BackupContext';
import {useWalletAuth} from '../useWalletAuth';

export default function CloudPassword({navigation, route}) {
  const styles = useStyles();
  const {accountHash, cloud, cloudJob} = useBackup();
  const copy = cloud.copy;
  // A second save: say that it replaces the backup (and its password) before the save. Save stays
  // off until the record is read: a failed read must not look like "no backup" and hide the line.
  // 'reading' | 'replaces' | 'first' | 'failed'
  const [existing, setExisting] = useState('reading');
  const replaces = existing === 'replaces';
  useEffect(() => {
    let live = true;
    readBackupStrict(accountHash).then(
      record => live && setExisting(mayHaveCloudBackup(record) ? 'replaces' : 'first'),
      () => live && setExisting('failed'),
    );
    return () => {
      live = false;
    };
  }, [accountHash]);
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  // Set by the Saving screen (a time, so each return shows the line again).
  const noAccessAt = route?.params?.noAccessAt;
  const [noAccess, setNoAccess] = useState(false);
  useEffect(() => {
    if (noAccessAt) setNoAccess(true);
  }, [noAccessAt]);
  const typePassword = text => {
    setNoAccess(false);
    setPassword(text);
  };
  const typeConfirm = text => {
    setNoAccess(false);
    setConfirm(text);
  };
  // Blocks a second tap while the wallet check runs. A ref, not a spinner on the button: the check
  // waits for the user on a sheet or the system prompt, and on Android a spinner state cleared
  // after Back on that sheet stayed on screen until the next touch.
  const busy = useRef(false);
  const [secondKey, setSecondKey] = useState(false);
  const first = useRef(null);
  const second = useRef(null);
  const gate = getPasswordGate(password, confirm, CLOUD_BACKUP_MIN_SCORE);
  // Android: no Recents picture or screenshot of a shown password.
  useSecureScreen(password.length > 0 || confirm.length > 0);
  const auth = useWalletAuth({
    body: 'Enter the password of this profile to save its backup.',
    prompt: 'Save your profile backup',
  });

  useFocusOnArrival(() => first.current?.focus());
  useEffect(() => {
    const t = setTimeout(warmPasswordScorer, 0);
    return () => clearTimeout(t);
  }, []);

  const save = async () => {
    if (!gate.canContinue || existing === 'reading' || existing === 'failed' || busy.current) return;
    busy.current = true;
    setNoAccess(false);
    try {
      const result = await auth.ask();
      const seed = result?.seeds?.[ELECTRUM];
      if (!seed) return;
      // A restore would give back this wallet without its private (shielded) key: do not save.
      if (backupLosesPrivateKey(result.seeds)) {
        setSecondKey(true);
        return;
      }
      cloudJob.current = {seed, password};
      // The fields do not keep the password behind the Saving screen. A cancelled Google consent
      // comes back here with empty fields.
      setPassword('');
      setConfirm('');
      navigation.navigate(BACKUP_ROUTES.cloudSaving);
    } finally {
      busy.current = false;
    }
  };

  return (
    <DenseScreen
      topBar={<TopBar onBack={() => navigation.goBack()} />}
      footer={
        <ValuButton
          label={copy.saveButton}
          onPress={save}
          disabled={!gate.canContinue || existing === 'reading' || existing === 'failed'}
          testID="cloud-password-save"
        />
      }>
      <StepList>
        <View style={styles.content}>
          <Heading
            icon={<StepIcon name="password" />}
            title={copy.passwordTitle}
            body={replaces ? `${copy.passwordBody}\n${copy.replaceLine}` : copy.passwordBody}
          />
          <View style={styles.fields}>
            <View>
              <PasswordField
                label="Password"
                value={password}
                onChangeText={typePassword}
                inputRef={first}
                returnKeyType="next"
                onSubmit={() => second.current?.focus()}
                revealExtra={METER_ROOM}
                testID="cloud-password-new"
              />
              <Meter strength={gate.strength} />
              <ErrorText>{gate.error === 'weak' ? 'Make it longer. Try 3 or 4 unrelated words.' : null}</ErrorText>
            </View>
            <View>
              <PasswordField
                label="Confirm password"
                value={confirm}
                onChangeText={typeConfirm}
                inputRef={second}
                placeholder="Repeat password"
                returnKeyType="done"
                onSubmit={save}
                error={gate.error === 'mismatch'}
                testID="cloud-password-confirm"
              />
              <ErrorText reveal>{gate.error === 'mismatch' ? 'Passwords do not match. Enter the same password in both fields.' : null}</ErrorText>
            </View>
          </View>
          <Text style={[type.body, styles.footnote]}>{copy.passwordHelper}</Text>
          <ErrorText>
            {secondKey
              ? 'This profile has a second key for private funds. A cloud backup cannot hold it, so nothing was saved.'
              : existing === 'failed'
                ? 'Could not check this profile for an earlier backup. Go back and try again.'
                : noAccess
                  ? copy.noAccessLine
                  : null}
          </ErrorText>
        </View>
      </StepList>
      {auth.element}
    </DenseScreen>
  );
}

const useStyles = themedStyles(colors => ({
  content: {gap: 32},
  fields: {gap: 24},
  footnote: {color: colors.textSecondary, opacity: colors.opacityQuiet},
}));
