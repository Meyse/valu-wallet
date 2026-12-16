// Unlock and wallet check of a "Lock your wallet" account (option B): the system prompt (Face ID or
// the passcode; Android: BiometricPrompt with "Use PIN") gives the wallet secret, which opens the
// account where a typed password would. There is no password the user could type. The secret is
// passed on at once and never kept, logged or shown.
import {
  DEVICE_LOCK_ERRORS,
  getDeviceLockSecretStatus,
  readDeviceLockSecret,
} from '../../utils/keychain/deviceLock';

// The error of a password that does not open the account (as accountActions isWrongPasswordError;
// a copy, so this module does not load the account actions and the store).
const isWrongPasswordError = e => {
  const m = String(e?.message ?? e ?? '');
  return /incorrect password/i.test(m) || /failed to validate and initialize account/i.test(m);
};

// 'cancelled' (a retry can work), 'missing' (the secret is gone for good: only the backup opens the
// wallet), 'no-lock' (no passcode or screen lock now), 'failed' (try again).
export const lockStateOfError = error => {
  switch (error?.code) {
    case DEVICE_LOCK_ERRORS.CANCELLED:
      return 'cancelled';
    case DEVICE_LOCK_ERRORS.MISSING:
      return 'missing';
    case DEVICE_LOCK_ERRORS.NO_LOCK:
      return 'no-lock';
    default:
      return 'failed';
  }
};

// Before any prompt: is the secret still there? 'missing' | 'no-lock' | null (present or not known:
// the prompt decides).
export async function lockStateAtStart({deps = {}} = {}) {
  const status = await (deps.getDeviceLockSecretStatus ?? getDeviceLockSecretStatus)();
  if (status === 'missing') return 'missing';
  if (status === 'no-lock') return 'no-lock';
  return null;
}

// {secret} or {state}. One prompt.
export async function readSecret(title, {deps = {}} = {}) {
  try {
    return {secret: await (deps.readDeviceLockSecret ?? readDeviceLockSecret)(title)};
  } catch (e) {
    return {state: lockStateOfError(e)};
  }
}

// The wallet check before the recovery phrase or a chip backup (useWalletAuth): the prompt, then the
// same check as a typed password (check(secret) decrypts the stored seeds). Resolves the result of
// check, or {state} when no secret came ('cancelled', 'missing', 'no-lock', 'failed').
export async function checkWithDeviceLock(title, check, {deps = {}} = {}) {
  const read = await readSecret(title, {deps});
  if (read.state) return {state: read.state};
  try {
    return await check(read.secret);
  } catch (e) {
    // The stored secret does not open this wallet: the phone can no longer open it. Any other
    // failure (storage busy, a load error) is a retry, never the restore path.
    return {state: isWrongPasswordError(e) ? 'missing' : 'failed'};
  }
}

// Redux selector: the open account is a phone lock account (its stored record says so; the record,
// not the session copy, follows "Add a password").
export const selectOpenDeviceLock = state => {
  const auth = state?.authentication;
  const hash = auth?.activeAccount?.accountHash;
  if (hash == null) return false;
  return (auth.accounts ?? []).find(account => account.accountHash === hash)?.deviceLock === true;
};
