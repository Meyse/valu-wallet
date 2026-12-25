// Pure rules of the account switcher (Paper page "Accounts - switcher and Add account", draft
// 2026-12-08). No storage, no keys. The user-facing word is "account"; code names may say profile.
import {Platform} from 'react-native';

// The letter of the tile and the avatar: the first character of the name, in capitals.
export const accountInitial = name => {
  const first = Array.from(String(name ?? '').trim())[0];
  return first ? first.toLocaleUpperCase() : '?';
};

// The second line of a row: a Valu ID as it is ("firstname_lastname.valuid@"), an address short
// ("RMk4…x8Qe"). Nothing when the account has no public identifier yet.
export const shortPublicId = publicId => {
  if (typeof publicId !== 'string' || publicId.length === 0) return null;
  if (publicId.includes('@') || publicId.length <= 12) return publicId;
  return `${publicId.slice(0, 4)}…${publicId.slice(-4)}`;
};

// PLACEHOLDER (Max, 2026-12-15): a profile with no photo or icon yet gets a starting icon and colour
// from the profile key. A Valu ID shows only when the profile has one: the free ID claimed on
// Customize your profile (Registering, then Registered), or a real ID in publicId (with "@"). No
// made-up ID from the name (Android QA 2026-12-15: "qa_new_user.valu@" showed and does not exist).
const PLACEHOLDER_ICONS = [
  {emoji: '☕', color: '#5DB9BA'},
  {emoji: '🎮', color: '#F0803C'},
  {emoji: '🌿', color: '#5FA86B'},
  {emoji: '🎧', color: '#8A72E8'},
  {emoji: '🌙', color: '#4C6FD8'},
];

// state/profileLook.js VALU_ID_SHOWN (kept here: this file has no storage import).
const SHOWN_ID_STATUSES = ['claiming', 'registering', 'registered'];

export const placeholderIcon = key => {
  let sum = 0;
  for (const ch of String(key ?? '')) sum = (sum * 31 + ch.codePointAt(0)) >>> 0;
  return PLACEHOLDER_ICONS[sum % PLACEHOLDER_ICONS.length];
};

// The profile's real Valu ID (publicId with "@"), or null.
export const profileValuId = account =>
  typeof account?.publicId === 'string' && account.publicId.includes('@') ? account.publicId : null;

// The icons and colours of the icon picker (Figma B4, B5 "Customize your profile"): the six of
// Figma first, in their order, then the rest of the app's set. label: what a screen reader says for
// the choice. The placeholder icons are in these sets.
export const PROFILE_EMOJIS = [
  {emoji: '🎮', label: 'Game controller'},
  {emoji: '🚀', label: 'Rocket'},
  {emoji: '⚽', label: 'Football'},
  {emoji: '☕', label: 'Coffee'},
  {emoji: '🧁', label: 'Cupcake'},
  {emoji: '🧵', label: 'Thread'},
  {emoji: '🌿', label: 'Leaf'},
  {emoji: '🎧', label: 'Headphones'},
  {emoji: '🌙', label: 'Moon'},
  {emoji: '🎨', label: 'Paint palette'},
  {emoji: '🐾', label: 'Paw prints'},
  {emoji: '⭐', label: 'Star'},
];
// Two colours of the earlier set look the same as a Figma colour (#FF2D55 as #FF2651, #5BC8E6 as
// #5DCFE6): not offered, still valid for an icon chosen before (LEGACY_PROFILE_COLORS).
export const PROFILE_COLORS = [
  {color: '#FF2651', label: 'Red'},
  {color: '#FF6B1B', label: 'Orange'},
  {color: '#FFD56F', label: 'Yellow'},
  {color: '#899BFF', label: 'Lavender'},
  {color: '#5DB9BA', label: 'Teal'},
  {color: '#5DCFE6', label: 'Light blue'},
  {color: '#F0803C', label: 'Amber'},
  {color: '#5FA86B', label: 'Green'},
  {color: '#8A72E8', label: 'Purple'},
  {color: '#4C6FD8', label: 'Blue'},
];
const LEGACY_PROFILE_COLORS = ['#FF2D55', '#5BC8E6'];

