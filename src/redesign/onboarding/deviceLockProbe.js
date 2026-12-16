// "Lock your wallet" (option B): can this phone do it, and the words the Lock step uses.
import {Platform} from 'react-native';
import {getDeviceLockSecretStatus, getDeviceLockSupport} from '../../utils/keychain/deviceLock';
import {biometryIcon, biometryName} from '../logic/biometry';

// {supported, reason, biometric}. A wallet on this phone already opens with the stored secret: the
// Lock step never writes over it (the onboarding after "Restore from backup" runs with the old
// accounts still there; only a secret that is gone may be replaced). Never throws.
export async function probeDeviceLock({biometry = null, accounts = [], deps = {}} = {}) {
  const support = await (deps.getDeviceLockSupport ?? getDeviceLockSupport)({biometry});
  if (!support?.supported) return support ?? {supported: false, reason: 'unavailable', biometric: false};
  if ((accounts ?? []).some(account => account?.deviceLock === true)) {
    const status = await (deps.getDeviceLockSecretStatus ?? getDeviceLockSecretStatus)();
    if (status !== 'missing') return {supported: false, reason: 'in-use', biometric: false};
  }
  return support;
}

const cap = s => s.charAt(0).toUpperCase() + s.slice(1);

// The copy of the Lock step (spec draft, STE): what opens the wallet and what is the backup.
// support: the probe result; biometry: getSupportedBiometryType().
export function lockCopy(support, biometry, os = Platform.OS) {
  const ios = os === 'ios';
  const biometric = support?.biometric === true;
  const head = 'Your wallet is encrypted on this phone.';
  const tail = 'Nothing goes to Valu.';
  if (!biometric) {
    return ios
      ? {button: 'Use passcode', body: `${head} Your iPhone passcode opens it. ${tail}`, icon: 'lock48'}
      : {button: 'Use screen lock', body: `${head} Your screen lock opens it. ${tail}`, icon: 'lock48'};
  }
  if (ios) {
    const name = biometryName(biometry); // Face ID, Touch ID
    return {
      button: `Use ${name}`,
      body: `${head} ${name} opens it. Your iPhone passcode is the backup. ${tail}`,
      icon: biometryIcon(biometry),
    };
  }
  const fingerprint = biometry?.display_name === 'Fingerprint';
  const name = fingerprint ? 'fingerprint' : biometryName(biometry);
  return {
    button: `Use ${name}`,
    body: `${head} ${fingerprint ? 'Your fingerprint' : cap(name)} opens it. Your screen lock is the backup. ${tail}`,
    icon: biometryIcon(biometry),
  };
}

// The title of the system prompt that proves the lock at setup.
export const SETUP_PROMPT = 'Lock Valu Wallet';
