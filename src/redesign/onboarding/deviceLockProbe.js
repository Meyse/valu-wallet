// "Lock your wallet" (option B): can this phone do it, and the words the Lock step uses.
import {Platform} from 'react-native';
import {getDeviceLockSecretStatus, getDeviceLockSupport} from '../../utils/keychain/deviceLock';
import {readStoredAccountList} from '../../utils/asyncStore/authDataStorage';
import {biometryIcon, biometryName} from '../logic/biometry';

// May the Lock step write a new secret? Only when the write can never replace a secret that opens a
// profile now on this phone: no phone lock account on the DURABLE list (the store can be empty after
// a startup that failed before it loaded the accounts), or the stored secret is gone for good
// ('missing'). Nothing else is ever taken as proof: no memory of an earlier write of this app run
// (account hashes come from profile names, which a removed and re-added profile reuses, so such a
// note could match a live profile that opens with the stored secret: re-review finding 1). A list
// that cannot be read (a failed or damaged read, anything not a list) refuses, and so does a status
// that is not known. A null record (readStoredAccountList: no account record stored) means no
// profile uses the phone lock, whatever the secret status: an iOS reinstall keeps the keychain
// secret but not the account list, and must still get the Lock step (Face ID phone = Face ID only).
// A real storage failure throws or returns damaged data, and that still refuses. The cost: after a
// restore, a prompt closed after the write leaves a present secret next to the old phone lock
// accounts, so the retry goes on to Create password.
// Resolves true or false; never throws.
export async function secretReplaceable({deps = {}} = {}) {
  let stored;
  try {
    stored = await (deps.readStoredAccountList ?? readStoredAccountList)();
  } catch (e) {
    return false;
  }
  if (stored === null) return true;
  if (!Array.isArray(stored)) return false;
  if (!stored.some(account => account?.deviceLock === true)) return true;
  try {
    return (await (deps.getDeviceLockSecretStatus ?? getDeviceLockSecretStatus)()) === 'missing';
  } catch (e) {
    return false;
  }
}

// {supported, reason, biometric}. A wallet on this phone already opens with the stored secret: the
// Lock step is not offered (the onboarding after "Restore from backup" runs with the old accounts
// still there; only a secret that is gone may be replaced). The Lock step checks again right before
// it writes (secretReplaceable). Never throws.
export async function probeDeviceLock({biometry = null, deps = {}} = {}) {
  const support = await (deps.getDeviceLockSupport ?? getDeviceLockSupport)({biometry});
  if (!support?.supported) return support ?? {supported: false, reason: 'unavailable', biometric: false};
  if (!(await secretReplaceable({deps}))) return {supported: false, reason: 'in-use', biometric: false};
  return support;
}

const cap = s => s.charAt(0).toUpperCase() + s.slice(1);

// The copy of the Lock step (spec draft, STE): what opens the wallet and what is the backup.
// support: the probe result; biometry: getSupportedBiometryType().
export function lockCopy(support, biometry, os = Platform.OS) {
  const ios = os === 'ios';
  const biometric = support?.biometric === true;
  const head = 'Your profiles are encrypted on this phone.';
  const tail = 'Nothing goes to Valu.';
  if (!biometric) {
    return ios
      ? {button: 'Use passcode', body: `${head} Your iPhone passcode opens Valu Wallet. ${tail}`, icon: 'lock48'}
      : {button: 'Use screen lock', body: `${head} Your screen lock opens Valu Wallet. ${tail}`, icon: 'lock48'};
  }
  if (ios) {
    const name = biometryName(biometry); // Face ID, Touch ID
    return {
      button: `Use ${name}`,
      body: `${head} ${name} opens Valu Wallet. Your iPhone passcode is the backup. ${tail}`,
      icon: biometryIcon(biometry),
    };
  }
  const fingerprint = biometry?.display_name === 'Fingerprint';
  const name = fingerprint ? 'fingerprint' : biometryName(biometry);
  return {
    button: `Use ${name}`,
    body: `${head} ${fingerprint ? 'Your fingerprint' : cap(name)} opens Valu Wallet. Your screen lock is the backup. ${tail}`,
    icon: biometryIcon(biometry),
  };
}

// The words for what opens a phone lock account, from the SAME capability check as the Lock step
// (getDeviceLockSupport: Android asks the Keystore prompt for a strong biometric; the legacy
// getSupportedBiometryType gate can say "no biometry" on a phone with a strong fingerprint).
// {biometric: 'Face ID' | 'Touch ID' | 'fingerprint' | ... | null, backup: 'passcode' | 'screen lock'}.
export function deviceLockWords(support, biometry, os = Platform.OS) {
  const ios = os === 'ios';
  const backup = ios ? 'passcode' : 'screen lock';
  if (support?.biometric !== true) return {biometric: null, backup};
  if (ios) return {biometric: biometryName(biometry), backup};
  return {biometric: biometry?.display_name === 'Fingerprint' ? 'fingerprint' : biometryName(biometry), backup};
}

// Unlock copy of a phone lock account (STE): the lead of the prompt line and the button label.
// "Use Face ID or your passcode" / "Use your fingerprint or your screen lock" / "Use your passcode".
export const deviceLockLead = ({biometric, backup}) => {
  if (biometric == null) return `Use your ${backup}`;
  return `Use ${biometric === 'fingerprint' ? 'your fingerprint' : biometric} or your ${backup}`;
};
export const deviceLockButton = ({biometric, backup}) => `Unlock with ${biometric ?? backup}`;

// The title of the system prompt that proves the lock at setup.
export const SETUP_PROMPT = 'Lock Valu Wallet';