// The check on a chosen colour (Figma B5: white): white or the dark label colour, whichever has
// more contrast on that colour (accessibility rule 2, 3:1; theme/contrastPairs.js lists each pair).
const CHECK_LIGHT = '#FFFFFF';
const CHECK_DARK = '#3D3D3D';
const luminance = hex => {
  const c = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255).map(v => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
};
const ratio = (a, b) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};
export const checkColorOn = hex => (ratio(CHECK_LIGHT, hex) >= ratio(CHECK_DARK, hex) ? CHECK_LIGHT : CHECK_DARK);

// A stored icon only when both parts are choices of the picker (a damaged record shows the
// placeholder).
export const validProfileIcon = icon =>
  icon != null &&
  PROFILE_EMOJIS.some(e => e.emoji === icon.emoji) &&
  (PROFILE_COLORS.some(c => c.color === icon.color) || LEGACY_PROFILE_COLORS.includes(icon.color))
    ? {emoji: icon.emoji, color: icon.color}
    : null;

// What the app shows for a profile: the name, icon and photo of its look (state/profileLook.js,
// set on Customize your profile) or, without one, the stored name and the placeholder icon. The
// stored name (account.id) stays the key of the profile's records; the look changes only what shows.
// photo: a file URI, or null (the placeholder photo).
export const profileShown = (account, look = null) => {
  const name = typeof look?.name === 'string' && look.name.trim().length > 0 ? look.name : account?.id ?? '';
  return {
    name,
    icon: validProfileIcon(look?.icon) ?? placeholderIcon(account?.accountHash),
    photo: typeof look?.photo === 'string' ? look.photo : null,
    // The free ValuID chosen on Create your Valu ID ({fqn, status}) while it is or may become the
    // profile's (claiming, registering, registered); null after a refusal or a failure.
    valuId: look?.valuId?.fqn && SHOWN_ID_STATUSES.includes(look.valuId.status) ? look.valuId : null,
  };
};

// The name the app shows for a profile (the unlock prompt, the cloud backup file): the name of its
// look, else the stored name.
export const profileDisplayName = (account, look = null) => profileShown(account, look).name;

// Rows of the sheet (S1, S2) and of Manage (M1), in the stored order.
// backups: {[accountHash]: backup record or null} (state/backupState.js).
// looks: {[accountHash]: look} (state/profileLook.js): the name, icon and photo the user chose.
export const accountRows = (accounts = [], openHash = null, backups = {}, looks = {}) =>
  accounts.map(account => {
    const shown = profileShown(account, looks?.[account.accountHash]);
    return {
      accountHash: account.accountHash,
      name: shown.name,
      initial: accountInitial(shown.name),
      line: shortPublicId(account.publicId),
      valuId: shown.valuId?.fqn ?? profileValuId(account),
      icon: shown.icon,
      photo: shown.photo,
      open: account.accountHash === openHash,
      notBackedUp: backups?.[account.accountHash]?.needsBackup === true,
    };
  });

// R1: only the open account, never the last one.
export const canRemoveAccount = (accounts = [], accountHash, openHash) =>
  accountHash != null &&
  accountHash === openHash &&
  accounts.length > 1 &&
  accounts.some(account => account.accountHash === accountHash);

// R1: after a removal the app opens the account used before, else the first in the list.
export const accountAfterRemoval = (accounts = [], removedHash, previousHash) => {
  const rest = accounts.filter(account => account.accountHash !== removedHash);
  return rest.find(account => account.accountHash === previousHash) ?? rest[0] ?? null;
};

// M1: the stored row heights (by account) after a row measured `height` (dp). Android puts a row on
// whole pixels, so at a non-integer density the same row measures up to one pixel more or less at
// another place. A change of 1 dp or less is kept out: else the step and the row positions feed
// each other and the card moves up and down on each frame.
export const storeRowHeight = (heights, accountHash, height) => {
  const next = Math.ceil(height);
  const prev = heights[accountHash];
  if (prev != null && Math.abs(next - prev) <= 1) return heights;
  return {...heights, [accountHash]: next};
};

