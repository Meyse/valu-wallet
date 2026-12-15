// Pure rules of the account switcher (Paper page "Accounts - switcher and Add account", draft
// 2026-12-08). No storage, no keys. The user-facing word is "account"; code names may say profile.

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

// PLACEHOLDER (Max, 2026-12-15): a profile has no Valu ID, photo or icon yet (they come with the
// onboarding, later). Until then the name gives a made-up Valu ID ("Profile QA" -> "profile_qa.valu@")
// and the profile key picks a starting icon and colour. A real Valu ID (publicId with "@") wins.
const PLACEHOLDER_ICONS = [
  {emoji: '☕', color: '#5DB9BA'},
  {emoji: '🎮', color: '#F0803C'},
  {emoji: '🌿', color: '#5FA86B'},
  {emoji: '🎧', color: '#8A72E8'},
  {emoji: '🌙', color: '#4C6FD8'},
];

export const placeholderValuId = name => {
  const slug = String(name ?? '')
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return `${slug || 'profile'}.valu@`;
};

export const placeholderIcon = key => {
  let sum = 0;
  for (const ch of String(key ?? '')) sum = (sum * 31 + ch.codePointAt(0)) >>> 0;
  return PLACEHOLDER_ICONS[sum % PLACEHOLDER_ICONS.length];
};

export const profileValuId = account =>
  typeof account?.publicId === 'string' && account.publicId.includes('@') ? account.publicId : placeholderValuId(account?.id);

// Rows of the sheet (S1, S2) and of Manage (M1), in the stored order.
// backups: {[accountHash]: backup record or null} (state/backupState.js).
export const accountRows = (accounts = [], openHash = null, backups = {}) =>
  accounts.map(account => ({
    accountHash: account.accountHash,
    name: account.id,
    initial: accountInitial(account.id),
    line: shortPublicId(account.publicId),
    valuId: profileValuId(account),
    icon: placeholderIcon(account.accountHash),
    open: account.accountHash === openHash,
    notBackedUp: backups?.[account.accountHash]?.needsBackup === true,
  }));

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
export const unlockPromptText = (accounts = [], account = null, {full = false} = {}) => {
  const chars = Array.from(String(account?.id ?? ''));
  if ((accounts ?? []).length < 2 || chars.length === 0) {
    return 'Enter your password to unlock Valu Wallet.';
  }
  let name = chars.join('');
  if (!full && chars.length > UNLOCK_NAME_MAX) {
    const head = chars.slice(0, UNLOCK_NAME_MAX - UNLOCK_NAME_TAIL - 1).join('').trimEnd();
    const tail = chars.slice(-UNLOCK_NAME_TAIL).join('').trimStart();
    name = `${head}…${tail}`;
  }
  return `Enter your password to unlock ${name}.`;
};
