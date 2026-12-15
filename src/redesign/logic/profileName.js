// Profile name rule of V11 "Name your account" (Paper "Onboarding - Valu login", flow note
// 2026-12-08). The rule is the one the source already has (ChooseName.js, storeUser in
// authDataStorage.js): 1 to 50 characters, no character rule, and a duplicate is an exact match
// with the id of a profile on the phone ("Main" and "main" are two names). New here: the spaces at
// both ends are cut, and the field stops at 50 characters.
export const PROFILE_NAME_MAX = 50;

// accounts: the profiles on the phone (state.authentication.accounts, each with its name in `id`).
// Returns the cut name and one status: 'empty' | 'tooLong' | 'duplicate' | 'valid'.
export const checkProfileName = (raw, accounts = []) => {
  const name = (raw ?? '').trim();
  if (name.length === 0) return {name, status: 'empty'};
  if (name.length > PROFILE_NAME_MAX) return {name, status: 'tooLong'};
  if (accounts.some(a => a?.id === name)) return {name, status: 'duplicate'};
  return {name, status: 'valid'};
};

// The name the ID was made from, in readable form: the default profile name. "_" and "-" become
// spaces; a word in lower case gets a capital first letter ("bob_stones" -> "Bob Stones"; "McKay"
// stays). null when nothing is left.
export const readableIdName = name => {
  const words = String(name ?? '')
    .replace(/[_-]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map(w => (w === w.toLowerCase() ? w.charAt(0).toUpperCase() + w.slice(1) : w));
  return words.length ? words.join(' ') : null;
};

// "I'm new to Valu" (Max, 2026-12-15): no name step before the password. Creating names the new
// profile after the name of its Valu ID in readable form (readableIdName below:
// "bob_stones" -> "Bob Stones"), or "My profile" with no ID; "<name> 2", "<name> 3" when the phone
// has that name. The user can change the shown name on Customize your profile
// (state/profileLook.js). taken: names that the stored profiles hold although the store did not
// list them (Creating learns them from a refused creation).
export const DEFAULT_PROFILE_NAME = 'My profile';

export const defaultProfileName = (accounts = [], taken = [], base = null) => {
  const used = new Set([...(accounts ?? []).map(a => a?.id), ...(taken ?? [])]);
  // Room for " 99" inside the 50 characters.
  const start = (typeof base === 'string' && base.trim() ? base.trim() : DEFAULT_PROFILE_NAME).slice(0, PROFILE_NAME_MAX - 3).trim();
  for (let n = 1; ; n += 1) {
    const name = n === 1 ? start : `${start} ${n}`;
    if (!used.has(name)) return name;
  }
};
