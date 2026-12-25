// Step order of the redesigned onboarding (flow note, rounds 5 to 7; Valu login draft 2026-12-08;
// "I'm new to Valu" path, Max 2026-12-15; mockup v2, Max 2026-12-16).
// Create ("I'm new to Valu", mockup v2): password, Face ID, Choose your Valu ID, Creating (the ID
// claim starts there, in the background, state/valuIdClaim.js), the identity check, Customize your
// profile, Welcome to Valu Wallet. No recovery phrase in onboarding: the backup comes later, inside the
// wallet. Import ("Wallet recovery"): a way from the sheet on Welcome (phrase or key, QR, NFC chip,
// cloud backup), then password and Face ID. The first screen of each lane counts as the import step.
// No name step (Max, 2026-12-17): Creating names the profile "Profile 1", or the next free number
// (logic/profileName.js nextProfileName); the user renames it on the Profile tab.
export const ROUTES = {
  welcome: 'Welcome',
  valuId: 'CreateValuId',
  importPhrase: 'ImportPhrase',
  scanQr: 'ScanQr',
  importKey: 'ImportKey',
  importNfcPassword: 'ImportNfcPassword',
  importCloud: 'ImportCloud',
  lock: 'LockWallet',
  password: 'CreatePassword',
  faceId: 'UseFaceId',
  creating: 'Creating',
  verifyIdentity: 'VerifyIdentity',
  profile: 'CustomizeProfile',
  welcomeDone: 'WelcomeValuMe',
};

// Identity check (Sumsub, Max 2026-12-15): after Creating, because the check needs the wallet key
// and a failed check must never lose the wallet. Free, and the user can do it later (Home card). Not in Add account.
// Create only: Customize your profile (photo, icon and colour on one screen) and Welcome to Valu Wallet
// after the check.
export const CREATE_PATH = [
  ROUTES.welcome,
  ROUTES.lock,
  ROUTES.password,
  ROUTES.faceId,
  ROUTES.valuId,
  ROUTES.creating,
  ROUTES.verifyIdentity,
  ROUTES.profile,
  ROUTES.welcomeDone,
];

const IMPORT_LANES = [
  ROUTES.importPhrase,
  ROUTES.importKey,
  ROUTES.scanQr,
  ROUTES.importNfcPassword,
  ROUTES.importCloud,
];

export const IMPORT_PATH = [
  ROUTES.welcome,
  ROUTES.importPhrase,
  ROUTES.lock,
  ROUTES.password,
  ROUTES.faceId,
  ROUTES.creating,
  ROUTES.verifyIdentity,
];

// "Lock Valu Wallet" (option B, Max 2026-12-16; Max 2026-12-19: biometrics OR a password, never both): the
// first step after Welcome or the import step, only on a phone with biometrics where the phone lock
// works. Face ID (Touch ID, fingerprint) opens the wallet with a secret the app makes; there is no
// password link, so no Create password and no second Use Face ID step. A phone without biometrics has
// no Lock step: Create password only (no Use Face ID step, it has no biometrics). A phone with
// biometrics where the phone lock cannot work (no passcode or screen lock, Android below 11, or a
// phone lock confirmed not to work: a native setup failure on the Lock step, or a replacement secret
// that cannot be made, LockWallet.js) keeps Create password, then Use Face ID: it is the only way there.
// deviceLock: the Lock step is shown (lockStepShown). lockChoice: 'device' (B chosen) or null; it
// no longer changes the step order (no password link: nothing chooses the password path on a phone
// with the Lock step). skipValuId: another profile on this phone, on the network of the new one,
// has a Valu ID (one free Valu ID per app, Rule 3 of state/oneIdPerApp.js; "I'm new to Valu" from
// Restore from backup on the unlock screen): no "Choose your Valu ID" step, so Creating goes on as
// after Skip (no identity check step, Rule 1).
// The Lock step is shown when the phone lock works AND the phone has biometrics: the probe's
// `biometric` (support.biometric, the same fact lockCopy uses for the button), not ob.biometry, so the
// step's button and the flow cannot disagree.
export const lockStepShown = lock => lock?.supported === true && lock?.biometric === true;

// Is there a Use Face ID step after Create password? The probe decides when it answered that the
// phone lock works (its `biometric`: no biometrics, no Face ID step). Only on a phone the probe calls
// unsupported (or before it answered) the legacy detection (getSupportedBiometryType) decides: there
// Use Face ID is the only way to biometrics (Android below 11, a confirmed phone lock failure).
export const faceIdStepShown = (lock, legacyBiometry) =>
  lock?.supported === true ? lock?.biometric === true : legacyBiometry === true;

// The options of nextRoute for one run from the probe's answer (`lock`, or null) and the legacy
// biometry result: one rule for Welcome, the import lanes and every step after them.
export const flowFor = (lock, legacyBiometry, {add = false, lockChoice = null, skipValuId = false} = {}) => ({
  biometry: faceIdStepShown(lock, legacyBiometry),
  add,
  deviceLock: !add && lockStepShown(lock),
  lockChoice,
  skipValuId,
});

const inFlow = (route, {biometry = true, deviceLock = false, skipValuId = false} = {}) => {
  if (route === ROUTES.valuId) return !skipValuId;
  if (route === ROUTES.lock) return deviceLock;
  if (route === ROUTES.password) return !deviceLock;
  if (route === ROUTES.faceId) return biometry && !deviceLock;
  return true;
};

// Next route after `current`. The Face ID step is skipped when the device has no biometry.
// add: Add profile inside the app (A2): no password and no Face ID step: "Create" (Welcome) and
// the import step lead to Creating, and Creating ends it (no identity check step; the Home card
// asks).
// Welcome and the import step always lead to the Lock step when it is shown.
export const nextRoute = (path, current, {biometry = true, add = false, deviceLock = false, lockChoice = null, skipValuId = false} = {}) => {
  if (add && (current === ROUTES.welcome || IMPORT_LANES.includes(current))) return ROUTES.creating;
  if (add && current === ROUTES.creating) return null;
  const order = path === 'import' ? IMPORT_PATH : CREATE_PATH;
  // The key, QR and NFC lanes join the import path where the phrase screen leaves it.
  const from = IMPORT_LANES.includes(current) ? ROUTES.importPhrase : current;
  const i = order.indexOf(from);
  if (i < 0) return null;
  const flow = {biometry, deviceLock, lockChoice, skipValuId};
  for (let j = i + 1; j < order.length; j += 1) {
    if (inFlow(order[j], flow)) return order[j];
  }
  return null;
};

// The title of the Lock step: the lock opens Valu Wallet, all profiles at once (Max 2026-12-16).
export const LOCK_STEP_NAME = 'Lock Valu Wallet';
