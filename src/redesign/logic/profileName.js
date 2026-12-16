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
