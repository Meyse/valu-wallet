// Copy of Change password (not drawn). It never says "all accounts" when an account keeps its own
// password (an account made in the old wallet UI that was not opened in the redesign yet) or its
// phone lock (option B).
// kept: the accounts the password does not open: a name (the account keeps its own password) or
// {name, phoneLock: true} (a phone lock account: a switch to it keeps its phone lock). opened: names of the accounts the new
// password opens (after the change). faceId: 'on' | 'off' (after the change). faceIdBefore: Face ID
// was on before the change; "Face ID is off now" only when it was on and is off now (QA D7).
// biometryName: this phone's name for it ("Face ID" on iPhone, "fingerprint unlock" on Android).

// The name of this phone's biometry (logic/biometry.js biometryName: "Face ID", "Touch ID",
// "fingerprint unlock", "biometric unlock"), at the start of a sentence and before the word "unlock".
const sentenceName = name => `${name.charAt(0).toUpperCase()}${name.slice(1)}`;
const unlockName = name => (/unlock$/.test(name) ? name : `${name} unlock`);

// "A", "A and B", "A, B and C".
export const nameList = names => {
  const list = (names || []).filter(name => typeof name === 'string' && name.length > 0);
  if (list.length <= 1) return list.join('');
  return `${list.slice(0, -1).join(', ')} and ${list[list.length - 1]}`;
};

// Only a switch to such a profile moves it to the shared lock (accountActions.js runSwitch,
// moveToSessionPassword; also with the phone lock on). Opening it from the unlock screen with its own
// password does not (otherAccountOpeningWith), so the copy says "switch to", not "open".
const ownPasswordSentence = names =>
  names.length === 1
    ? `${names[0]} keeps its own password until you switch to it once.`
    : `${nameList(names)} keep their own password until you switch to each of them once.`;
// A phone lock account stays one after a switch (accountActions.js runSwitch).
const phoneLockSentence = names =>
  names.length === 1 ? `${names[0]} keeps its phone lock.` : `${nameList(names)} keep their phone lock.`;

const isPhoneLock = entry => entry != null && typeof entry === 'object' && entry.phoneLock === true;
const entryName = entry => (isPhoneLock(entry) ? entry.name : entry);
// Only entries with a name count.
const keptList = kept =>
  kept.filter(entry => typeof entryName(entry) === 'string' && entryName(entry).length > 0);

// kept: a non-empty keptList.
const keptSentence = kept => {
  const own = kept.filter(entry => !isPhoneLock(entry)).map(entryName);
  const phoneLock = kept.filter(isPhoneLock).map(entryName);
  return [own.length ? ownPasswordSentence(own) : null, phoneLock.length ? phoneLockSentence(phoneLock) : null]
    .filter(Boolean)
    .join(' ');
};

// kept null: not known (still loading, or a read failed): the copy then names no account and
// claims nothing about all of them.
export const changePasswordCopy = ({kept = [], opened = [], faceId = 'on', faceIdBefore = true, biometryName = 'Face ID'} = {}) => {
  const known = Array.isArray(kept);
  const keptNames = known ? keptList(kept) : [];
  const before = !known
    ? 'The new password opens every profile that uses your current password.'
    : keptNames.length === 0
      ? 'The new password opens all profiles on this phone.'
      : `The new password opens every profile that uses your current password. ${keptSentence(keptNames)}`;
  const opens = !known
    ? 'Your password was changed.'
    : keptNames.length === 0
      ? 'The new password opens all profiles on this phone.'
      : `The new password opens ${nameList(opened)}. ${keptSentence(keptNames)}`;
  const done =
    faceIdBefore === true && faceId === 'off' ? `${opens} ${sentenceName(biometryName)} is off now. You can turn it on in Security.` : opens;
  return {before, done};
};

// Copy of the Security rows, by the same rule: "all accounts" only when no account keeps its own
// password. kept: as above (null: not known). biometryName: "Face ID", "Touch ID", ...
export const securityCopy = ({kept = null, biometryName = 'Face ID'} = {}) => {
  const keptNames = Array.isArray(kept) ? keptList(kept) : null;
  if (keptNames != null && keptNames.length === 0) {
    return {
      password: 'One password opens all profiles on this phone.',
      biometry: `One ${unlockName(biometryName)} opens all profiles on this phone.`,
    };
  }
  return {
    password: keptNames == null ? null : keptSentence(keptNames),
    biometry: `One ${unlockName(biometryName)} opens every profile that uses your password.`,
  };
};

// "Add a password" (phone lock on): the profiles are encrypted again with the new password, except
// the ones that keep their own password. kept: as above; the sentence names them only when known.
export const addPasswordKeptNote = kept => {
  const keptNames = Array.isArray(kept) ? keptList(kept) : [];
  return keptNames.length === 0 ? '' : ` ${keptSentence(keptNames)}`;
};
