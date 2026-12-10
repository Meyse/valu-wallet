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

// Rows of the sheet (S1, S2) and of Manage (M1), in the stored order.
// backups: {[accountHash]: backup record or null} (state/backupState.js).
export const accountRows = (accounts = [], openHash = null, backups = {}) =>
  accounts.map(account => ({
    accountHash: account.accountHash,
    name: account.id,
    initial: accountInitial(account.id),
    line: shortPublicId(account.publicId),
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
// account: the app name, as before. A long name ends in "…" so it stays on one line, as the name in
// the Account tab pill and the account rows does (one line, cut at the end).
export const UNLOCK_NAME_MAX = 24;
export const unlockPromptText = (accounts = [], account = null) => {
  const chars = Array.from(String(account?.id ?? ''));
  if ((accounts ?? []).length < 2 || chars.length === 0) {
    return 'Enter your password to unlock Valu Wallet.';
  }
  // A cut name ends the line with "…" (no full stop after it).
  if (chars.length > UNLOCK_NAME_MAX) {
    return `Enter your password to unlock ${chars.slice(0, UNLOCK_NAME_MAX - 1).join('').trimEnd()}…`;
  }
  return `Enter your password to unlock ${chars.join('')}.`;
};
