// Step order of the redesigned onboarding (flow note, rounds 5 to 7; Valu login draft 2026-12-08;
// "I'm new to Valu" path, Max 2026-12-15; mockup v2, Max 2026-12-16).
// Create ("I'm new to Valu", mockup v2): What's your name? (the profile name), password, Face ID,
// Create a Valu@ address (prefilled from the name), Creating (the ID claim starts there, in the
// background, state/valuIdClaim.js), the identity check, Customize your profile, Welcome to ValuMe.
// No recovery phrase in onboarding: the backup comes later, inside the wallet. Import ("Wallet
// recovery"): a way from the sheet on Welcome (phrase or key, QR, NFC chip, cloud backup), then
// name, password and Face ID. The first screen of each lane counts as the import step. The name
// comes after the import step, so a wrong phrase, key or chip fails before the user types a name.
export const ROUTES = {
  welcome: 'Welcome',
  valuId: 'CreateValuId',
  importPhrase: 'ImportPhrase',
  scanQr: 'ScanQr',
  importKey: 'ImportKey',
  importNfcPassword: 'ImportNfcPassword',
  importCloud: 'ImportCloud',
  name: 'NameProfile',
  lock: 'LockWallet',
  password: 'CreatePassword',
  faceId: 'UseFaceId',
  creating: 'Creating',
  verifyIdentity: 'VerifyIdentity',
  profile: 'CustomizeProfile',
  welcomeDone: 'WelcomeValuMe',
};

// Identity check (Sumsub, Max 2026-12-15): after Creating, because the check needs the wallet key
// and a failed check must never lose the wallet. In the step list it follows Face ID (Figma: Device
// key, then the check). Free, and the user can do it later (Home card). Not in Add account.
// Create only: Customize your profile (photo, icon and colour on one screen) and Welcome to ValuMe
// after the check.
export const CREATE_PATH = [
  ROUTES.welcome,
  ROUTES.name,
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
  ROUTES.name,
  ROUTES.lock,
  ROUTES.password,
  ROUTES.faceId,
  ROUTES.creating,
  ROUTES.verifyIdentity,
];

// "Lock your wallet" (option B, Max 2026-12-16): one step after the name. Face ID or the phone
// passcode (Android: the screen lock) opens the wallet with a secret the app makes; "Use a password
// instead" goes on to Create password and Use Face ID, as before. A phone where B cannot work (no
// passcode or screen lock, Android below 11) has no Lock step: Create password and Use Face ID.
// deviceLock: B can work on this phone. lockChoice: 'device' (B chosen), 'password' (the link), or
// null (not chosen yet).
const inFlow = (route, {biometry = true, deviceLock = false, lockChoice = null} = {}) => {
  if (route === ROUTES.lock) return deviceLock;
  if (route === ROUTES.password) return !deviceLock || lockChoice === 'password';
  if (route === ROUTES.faceId) return biometry && (!deviceLock || lockChoice === 'password');
  return true;
};

// Next route after `current`. The Face ID step is skipped when the device has no biometry.
// add: Add profile inside the app (A2): no password and no Face ID step, the name step leads to
// Creating, and Creating ends it (no identity check step; the Home card asks). Add profile keeps its
// name step: Welcome opens it for "Create" (Welcome.js).
// The name step always leads to the Lock step when B can work (also after "Use a password instead"
// and back: the user chooses again there).
export const nextRoute = (path, current, {biometry = true, add = false, deviceLock = false, lockChoice = null} = {}) => {
  if (add && current === ROUTES.name) return ROUTES.creating;
  if (add && current === ROUTES.creating) return null;
  const order = path === 'import' ? IMPORT_PATH : CREATE_PATH;
  // The key, QR and NFC lanes join the import path where the phrase screen leaves it.
  const from = IMPORT_LANES.includes(current) ? ROUTES.importPhrase : current;
  const i = order.indexOf(from);
  if (i < 0) return null;
  const flow = {biometry, deviceLock, lockChoice};
  for (let j = i + 1; j < order.length; j += 1) {
    if (inFlow(order[j], flow)) return order[j];
  }
  return null;
};

export const LOCK_STEP_NAME = 'Lock your wallet';

export const VERIFY_STEP_NAME = 'Verify your identity';

export const PROFILE_STEP_NAME = 'Customize your profile';

export const VALU_ID_STEP_NAME = 'Create your Valu ID';

// Team step list (Paper round 8) on the step screens: steps done above, the current one, steps next.
// Create: Name your profile, Create password, Use Face ID, Create your Valu ID, Verify your
// identity, Customize your profile. Add profile: Name your profile only. Import: Import wallet, Name
// your profile, Create password, Use Face ID, Verify your identity. The first screen of each import
// lane (phrase, key, NFC chip password) is the Import wallet step. The Face ID step is left out when
// the phone has no biometry (as in nextRoute). `bioName` is the name of this phone's biometry
// ("Face ID", "Touch ID").
// Option B: "Lock your wallet" takes the place of Create password and Use Face ID when B can work
// on this phone (deviceLock), until the user takes "Use a password instead" (lockChoice 'password'):
// then the list shows Create password and Use Face ID again.
export const stepListFor = (
  path,
  route = ROUTES.faceId,
  {biometry = true, bioName = 'Face ID', add = false, deviceLock = false, lockChoice = null} = {},
) => {
  const create = path !== 'import' && !add;
  const lockShown = deviceLock && lockChoice !== 'password';
  const steps = [
    ...(path === 'import' ? [{route: ROUTES.importPhrase, name: 'Import wallet'}] : []),
    {route: ROUTES.name, name: 'Name your profile'},
    ...(add || !lockShown ? [] : [{route: ROUTES.lock, name: LOCK_STEP_NAME}]),
    ...(add || lockShown ? [] : [{route: ROUTES.password, name: 'Create password'}]),
    ...(biometry && !add && !lockShown ? [{route: ROUTES.faceId, name: `Use ${bioName}`}] : []),
    ...(create ? [{route: ROUTES.valuId, name: VALU_ID_STEP_NAME}] : []),
    ...(add ? [] : [{route: ROUTES.verifyIdentity, name: VERIFY_STEP_NAME}]),
    ...(create ? [{route: ROUTES.profile, name: PROFILE_STEP_NAME}] : []),
  ];
  const at = steps.findIndex(s => s.route === (IMPORT_LANES.includes(route) ? ROUTES.importPhrase : route));
  if (at < 0) return {done: [], current: null, next: []};
  return {
    done: steps.slice(0, at).map(s => s.name),
    current: steps[at].name,
    next: steps.slice(at + 1).map(s => s.name),
  };
};
