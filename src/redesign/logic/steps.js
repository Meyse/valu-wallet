// Step order of the redesigned onboarding (flow note, rounds 5 to 7; Valu login draft 2026-12-08;
// "I'm new to Valu" path, Max 2026-12-15).
// Create ("I'm new to Valu", Max's review 2026-12-15): Create your Valu ID, password, Face ID,
// Creating (the ID claim starts there, in the background, state/valuIdClaim.js), the identity check,
// Customize your profile, Welcome to ValuMe. The Valu ID is not the profile name: Creating names the
// profile after the ID name in readable form (logic/profileName.js), and the user can change the
// shown name on Customize your profile. No recovery phrase
// in onboarding: the backup comes later, inside the wallet. Import ("Wallet recovery"): a way from
// the sheet on Welcome (phrase or key, QR, NFC chip, cloud backup), then name, password and Face ID. The first screen of each lane counts as the import step. The name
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
  password: 'CreatePassword',
  faceId: 'UseFaceId',
  creating: 'Creating',
  verifyIdentity: 'VerifyIdentity',
  profile: 'CustomizeProfile',
  profileIcon: 'ChooseProfileIcon',
  welcomeDone: 'WelcomeValuMe',
};

// Identity check (Sumsub, Max 2026-12-15): after Creating, because the check needs the wallet key
// and a failed check must never lose the wallet. In the step list it follows Face ID (Figma: Device
// key, then the check). Free, and the user can do it later (Home card). Not in Add account.
// Create only: Customize your profile and Welcome to ValuMe after the check (Figma ap-18 to ap-23).
// The icon picker (ap-21, ap-22) opens from Customize your profile and is not a step of its own.
export const CREATE_PATH = [
  ROUTES.welcome,
  ROUTES.valuId,
  ROUTES.password,
  ROUTES.faceId,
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
  ROUTES.password,
  ROUTES.faceId,
  ROUTES.creating,
  ROUTES.verifyIdentity,
];

// Next route after `current`. The Face ID step is skipped when the device has no biometry.
// add: Add profile inside the app (A2): no password and no Face ID step, the name step leads to
// Creating, and Creating ends it (no identity check step; the Home card asks). Add profile keeps its
// name step: Welcome opens it for "Create" (Welcome.js).
export const nextRoute = (path, current, {biometry = true, add = false} = {}) => {
  if (add && current === ROUTES.name) return ROUTES.creating;
  if (add && current === ROUTES.creating) return null;
  const order = path === 'import' ? IMPORT_PATH : CREATE_PATH;
  // The key, QR and NFC lanes join the import path where the phrase screen leaves it.
  const from = IMPORT_LANES.includes(current) ? ROUTES.importPhrase : current;
  const i = order.indexOf(from);
  if (i < 0 || i === order.length - 1) return null;
  const next = order[i + 1];
  if (next === ROUTES.faceId && !biometry) return order[i + 2] ?? null;
  return next;
};

export const VERIFY_STEP_NAME = 'Verify your identity';

export const PROFILE_STEP_NAME = 'Customize your profile';

export const VALU_ID_STEP_NAME = 'Create your Valu ID';

// Team step list (Paper round 8) on the step screens: steps done above, the current one, steps next.
// Create: Create your Valu ID, Create password, Use Face ID, Verify your identity, Customize your
// profile. Add profile:
// Name your profile only. Import: Import
// wallet, Name your profile, Create password, Use Face ID, Verify your identity. The
// first screen of each import lane (phrase, key, NFC chip password) is the Import wallet step. The
// Face ID step is left out when the phone has no biometry (as in nextRoute). `bioName` is the name
// of this phone's biometry ("Face ID", "Touch ID").
export const stepListFor = (path, route = ROUTES.faceId, {biometry = true, bioName = 'Face ID', add = false} = {}) => {
  const steps = [
    ...(path === 'import' ? [{route: ROUTES.importPhrase, name: 'Import wallet'}] : []),
    ...(path !== 'import' && !add ? [{route: ROUTES.valuId, name: VALU_ID_STEP_NAME}] : []),
    ...(path === 'import' || add ? [{route: ROUTES.name, name: 'Name your profile'}] : []),
    ...(add ? [] : [{route: ROUTES.password, name: 'Create password'}]),
    ...(biometry && !add ? [{route: ROUTES.faceId, name: `Use ${bioName}`}] : []),
    ...(add ? [] : [{route: ROUTES.verifyIdentity, name: VERIFY_STEP_NAME}]),
    ...(path !== 'import' && !add ? [{route: ROUTES.profile, name: PROFILE_STEP_NAME}] : []),
  ];
  const at = steps.findIndex(s => s.route === (IMPORT_LANES.includes(route) ? ROUTES.importPhrase : route));
  if (at < 0) return {done: [], current: null, next: []};
  return {
    done: steps.slice(0, at).map(s => s.name),
    current: steps[at].name,
    next: steps.slice(at + 1).map(s => s.name),
  };
};