// M1: the list order after moving the account at `from` to `to`.
// What a screen reader says after a move in Manage profiles. to: the new index (from 0).
export const movedText = (name, to, count) => `${name} moved to position ${to + 1} of ${count}`;

export const moveAccount = (hashes, from, to) => {
  if (from === to || from < 0 || to < 0 || from >= hashes.length || to >= hashes.length) {
    return hashes;
  }
  const next = hashes.slice();
  const [moved] = next.splice(from, 1);
  next.splice(to, 0, moved);
  return next;
};

// A5: the account that holds a wallet with one of these public identifiers.
export const accountHoldingWallet = (accounts = [], publicIds = []) =>
  accounts.find(account => account.publicId != null && publicIds.includes(account.publicId)) ??
  null;

// The body line of the unlock screen (U1): the account it opens, by name, when the phone holds more
// than one account (a phone from the old app can hold accounts with different passwords). One
// account: the app name, as before. A long name is cut in the middle ("My savings…for travel"), so
// two names that start the same stay apart and the line stays short; full: true gives the whole
// name (screen readers).
export const UNLOCK_NAME_MAX = 24;
const UNLOCK_NAME_TAIL = 9;
// lead: what the user does (a phone lock account: "Use Face ID or your passcode").
export const unlockPromptText = (
  accounts = [],
  account = null,
  {full = false, lead = 'Enter your password'} = {},
) => {
  const chars = Array.from(String(account?.id ?? ''));
  if ((accounts ?? []).length < 2 || chars.length === 0) {
    return `${lead} to unlock Valu Wallet.`;
  }
  let name = chars.join('');
  if (!full && chars.length > UNLOCK_NAME_MAX) {
    const head = chars.slice(0, UNLOCK_NAME_MAX - UNLOCK_NAME_TAIL - 1).join('').trimEnd();
    const tail = chars.slice(-UNLOCK_NAME_TAIL).join('').trimStart();
    name = `${head}…${tail}`;
  }
  return `${lead} to unlock ${name}.`;
};

// The value of the Security row (Account tab). A phone lock account (option B): "Phone lock", as
// the Security screen says (the lock opens it; there is no Face ID switch to be on or off). Else
// "<biometry> on/off" when the phone has biometry, else none. bioName: biometryName(biometry).
export const securityRowValue = (record, biometry, bioName) => {
  if (record?.deviceLock === true) return 'Phone lock';
  if (!biometry?.biometry) return null;
  return `${bioName.charAt(0).toUpperCase()}${bioName.slice(1)} ${record?.biometry ? 'on' : 'off'}`;
};

// The body of the password sheet for an account from the old wallet UI with its own password. After
// the one entry it opens as the open account does: with the wallet password, or with the phone lock
// when the open account is a phone lock account ("Lock your wallet", option B).
export const otherPasswordBody = (sessionDeviceLock = false) =>
  `This profile still has its own password from the old wallet. Enter it once. After that, ${
    sessionDeviceLock ? 'your phone lock' : 'your Valu Wallet password'
  } opens it.`;

// The problem sheet after a switch that did not open the profile: the kind of problem from the error
// of switchAccount, and the body of the sheet. Phone lock accounts (option B) have their own words.
export const switchProblemOf = error =>
  ({DEVICE_LOCK_MISSING: 'lost', DEVICE_LOCK_NO_LOCK: 'no-lock', DEVICE_LOCK_BUSY: 'busy'})[error?.code] ?? 'open';

export const problemBody = (problem, os = Platform.OS) => {
  const lock = os === 'ios' ? 'passcode' : 'screen lock';
  switch (problem) {
    case 'lost':
      return 'This phone can no longer open this profile. Restore it from your backup.';
    case 'no-lock':
      return `This phone has no ${lock} now, so it cannot open this profile. Set a ${lock} and try again.`;
    case 'busy':
      return 'The phone lock is busy. Wait a moment and try again.';
    default:
      return 'Something went wrong. Try again.';
  }
};
