// "Lock your wallet" (option B): can this phone do it, and the words the Lock step uses.
import {Platform} from 'react-native';
import {getDeviceLockSecretStatus, getDeviceLockSupport} from '../../utils/keychain/deviceLock';
import {readStoredAccounts} from '../../utils/asyncStore/authDataStorage';
import {biometryIcon, biometryName} from '../logic/biometry';

// The phone lock accounts (their hashes) on the durable list when the Lock step of this app run last
// wrote a secret, or null (no write yet). The secret it wrote opens none of them (their own secret was
// gone for good, or there were none), so while no other phone lock account appears (a new profile is
// one with a new hash: Creating names it "Profile N"), the stored secret is this run's own and may be
// written over: a closed prompt after the write of a replacement (restore) can be tried again.
let wroteFor = null;

// May the Lock step write a new secret? Only when no wallet on this phone still opens with the stored
// one. The DURABLE account list decides (the store can be empty after a startup that failed before
// it loaded the accounts): a phone lock account there allows a new secret only when the stored one
// is gone for good ('missing') or is the one this run wrote for exactly those accounts (wroteFor); a
// list that cannot be read (a failed, null or undefined read, never taken as an empty list), or a
// status that is not known, refuses. forWrite: the answer is for a write that follows at once, so a
// yes records the accounts it was given for. Resolves true or false; never throws.
export async function secretReplaceable({deps = {}, forWrite = false} = {}) {
  let stored;
  try {
    stored = await (deps.readStoredAccounts ?? readStoredAccounts)();
  } catch (e) {
    return false;
  }
  if (!Array.isArray(stored)) return false;
  const locked = stored.filter(account => account?.deviceLock === true).map(account => account?.accountHash);
  let ok = locked.length === 0 || (wroteFor != null && locked.every(hash => hash != null && wroteFor.has(hash)));
  if (!ok) {
    try {
      ok = (await (deps.getDeviceLockSecretStatus ?? getDeviceLockSecretStatus)()) === 'missing';
    } catch (e) {
      ok = false;
    }
  }
  if (ok && forWrite) wroteFor = new Set(locked);
  return ok;
}

// Tests only: forget the write of an earlier test.
export const forgetSecretWrite = () => {
  wroteFor = null;
};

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
      ? {button: 'Use passcode', body: `${head} Your iPhone passcode opens ValuMe. ${tail}`, icon: 'lock48'}
      : {button: 'Use screen lock', body: `${head} Your screen lock opens ValuMe. ${tail}`, icon: 'lock48'};
  }
  if (ios) {
    const name = biometryName(biometry); // Face ID, Touch ID
    return {
      button: `Use ${name}`,
      body: `${head} ${name} opens ValuMe. Your iPhone passcode is the backup. ${tail}`,
      icon: biometryIcon(biometry),
    };
  }
  const fingerprint = biometry?.display_name === 'Fingerprint';
  const name = fingerprint ? 'fingerprint' : biometryName(biometry);
  return {
    button: `Use ${name}`,
    body: `${head} ${fingerprint ? 'Your fingerprint' : cap(name)} opens ValuMe. Your screen lock is the backup. ${tail}`,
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
export const SETUP_PROMPT = 'Lock ValuMe';
