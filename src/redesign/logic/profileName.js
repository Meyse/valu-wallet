// Profile name rule of V11 "Name your account" (Paper "Onboarding - Valu login", flow note
// 2026-12-08); since 2026-12-17 the rule of the rename on the Profile tab. The rule is the one the source already has (ChooseName.js, storeUser in
// authDataStorage.js): 1 to 50 characters, no character rule, and a duplicate is an exact match
// with the id of a profile on the phone ("Main" and "main" are two names). New here: the spaces at
// both ends are cut, and the field stops at PROFILE_NAME_MAX characters. 16 since 2026-12-17 (Max,
// Edit profile): the narrowest row that shows the name (Select profile, 162 px on a 390 px iPhone)
// shows 16 characters in full. Names made before (up to 50) stay as they are until a rename; the
// cloud backup keeps its own limit (cloudBackup.js BACKUP_NAME_MAX), so they still restore.
export const PROFILE_NAME_MAX = 16;

// accounts: the profiles on the phone (state.authentication.accounts, each with its name in `id`).
// Returns the cut name and one status: 'empty' | 'tooLong' | 'duplicate' | 'valid'.
export const checkProfileName = (raw, accounts = []) => {
  const name = (raw ?? '').trim();
  if (name.length === 0) return {name, status: 'empty'};
  if (name.length > PROFILE_NAME_MAX) return {name, status: 'tooLong'};
  if (accounts.some(a => a?.id === name)) return {name, status: 'duplicate'};
  return {name, status: 'valid'};
};

// The name the app gives a new profile (Max, 2026-12-17: onboarding asks no name): "Profile 1", or
// the next free number. taken: the names in use on the phone, both the stored names (account.id,
// the key of the profile's records) and the shown names (the look's name, set by a rename). A
// number is free when no name matches it, case and spaces at both ends ignored, so a new profile
// never shares its records' key with an old one and never shows the same name as another.
export const AUTO_PROFILE_NAME = 'Profile';
export const nextProfileName = (taken = []) => {
  const used = new Set(
    (taken ?? []).filter(n => typeof n === 'string').map(n => n.trim().toLowerCase()),
  );
  for (let n = 1; ; n += 1) {
    const name = `${AUTO_PROFILE_NAME} ${n}`;
    if (!used.has(name.toLowerCase())) return name;
  }
};

// A profile restored from a cloud backup shows the name stored in the backup (Max, 2026-12-17). When
// another profile on the phone shows that name (the rule of the rename: an exact match with a shown
// name), it gets the next free number: "Main 2", "Main 3". The name stays within PROFILE_NAME_MAX.
// shown: the shown names of the profiles on the phone (the look's name, else the stored name).
export const uniqueShownName = (name, shown = []) => {
  const used = new Set((shown ?? []).filter(n => typeof n === 'string'));
  if (!used.has(name)) return name;
  for (let n = 2; ; n += 1) {
    const tail = ` ${n}`;
    const candidate = `${name.slice(0, PROFILE_NAME_MAX - tail.length).trimEnd()}${tail}`;
    if (!used.has(candidate)) return candidate;
  }
};

// Rename (Profile tab, Edit profile): the rule of checkProfileName, with a duplicate being an exact
// match with the shown name of another profile. The stored name (account.id) never changes, so it
// is not compared. others: the shown names of the other profiles. current: this profile's shown
// name. Adds the status 'same' (the name did not change).
export const checkProfileRename = (raw, others = [], current = null) => {
  const name = (raw ?? '').trim();
  if (name.length === 0) return {name, status: 'empty'};
  if (name.length > PROFILE_NAME_MAX) return {name, status: 'tooLong'};
  if (current != null && name === current) return {name, status: 'same'};
  if ((others ?? []).some(n => n === name)) return {name, status: 'duplicate'};
  return {name, status: 'valid'};
};
