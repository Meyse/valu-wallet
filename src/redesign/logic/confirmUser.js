// "Is it the owner of this profile?" right before an action that cannot be undone. One question, never
// two: the phone's biometry when this profile uses it, else the Valu password.
// - A profile with Face ID or fingerprint on: the system prompt. A cancel is a cancel; no password
//   sheet follows it.
// - No biometry on the phone, off for this profile, or its stored entry is gone or does not open this
//   profile (a new face, another profile's password): the password.
// - A "Lock your wallet" profile (no password exists): the system prompt of the phone lock.
// Resolves {status, reason}. It never throws, and never gives the password, a seed or a key to the
// caller: what the user typed or the prompt gave is only compared with the password of the open
// session. The signing code reads its key itself (utils/auth/authBox.js).
import {useSelector} from 'react-redux';
import store from '../../store';
import {requestPassword} from '../../utils/auth/authBox';
import {isBiometricCheckCancel} from '../../utils/keychain/biometricCheck';
import {getUnlockBiometricPassword, isBiometricPasswordUnavailableError} from '../../utils/keychain/biometrics';
import {getSupportedBiometryType} from '../../utils/keychain/keychain';
import {INCORRECT_PASSWORD_DELAY_ERROR_MS} from '../../utils/constants/errors';
import {captureSessionScope, sessionScopeIsCurrent} from '../../actions/actions/updates/sessionRequests';
import {readSecret, selectOpenDeviceLock} from '../unlock/deviceLockUnlock';
import {biometryIcon} from './biometry';
import {useBiometry} from './biometryCache';

export const CONFIRM = Object.freeze({CONFIRMED: 'confirmed', CANCELLED: 'cancelled', FAILED: 'failed'});

// Why it failed, for the words of the screen:
// 'session'  the profile was locked, closed or switched meanwhile
// 'busy'     another confirmation is open
// 'lockout'  too many wrong tries: the phone wants its own passcode first
// 'missing', 'no-lock'  a phone lock profile that this phone can no longer open (deviceLockUnlock.js)
// 'error'    anything else: try again
export const CONFIRM_FAILURE = Object.freeze({
  SESSION: 'session',
  BUSY: 'busy',
  LOCKOUT: 'lockout',
  MISSING: 'missing',
  NO_LOCK: 'no-lock',
  ERROR: 'error',
});

const confirmed = () => ({status: CONFIRM.CONFIRMED, reason: null});
const cancelled = () => ({status: CONFIRM.CANCELLED, reason: null});
const failed = (reason = CONFIRM_FAILURE.ERROR) => ({status: CONFIRM.FAILED, reason});

// A closed Android prompt: Cancel, the app left the foreground, an earlier prompt still closing, or
// the native time limit of a prompt left open.
const ANDROID_CLOSED = new Set([
  'E_BIOMETRIC_AUTH_CANCELLED',
  'E_BIOMETRIC_ACTIVITY_UNAVAILABLE',
  'E_BIOMETRIC_AUTH_IN_PROGRESS',
  'E_BIOMETRIC_AUTH_TIMEOUT',
]);
// LAErrorBiometryLockout, and the native code of the Android module.
const LOCKOUT = new Set(['-8', 'E_BIOMETRIC_AUTH_PERMANENT_LOCKOUT']);

const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

const defaultDeps = () => ({
  getState: () => store.getState(),
  requestPassword,
  getSupportedBiometryType,
  getUnlockBiometricPassword,
  readSecret,
  wait,
});

// The picture on the button that calls confirmUser: 'face' or 'finger' (transfer/icons.js) exactly when it will
// ask for the phone's biometrics, null when it asks the Valu password or only the phone code. It follows the
// questions of ask() below: change them together. phone: getSupportedBiometryType(), null while not read.
export const confirmIcon = (state, phone) => {
  if (!phone?.biometry || !(selectOpenDeviceLock(state) || state.authentication.activeAccount?.biometry)) return null;
  return biometryIcon(phone) === 'faceId' ? 'face' : 'finger';
};

// The same for a screen, in its first frame (biometryCache.js).
export function useConfirmIcon(navigation) {
  const phone = useBiometry(navigation);
  return useSelector(state => confirmIcon(state, phone));
}

let running = false;

// reason: the line in the system prompt ("Confirm the payment"), from the caller.
// askPassword({check}): shows the password field. check(typed) resolves true or false; a wrong one
// answers after the delay the app uses everywhere. It resolves CONFIRM.CONFIRMED after a check that
// said true, else CONFIRM.CANCELLED. components/useConfirmUser.js has the sheet.
export async function confirmUser({reason, askPassword, deps = null}) {
  // Two answers must never come from one prompt: a second tap gets no confirmation.
  if (running) return failed(CONFIRM_FAILURE.BUSY);
  running = true;
  try {
    return await ask({reason, askPassword, d: {...defaultDeps(), ...(deps || {})}});
  } catch (e) {
    return failed(e?.code === 'SESSION_CHANGED' ? CONFIRM_FAILURE.SESSION : CONFIRM_FAILURE.ERROR);
  } finally {
    running = false;
  }
}

async function ask({reason, askPassword, d}) {
  const state = d.getState();
  const account = state.authentication.activeAccount;
  if (account == null || state.authentication.signedIn === false) return failed(CONFIRM_FAILURE.SESSION);
  const scope = captureSessionScope(state);
  const current = () => sessionScopeIsCurrent(d.getState(), scope);
  // Opens this profile: the same text as the password that opened the session.
  const opens = async value => {
    if (typeof value !== 'string' || value.length === 0) return false;
    return (await d.requestPassword(scope)) === value;
  };
  const yes = () => (current() ? confirmed() : failed(CONFIRM_FAILURE.SESSION));

  if (selectOpenDeviceLock(state)) {
    const read = await d.readSecret(reason);
    if (read.state === 'cancelled') return cancelled();
    if (read.state === 'missing') return failed(CONFIRM_FAILURE.MISSING);
    if (read.state === 'no-lock') return failed(CONFIRM_FAILURE.NO_LOCK);
    if (read.secret == null) return failed();
    return (await opens(read.secret)) ? yes() : failed();
  }

  if (account.biometry && (await d.getSupportedBiometryType().catch(() => null))?.biometry) {
    let password = null;
    try {
      password = (await d.getUnlockBiometricPassword(account.accountHash, reason, {androidPrompt: reason}))?.password ?? null;
    } catch (e) {
      const code = String(e?.code ?? '');
      // First: a store that is gone is no cancel, whatever its text says.
      if (!isBiometricPasswordUnavailableError(e)) {
        if (LOCKOUT.has(code)) return failed(CONFIRM_FAILURE.LOCKOUT);
        if (ANDROID_CLOSED.has(code) || isBiometricCheckCancel(e)) return cancelled();
        return failed();
      }
    }
    if (password != null && (await opens(password))) return yes();
    // The entry cannot open this profile, so biometry is not usable for it: as "no biometry".
  }

  if (!current()) return failed(CONFIRM_FAILURE.SESSION);
  if (typeof askPassword !== 'function') return failed();
  let passed = false;
  const answer = await askPassword({
    check: async typed => {
      const right = await opens(typed);
      if (!right) await d.wait(INCORRECT_PASSWORD_DELAY_ERROR_MS);
      passed = right;
      return right;
    },
  });
  if (answer !== CONFIRM.CONFIRMED || !passed) return cancelled();
  return yes();
}
