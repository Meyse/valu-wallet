// Use Face ID step (Max 2026-12-16): "Turn on Face ID" shows the system biometric prompt at the tap,
// before any key of the wallet is stored. The app has no call that shows a bare prompt, so this
// writes a check item that holds no secret (a fixed word) behind biometry, reads it back behind the
// prompt, and deletes it again. iOS: a keychain item with BIOMETRY_CURRENT_SET (Face ID or Touch ID,
// the first use also shows the Face ID permission alert); the write itself shows no prompt.
// Android: react-native-keychain's RSA storage with biometry, whose read opens BiometricPrompt.
// Resolves 'ok', 'cancelled' (the user closed the prompt, or the attempt is no longer current) or
// 'failed'. Never throws.
// isCurrent (optional): checked after the write, before the read; when it is false (the caller's step
// was left during the write) no prompt shows and the result is 'cancelled'. As LockWallet's beforeStore.
import {Platform} from 'react-native';
import * as Keychain from 'react-native-keychain';
import {INTERNAL_APP_ID} from '../../../env/index';
import {withSystemPrompt} from '../systemPrompt';

export const BIOMETRIC_CHECK = Object.freeze({OK: 'ok', CANCELLED: 'cancelled', FAILED: 'failed'});

const SERVICE = `${INTERNAL_APP_ID}_BiometricCheckV1`;
const CHECK_VALUE = 'check';

// iOS: the OSStatus or LAError code of react-native-keychain (errSecUserCanceled, LAError userCancel,
// systemCancel, appCancel). Android: BiometricPrompt ERROR_CANCELED (5), ERROR_USER_CANCELED (10),
// ERROR_NEGATIVE_BUTTON (13) in the message "code: N, msg: ...".
const IOS_CANCELLED = new Set(['-128', '-2', '-4', '-9']);
const ANDROID_CANCELLED = /code: (5|10|13)\b/;

export const isBiometricCheckCancel = error => {
  const message = String(error?.message ?? '');
  if (Platform.OS === 'ios' && IOS_CANCELLED.has(String(error?.code ?? ''))) return true;
  if (Platform.OS === 'android' && ANDROID_CANCELLED.test(message)) return true;
  return /cancel/i.test(message);
};

const writeOptions = () =>
  Platform.OS === 'ios'
    ? {
        service: SERVICE,
        accessControl: Keychain.ACCESS_CONTROL.BIOMETRY_CURRENT_SET,
        accessible: Keychain.ACCESSIBLE.WHEN_PASSCODE_SET_THIS_DEVICE_ONLY,
      }
    : // Android may reuse a passed prompt for about 5 seconds, so a second tap soon after shows no
      // prompt. Accepted: it is the same user who just passed the prompt.
      {
        service: SERVICE,
        accessControl: Keychain.ACCESS_CONTROL.BIOMETRY_ANY,
        storage: Keychain.STORAGE_TYPE.RSA,
      };

const removeCheckItem = async () => {
  try {
    await Keychain.resetGenericPassword({service: SERVICE});
  } catch (e) {
    // The item holds no secret; a left-over one is written over next time.
  }
};

export async function confirmBiometric(title, {isCurrent = null} = {}) {
  try {
    await Keychain.setGenericPassword(INTERNAL_APP_ID, CHECK_VALUE, writeOptions());
    if (isCurrent && !(await isCurrent())) return BIOMETRIC_CHECK.CANCELLED;
    const read = await withSystemPrompt(() => Keychain.getGenericPassword({service: SERVICE, authenticationPrompt: {title}}));
    return read && read.password === CHECK_VALUE ? BIOMETRIC_CHECK.OK : BIOMETRIC_CHECK.FAILED;
  } catch (e) {
    return isBiometricCheckCancel(e) ? BIOMETRIC_CHECK.CANCELLED : BIOMETRIC_CHECK.FAILED;
  } finally {
    await removeCheckItem();
  }
}
