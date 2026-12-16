import {
  encryptkey,
  decryptkey,
} from '../seedCrypt'

import { hashAccountId } from "../crypto/hash";
import {
  CHANNELS_NULL_TEMPLATE,
  DLIGHT_PRIVATE,
  ELECTRUM,
  WYRE_SERVICE, VALU_SERVICE,
} from "../constants/intervalConstants";
import { createAlert } from "../../actions/actions/alert/dispatchers/alert";
import store from '../../store';
import {
  setAccounts,
  setShowHideSeedCorruptionSetting,
  signOut,
  updateSessionKey,
} from '../../actions/actionCreators';
import {
  PERSONAL_DATA_STORAGE_INTERNAL_KEY,
  SERVICE_STORAGE_INTERNAL_KEY,
  USER_DATA_STORAGE_INTERNAL_KEY,
} from '../../../env/index';
import { VALU_SERVICE_ID, WYRE_SERVICE_ID } from '../constants/services';
import {
  getSessionCredential,
  removeSessionCredential,
} from '../keychain/keychain';
import { initSession } from '../auth/authBox';
import {
  PASSWORD_MIGRATION_STORAGE_INTERNAL_KEY,
  SecureStorage,
} from '../keychain/secureStore';
import { Alert } from 'react-native';
import {
  loadAttestationDataUnlocked,
  storeAttestationData,
  withAttestationLock,
} from '../nativeStore/attestationDataStorage';
import { SUSPICIOUS_UNICODE_CHARACTER_TEST } from '../constants/regex';
import { INCORRECT_PASSWORD_DELAY_ERROR_MS } from '../constants/errors';
import { setPersonalData } from '../../actions/actions/personal/creators/personal';
import { setServiceStored } from '../../actions/actions/services/creators/services';
import { setAttestationData } from '../../actions/actions/attestations/creators/attestations';
import {
  queuePasswordProtectedStorageMigration,
  queueUserStorageWrite,
} from './passwordProtectedStorageQueue';
import {
  captureSessionScope,
  scopeSessionAction,
  sessionScopeIsCurrent,
} from '../../actions/actions/updates/sessionRequests';

const isSameProfile = (user, userName, accountHash) =>
  user.accountHash === accountHash || user.id === userName;

const duplicateProfileError = () => {
  const error = new Error('A profile with this name already exists.');
  error.code = 'DUPLICATE_ACCOUNT';
  return error;
};

const codedError = (code, message) => {
  const error = new Error(message);
  error.code = code;
  return error;
};

// How the password opens the stored keys of this account: 'all', 'none', or 'partial' (some keys
// open and others do not: damage). No key: 'none'.
const accountPasswordState = (user, password) => {
  if (typeof password !== 'string' || password.length === 0) return 'none';
  const values = Object.values(user?.encryptedKeys || {}).filter(value => value != null);
  if (values.length === 0) return 'none';
  const opened = values.filter(
    value => typeof value === 'string' && decryptkey(password, value) !== false,
  ).length;
  if (opened === values.length) return 'all';
  return opened === 0 ? 'none' : 'partial';
};

// Whether every stored key of this account opens with the password.
const accountOpensWith = (user, password) => accountPasswordState(user, password) === 'all';

// Whether the password opens the wallet of this account: its primary seed is there and opens, and
// no other key fails. The last-account rule counts only such an account: a record whose only key
// that opens is a service credential holds no wallet.
const accountWalletOpensWith = (user, password) => {
  const primary = user?.encryptedKeys?.[ELECTRUM];
  return typeof primary === 'string' && primary.length > 0 && accountOpensWith(user, password);
};

// A record that can open a wallet: a name and at least one encrypted key. A record without them
// (damage) is never counted as an account: the last-account rule must not count it.
const isUsableAccountRecord = user =>
  typeof user.id === 'string' &&
  user.id.length > 0 &&
  user.encryptedKeys != null &&
  typeof user.encryptedKeys === 'object' &&
  !Array.isArray(user.encryptedKeys) &&
  Object.values(user.encryptedKeys).some(value => typeof value === 'string' && value.length > 0);

// The stored account list for the account switcher and the password and removal transactions.
// raw: the stored string. Absent: no accounts. Present: it must be an object with a `users` array
// of usable records (a name and an encrypted key) that each have their own account hash. Anything
// else is damage: it throws, and no caller writes over it.
const strictStoredUsers = raw => {
  if (raw == null) return [];
  const record = parseStoredObject(raw, "user");
  if (!Array.isArray(record.users)) {
    throw codedError('DAMAGED_ACCOUNT_LIST', 'Invalid user storage');
  }
  const seen = new Set();
  for (const user of record.users) {
    if (
      user == null ||
      typeof user !== 'object' ||
      typeof user.accountHash !== 'string' ||
      user.accountHash.length === 0 ||
      seen.has(user.accountHash) ||
      !isUsableAccountRecord(user)
    ) {
      throw codedError('DAMAGED_ACCOUNT_LIST', 'Invalid user storage');
    }
    seen.add(user.accountHash);
  }
  return record.users;
};

// The stored profile list: an array, or null when nothing is stored yet. A value that is there but
// is not a list is damage. It throws, so no caller reads it as "no profiles" and then writes a new
// list over the encrypted seeds that the damaged value still holds.
const storedUserList = usersRecord => {
  if (usersRecord.users == null) return null;
  if (!Array.isArray(usersRecord.users)) throw new Error("Invalid user storage");
  return usersRecord.users;
};

// Whether a stored profile has this name, by the rule of storeUser. It reads durable storage, not
// the store: the store can be empty after a startup that failed before it loaded the accounts.
// A damaged stored list throws (also a record with no list): a caller never reads it as "free".
export const isProfileNameStored = userName =>
  queueUserStorageWrite(async () => {
    const users = strictStoredUsers(await SecureStorage.getItem(USER_DATA_STORAGE_INTERNAL_KEY));
    const accountHash = hashAccountId(userName);
    return users.some(user => isSameProfile(user, userName, accountHash));
  });

// Throws DUPLICATE_ACCOUNT when a stored profile has this name. Callers run it before they write
// records keyed by the name.
export const assertProfileNameFree = async userName => {
  if (await isProfileNameStored(userName)) throw duplicateProfileError();
};

// ---- Accounts of the redesign (account switcher) ----
// The stored list is the list order of the switcher ("Manage accounts" changes it). Every read
// below goes through storedUserList: a damaged list throws and nothing is written over it.

const readStoredUsersUnlocked = async () => {
  const raw = await SecureStorage.getItem(USER_DATA_STORAGE_INTERNAL_KEY);
  const users = strictStoredUsers(raw);
  return {usersRecord: parseStoredObject(raw, "user"), users};
};

// A read of the account record that came back null before a write. Null can be a failed read, not
// an empty phone: writing a list over it would erase every profile record. Retryable: nothing is
// written, the caller's error path runs and a later try can work.
export const ACCOUNT_LIST_UNREADABLE = 'ACCOUNT_LIST_UNREADABLE';
const accountListUnreadableError = () =>
  codedError(ACCOUNT_LIST_UNREADABLE, 'The profile list could not be read. Try again.');

// readStoredUsersUnlocked for a read-modify-write: a null record throws ACCOUNT_LIST_UNREADABLE and
// a damaged one DAMAGED_ACCOUNT_LIST, so no writer reads either as "no profiles" and writes over it.
const readStoredUsersForWriteUnlocked = async () => {
  const raw = await SecureStorage.getItem(USER_DATA_STORAGE_INTERNAL_KEY);
  if (raw == null) throw accountListUnreadableError();
  const users = strictStoredUsers(raw);
  return {usersRecord: parseStoredObject(raw, "user"), users};
};

// The stored accounts in list order. Throws on a damaged list.
export const readStoredAccounts = () =>
  queueUserStorageWrite(async () => (await readStoredUsersUnlocked()).users);

// The stored accounts, or null when no account record is stored (a new phone, or a read that came
// back null): readStoredAccounts reads both as an empty list. A list with every profile removed is
// a stored record with no accounts ([]). Throws on a damaged list. For the Face ID vault rules
// (biometrics.js): a null record never counts as "no profile".
export const readStoredAccountList = () =>
  queueUserStorageWrite(async () => {
    const raw = await SecureStorage.getItem(USER_DATA_STORAGE_INTERNAL_KEY);
    return raw == null ? null : strictStoredUsers(raw);
  });

// Whether the password opens every stored key of this account. Throws ACCOUNT_NOT_FOUND.
export const accountPasswordMatches = (accountHash, password) =>
  queueUserStorageWrite(async () => {
    const {users} = await readStoredUsersUnlocked();
    const user = users.find(item => item.accountHash === accountHash);
    if (user == null) throw codedError('ACCOUNT_NOT_FOUND', 'Account not found.');
    return accountOpensWith(user, password);
  });

// Whether the password opens the wallet (primary seed) of this account. Throws ACCOUNT_NOT_FOUND.
export const accountWalletMatches = (accountHash, password) =>
  queueUserStorageWrite(async () => {
    const {users} = await readStoredUsersUnlocked();
    const user = users.find(item => item.accountHash === accountHash);
    if (user == null) throw codedError('ACCOUNT_NOT_FOUND', 'Account not found.');
    return accountWalletOpensWith(user, password);
  });

// Whether the password opens the primary seed of this account, whatever its other keys do (a
// damaged service key). The restore screen offers "Remove from this phone" only when this is false:
// a wallet whose seed still opens is never offered for removal. Throws ACCOUNT_NOT_FOUND.
export const accountPrimarySeedMatches = (accountHash, password) =>
  queueUserStorageWrite(async () => {
    const {users} = await readStoredUsersUnlocked();
    const user = users.find(item => item.accountHash === accountHash);
    if (user == null) throw codedError('ACCOUNT_NOT_FOUND', 'Account not found.');
    const primary = user?.encryptedKeys?.[ELECTRUM];
    if (typeof password !== 'string' || password.length === 0) return false;
    return typeof primary === 'string' && primary.length > 0 && decryptkey(password, primary) !== false;
  });

// Writes the users in the order of `accountHashes`. The list must hold exactly these accounts:
// an account added or removed since the caller read the list stops the write.
export const setAccountOrder = accountHashes =>
  queueUserStorageWrite(async () => {
    const {usersRecord, users} = await readStoredUsersForWriteUnlocked();
    const byHash = new Map(users.map(user => [user.accountHash, user]));
    if (
      !Array.isArray(accountHashes) ||
      accountHashes.length !== users.length ||
      new Set(accountHashes).size !== accountHashes.length ||
      accountHashes.some(hash => !byHash.has(hash))
    ) {
      throw codedError('ACCOUNT_LIST_CHANGED', 'The account list changed. Try again.');
    }
    const nextUsers = accountHashes.map(hash => byHash.get(hash));
    await SecureStorage.setItem(
      USER_DATA_STORAGE_INTERNAL_KEY,
      JSON.stringify({...usersRecord, users: nextUsers}),
    );
    return nextUsers;
  });

// The public identifier of the wallet (an address or a Valu ID, never a key) in the record.
export const setAccountPublicId = (accountHash, publicId) =>
  queueUserStorageWrite(async () => {
    if (typeof publicId !== 'string' || publicId.length === 0) return null;
    const {usersRecord, users} = await readStoredUsersForWriteUnlocked();
    const index = users.findIndex(user => user.accountHash === accountHash);
    if (index === -1) throw codedError('ACCOUNT_NOT_FOUND', 'Account not found.');
    if (users[index].publicId === publicId) return users;
    const nextUsers = users.slice();
    nextUsers[index] = {...users[index], publicId};
    await SecureStorage.setItem(
      USER_DATA_STORAGE_INTERNAL_KEY,
      JSON.stringify({...usersRecord, users: nextUsers}),
    );
    return nextUsers;
  });

// Sets the Face ID flag of the given accounts (all accounts when `accountHashes` is null).
export const setBiometryForAccounts = (accountHashes, biometry) =>
  queueUserStorageWrite(async () => {
    const {usersRecord, users} = await readStoredUsersForWriteUnlocked();
    const nextUsers = users.map(user =>
      accountHashes == null || accountHashes.includes(user.accountHash)
        ? {...user, biometry: !!biometry}
        : user,
    );
    await SecureStorage.setItem(
      USER_DATA_STORAGE_INTERNAL_KEY,
      JSON.stringify({...usersRecord, users: nextUsers}),
    );
    return nextUsers;
  });

//Set storage to hold encrypted user data
export const storeUser = (authData, users) =>
  queueUserStorageWrite(async () => {
    const accountHash = hashAccountId(authData.userName);
    // Check the durable list while holding the write queue. Two submissions
    // can carry the same stale caller list even though the first has saved.
    const storedRaw = await SecureStorage.getItem(USER_DATA_STORAGE_INTERNAL_KEY);
    const storedUsersRecord = parseStoredObject(storedRaw, "user");
    // A stored list must be a list of distinct accounts; anything else is damage and is never
    // written over (also a record with no list, or one account twice).
    const storedUsers = storedRaw == null ? null : strictStoredUsers(storedRaw);
    const _users = storedUsers
      ? storedUsers.slice()
      : users
        ? users.slice()
        : [];

    if (_users.some(user => isSameProfile(user, authData.userName, accountHash))) {
      throw duplicateProfileError();
    }

    // A phrase is never stored without a password, or under an empty one.
    if (typeof authData.password !== 'string' || authData.password.length === 0) {
      throw codedError('NO_PASSWORD', 'A password is needed to store an account.');
    }
    // Add account (redesign): the password of the session must still open the open account, as it
    // is stored now. A password change that finished first makes it stale; then nothing is written.
    if (authData.passwordOf != null) {
      const owner = _users.find(user => user.accountHash === authData.passwordOf);
      if (owner == null || !accountOpensWith(owner, authData.password)) {
        throw codedError('STALE_PASSWORD', 'The password of this session no longer opens the open account.');
      }
    }

    let encryptedKeys = {...CHANNELS_NULL_TEMPLATE};
    const {seeds} = authData;

    for (const seedType in authData.seeds) {
      if (seeds[seedType]) {
        encryptedKeys[seedType] = await encryptkey(
          authData.password,
          seeds[seedType],
        );
      }
    }

    let userObj = {
      id: authData.userName,
      accountHash,
      encryptedKeys,
      biometry: authData.biometry ? true : false,
      hideSeedWarnings: !!(authData.hideSeedWarnings),
      keyDerivationVersion:
        authData.keyDerivationVersion == null
          ? 0
          : authData.keyDerivationVersion,
      disabledServices:
        authData.disabledServices == null
          ? encryptedKeys[WYRE_SERVICE]
            ? {}
            : {[WYRE_SERVICE_ID]: true}
          : authData.disabledServices,
      testnetOverrides: authData.testnetOverrides
    };
    if (typeof authData.publicId === 'string' && authData.publicId.length > 0) {
      userObj.publicId = authData.publicId;
    }
    // "Lock your wallet" (option B): the password of this account is the secret that the phone lock
    // opens (utils/keychain/deviceLock.js), never a typed one. Written with the keys, in one write.
    if (authData.deviceLock === true) userObj.deviceLock = true;

    _users.push(userObj);
    let _toStore = {...storedUsersRecord, users: _users};

    await SecureStorage.setItem(
      USER_DATA_STORAGE_INTERNAL_KEY,
      JSON.stringify(_toStore),
    );
    return _users;
  });



//Add user encrypted key for a channel
const addEncryptedKeyToUserUnlocked = async (accountHash, channel, seed, password, overwrite = false) => {
  try {
    const users = await getUsers()

    const userObjIndex = users.findIndex(user => user.accountHash === accountHash)
    if (userObjIndex === -1) throw new Error("User with hash " + accountHash + " not found.")
    const userObj = users[userObjIndex]

    if (userObj.encryptedKeys[channel] != null && !overwrite) {
      throw new Error(`User with hash ${accountHash} already has as ${channel} seed, cannot overwrite.`)
    } else {
      let newUserObj = {...userObj}
      newUserObj.encryptedKeys[channel] = await encryptkey(password, seed)
      
      let newUsers = [...users]
      newUsers[userObjIndex] = newUserObj

      await SecureStorage.setItem(USER_DATA_STORAGE_INTERNAL_KEY, JSON.stringify({users: newUsers}))
      return await getUsers()
    }
  } catch(e) {
    throw e
  }
};

export const addEncryptedKeyToUser = (accountHash, channel, seed, password, overwrite = false) =>
  queueUserStorageWrite(() =>
    addEncryptedKeyToUserUnlocked(accountHash, channel, seed, password, overwrite),
  );

/**
 * Atomically reads, transforms, and writes the complete user root while the
 * password-migration exclusion lock is held.
 */
export const updateUsers = updater => queueUserStorageWrite(async () => {
  if (typeof updater !== "function") {
    throw new Error("User storage updater must be a function");
  }

  const raw = await SecureStorage.getItem(USER_DATA_STORAGE_INTERNAL_KEY);
  const usersRecord = parseStoredObject(raw, "user");
  const users = usersRecord.users == null ? [] : usersRecord.users;
  if (!Array.isArray(users)) throw new Error("Invalid user storage");

  const nextUsers = await updater(users);
  if (!Array.isArray(nextUsers)) {
    throw new Error("User storage updater must return an array");
  }

  if (nextUsers !== users) {
    // A null read can be a failed read: a list is never written over it (it would erase every
    // profile record). An updater that keeps the list (fetchUsers on a new phone) writes nothing.
    if (raw == null) throw accountListUnreadableError();
    await SecureStorage.setItem(
      USER_DATA_STORAGE_INTERNAL_KEY,
      JSON.stringify({...usersRecord, users: nextUsers}),
    );
  }
  return nextUsers;
});

// Set storage to hold encrypted user data. New read-modify-write paths should
// use updateUsers so the read is covered by the same exclusion lock.
export const setUsers = users => updateUsers(() => users);

const PASSWORD_MIGRATION_VERSION = 1;
// A journal that also holds a copy of the attestation file (password changes). The previous app
// version accepts version 1 only: it refuses this journal (it stops) instead of restoring the three
// roots without the attestation file. This version recovers both.
const PASSWORD_MIGRATION_VERSION_ATTESTATIONS = 2;
const journalVersion = attestations =>
  attestations ? PASSWORD_MIGRATION_VERSION_ATTESTATIONS : PASSWORD_MIGRATION_VERSION;
const PASSWORD_MIGRATION_KEYS = [
  USER_DATA_STORAGE_INTERNAL_KEY,
  PERSONAL_DATA_STORAGE_INTERNAL_KEY,
  SERVICE_STORAGE_INTERNAL_KEY,
];

const validatePasswordMigrationJournal = journal => {
  if (
    journal == null ||
    ![PASSWORD_MIGRATION_VERSION, PASSWORD_MIGRATION_VERSION_ATTESTATIONS].includes(journal.version) ||
    (journal.version === PASSWORD_MIGRATION_VERSION_ATTESTATIONS &&
      journal.phase === "prepared" &&
      typeof journal.attestationsBefore !== 'string') ||
    !["prepared", "committed"].includes(journal.phase)
  ) {
    throw new Error("Invalid password migration recovery journal");
  }

  // New committed journals are deliberately reduced to a tombstone so a
  // failed marker cleanup cannot retain deleted or superseded profile roots.
  // Continue accepting full committed journals written by older versions.
  if (
    journal.phase === "committed" &&
    journal.before == null &&
    journal.after == null
  ) {
    return;
  }

  if (journal.before == null || journal.after == null) {
    throw new Error("Incomplete password migration recovery journal");
  }

  for (const key of PASSWORD_MIGRATION_KEYS) {
    if (!(key in journal.before) || !(key in journal.after)) {
      throw new Error("Incomplete password migration recovery journal");
    }
  }
};

const createCommittedJournalTombstone = journal => ({
  version: PASSWORD_MIGRATION_VERSION,
  accountHash: journal.accountHash,
  phase: "committed",
});

const applyPasswordMigrationSnapshot = async snapshot => {
  for (const key of PASSWORD_MIGRATION_KEYS) {
    if (snapshot[key] == null) {
      await SecureStorage.removeItem(key);
    } else {
      await SecureStorage.setItem(key, snapshot[key]);
    }
  }
};

/**
 * Completes recovery from an interrupted password reset. A prepared migration
 * rolls back. A committed marker proves every root was already durable, so its
 * recovery only removes the marker and never replays a potentially stale
 * `after` snapshot over later data.
 */
const recoverPasswordMigrationUnlocked = async () => {
  const storedJournal = await SecureStorage.getItem(
    PASSWORD_MIGRATION_STORAGE_INTERNAL_KEY,
  );

  if (storedJournal == null) return false;

  let journal;
  try {
    journal = JSON.parse(storedJournal);
  } catch (_) {
    throw new Error("Unable to parse password migration recovery journal");
  }

  validatePasswordMigrationJournal(journal);
  if (journal.phase === "prepared") {
    await applyPasswordMigrationSnapshot(journal.before);
    if (typeof journal.attestationsBefore === 'string') {
      await storeAttestationData(JSON.parse(journal.attestationsBefore));
    }
  }
  await SecureStorage.removeItem(PASSWORD_MIGRATION_STORAGE_INTERNAL_KEY);
  return true;
};

// Under the attestation file lock (a prepared journal writes its copy of that file back): no save
// can run between its read and this write. Lock order: the attestation file first, then the roots.
export const recoverPasswordMigration = () =>
  withAttestationLock(() => queuePasswordProtectedStorageMigration(recoverPasswordMigrationUnlocked));

const parseStoredObject = (storedValue, recordName) => {
  if (storedValue == null) return {};

  const parsed = JSON.parse(storedValue);
  if (parsed == null || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error(`Invalid ${recordName} storage`);
  }

  return parsed;
};

// Remove the account and its encrypted data as one recoverable three-root
// transaction. A prepared journal rolls every root back after a failed write
// or interrupted process; a committed journal only needs cleanup.
// assertOwner (redesign): runs inside the lock, at the start and again just before each write up
// to the committed marker; it throws when the account is no longer the one the caller removes (the
// session changed), and nothing is removed (a write already made rolls back).
// keepOpenableWith (redesign): a password; the removal goes ahead only when the primary seed of
// another stored account opens with it (a damaged or unreadable record, or one with only a service
// credential, never counts as the account that stays).
// Its journal recovery can write the attestation file back: it holds that file's lock too.
// Lock order: the attestation file first, then the password roots.
export const deleteUser = (accountHash, {refuseLast = false, assertOwner = null, keepOpenableWith = null} = {}) =>
  withAttestationLock(() => queuePasswordProtectedStorageMigration(async () => {
    if (assertOwner) assertOwner();
    await recoverPasswordMigrationUnlocked();

    const storedValues = await Promise.all(
      PASSWORD_MIGRATION_KEYS.map(key => SecureStorage.getItem(key)),
    );
    const before = PASSWORD_MIGRATION_KEYS.reduce((snapshot, key, index) => {
      snapshot[key] = storedValues[index];
      return snapshot;
    }, {});
    const usersRecord = parseStoredObject(
      before[USER_DATA_STORAGE_INTERNAL_KEY],
      "user",
    );
    // A damaged list throws: it is never read as empty and written over.
    const users = strictStoredUsers(before[USER_DATA_STORAGE_INTERNAL_KEY]).slice();
    const userIndex = users.findIndex(user => user.accountHash === accountHash);

    if (accountHash == null || userIndex === -1) {
      Alert.alert("Error", `User with hash ${accountHash} not found`);
      throw new Error(`User with hash ${accountHash} not found`);
    }

    // Redesign: the last account on the phone is never removed.
    if (refuseLast && users.length <= 1) {
      throw codedError('LAST_ACCOUNT', 'The last account cannot be removed.');
    }
    if (
      keepOpenableWith != null &&
      !users.some((user, index) => index !== userIndex && accountWalletOpensWith(user, keepOpenableWith))
    ) {
      throw codedError('LAST_ACCOUNT', 'The last account cannot be removed.');
    }

    users.splice(userIndex, 1);
    const personalRecord = parseStoredObject(
      before[PERSONAL_DATA_STORAGE_INTERNAL_KEY],
      "personal data",
    );
    const serviceRecord = parseStoredObject(
      before[SERVICE_STORAGE_INTERNAL_KEY],
      "service data",
    );
    delete personalRecord[accountHash];
    delete serviceRecord[accountHash];

    const after = {
      [USER_DATA_STORAGE_INTERNAL_KEY]: JSON.stringify({...usersRecord, users}),
      [PERSONAL_DATA_STORAGE_INTERNAL_KEY]: JSON.stringify(personalRecord),
      [SERVICE_STORAGE_INTERNAL_KEY]: JSON.stringify(serviceRecord),
    };
    const journal = {
      version: PASSWORD_MIGRATION_VERSION,
      accountHash,
      phase: "prepared",
      before,
      after,
    };

    // The owner check again with no wait before the first write: a lock during the reads above
    // stops here, and nothing is written.
    if (assertOwner) assertOwner();
    try {
      await SecureStorage.setItem(
        PASSWORD_MIGRATION_STORAGE_INTERNAL_KEY,
        JSON.stringify(journal),
      );
      // And before each later step up to the committed marker: a lock in between rolls back.
      if (assertOwner) assertOwner();
      await applyPasswordMigrationSnapshot(after);
      if (assertOwner) assertOwner();
      await SecureStorage.setItem(
        PASSWORD_MIGRATION_STORAGE_INTERNAL_KEY,
        JSON.stringify(createCommittedJournalTombstone(journal)),
      );
    } catch (error) {
      try {
        await applyPasswordMigrationSnapshot(before);
        await SecureStorage.removeItem(PASSWORD_MIGRATION_STORAGE_INTERNAL_KEY);
      } catch (rollbackError) {
        // Retain the prepared journal for startup recovery.
        console.warn(rollbackError);
      }
      throw error;
    }

    try {
      await SecureStorage.removeItem(PASSWORD_MIGRATION_STORAGE_INTERNAL_KEY);
    } catch (cleanupError) {
      // The committed roots are final; startup recovery only removes the marker.
      console.warn(cleanupError);
    }
    return users;
  }));

const reencryptRecord = async (record, oldPwd, newPwd, recordName) => {
  const nextRecord = {...record};

  for (const key of Object.keys(nextRecord)) {
    const encryptedValue = nextRecord[key];
    if (encryptedValue == null) continue;
    if (typeof encryptedValue !== "string") {
      throw new Error(`Invalid encrypted ${recordName} value for ${key}`);
    }

    const decryptedValue = decryptkey(oldPwd, encryptedValue);
    if (decryptedValue === false) {
      const passwordError = new Error(
        `Unable to decrypt ${recordName} value for ${key}`,
      );
      passwordError.code = "INCORRECT_PASSWORD";
      throw passwordError;
    }

    nextRecord[key] = await encryptkey(newPwd, decryptedValue);
  }

  return nextRecord;
};

// Re-encrypts the keys, personal data and service data of one account (in place).
const reencryptAccountRecords = async (
  user,
  personalRecord,
  serviceRecord,
  oldPwd,
  newPwd,
) => {
  const {accountHash} = user;
  user.encryptedKeys = await reencryptRecord(
    user.encryptedKeys || {},
    oldPwd,
    newPwd,
    "account key",
  );

  if (personalRecord[accountHash] != null) {
    personalRecord[accountHash] = await reencryptRecord(
      personalRecord[accountHash],
      oldPwd,
      newPwd,
      "personal data",
    );
  }

  if (serviceRecord[accountHash] != null) {
    serviceRecord[accountHash] = await reencryptRecord(
      serviceRecord[accountHash],
      oldPwd,
      newPwd,
      "service data",
    );
  }
};

const readMigrationSnapshotUnlocked = async () => {
  const storedValues = await Promise.all(
    PASSWORD_MIGRATION_KEYS.map(key => SecureStorage.getItem(key)),
  );
  return PASSWORD_MIGRATION_KEYS.reduce((snapshot, key, index) => {
    snapshot[key] = storedValues[index];
    return snapshot;
  }, {});
};

// Attestations live in their own file, encrypted with the same password. The password journal takes
// a copy of the file before the change (attestationsBefore) and writes the new file before its
// committed marker: a prepared journal restores the copy, a committed one proves the new file.
// Only string values that open with the old password change (a value that does not open is not
// readable now either). No file or no entry of these accounts: null (nothing to change). A file
// that cannot be read throws, and the password change stops before any write. Runs under
// withAttestationLock (see resetUserPwd and reencryptAccountPassword).
const prepareAttestationMigration = async (accountHashes, oldPwd, newPwd) => {
  const all = await loadAttestationDataUnlocked();
  if (all == null || typeof all !== 'object' || Array.isArray(all)) return null;
  const next = {...all};
  let changed = false;
  for (const hash of accountHashes) {
    const entry = all[hash];
    if (entry == null || typeof entry !== 'object') continue;
    const nextEntry = {...entry};
    for (const key of Object.keys(entry)) {
      if (typeof entry[key] !== 'string') continue;
      const value = decryptkey(oldPwd, entry[key]);
      if (value === false) continue;
      nextEntry[key] = await encryptkey(newPwd, value);
      changed = true;
    }
    next[hash] = nextEntry;
  }
  return changed ? {before: JSON.stringify(all), after: JSON.stringify(next)} : null;
};

// Writes `after` over the three roots under one journal: prepared, roots, committed, cleanup.
// A failure before the committed marker rolls back to `before`; a stop of the app leaves the
// prepared journal, and recoverPasswordMigration rolls back on the next start.
const commitJournaledRootsUnlocked = async (journalAccountHash, before, after, attestations = null) => {
  const journal = {
    version: journalVersion(attestations),
    accountHash: journalAccountHash,
    phase: "prepared",
    before,
    after,
    ...(attestations ? {attestationsBefore: attestations.before} : {}),
  };

  try {
    await SecureStorage.setItem(
      PASSWORD_MIGRATION_STORAGE_INTERNAL_KEY,
      JSON.stringify(journal),
    );
    await applyPasswordMigrationSnapshot(after);
    // Before the committed marker: a committed journal proves the attestations changed too.
    if (attestations) await storeAttestationData(JSON.parse(attestations.after));
    await SecureStorage.setItem(
      PASSWORD_MIGRATION_STORAGE_INTERNAL_KEY,
      JSON.stringify(createCommittedJournalTombstone(journal)),
    );
  } catch (error) {
    try {
      await applyPasswordMigrationSnapshot(before);
      if (attestations) await storeAttestationData(JSON.parse(attestations.before));
      await SecureStorage.removeItem(PASSWORD_MIGRATION_STORAGE_INTERNAL_KEY);
    } catch (rollbackError) {
      // Retain the prepared journal for startup recovery.
      console.warn(rollbackError);
    }
    throw error;
  }

  try {
    await SecureStorage.removeItem(PASSWORD_MIGRATION_STORAGE_INTERNAL_KEY);
  } catch (cleanupError) {
    // The committed roots are final; startup recovery only removes the marker.
    console.warn(cleanupError);
  }
};

// Account switch on a phone where an account (made in the old wallet UI) has its own password:
// re-encrypts that one account from `fromPwd` to `toPwd`, the password of the session. A wrong
// `fromPwd` throws INCORRECT_PASSWORD and changes nothing. The session is not touched.
// passwordOf: an account that `toPwd` must still open (the open account): a password change that
// finished while the user typed makes `toPwd` stale, and then nothing is written.
export const reencryptAccountPassword = (accountHash, fromPwd, toPwd, {passwordOf = null} = {}) =>
  // Lock order: the attestation file first, then the password roots (never the other way).
  withAttestationLock(() => queuePasswordProtectedStorageMigration(async () => {
    await recoverPasswordMigrationUnlocked();
    if (typeof toPwd !== 'string' || toPwd.length === 0) {
      throw codedError('NO_PASSWORD', 'A password is needed.');
    }

    const before = await readMigrationSnapshotUnlocked();
    const usersRecord = parseStoredObject(before[USER_DATA_STORAGE_INTERNAL_KEY], "user");
    const users = strictStoredUsers(before[USER_DATA_STORAGE_INTERNAL_KEY]).map(user => ({...user}));
    const user = users.find(item => item.accountHash === accountHash);
    if (user == null) throw codedError('ACCOUNT_NOT_FOUND', 'Account not found.');
    if (passwordOf != null) {
      const owner = users.find(item => item.accountHash === passwordOf);
      if (owner == null || !accountOpensWith(owner, toPwd)) {
        throw codedError('STALE_PASSWORD', 'The password of this session no longer opens the open account.');
      }
    }
    if (!accountOpensWith(user, fromPwd)) {
      throw codedError('INCORRECT_PASSWORD', 'Incorrect password');
    }

    const personalRecord = parseStoredObject(
      before[PERSONAL_DATA_STORAGE_INTERNAL_KEY],
      "personal data",
    );
    const serviceRecord = parseStoredObject(
      before[SERVICE_STORAGE_INTERNAL_KEY],
      "service data",
    );
    // Its own Face ID entry (if any) holds the old password: off until Face ID is set again.
    user.biometry = false;
    // Its password is now the one of the session (the open account): it also takes that account's
    // phone lock state (option B), in the same write.
    const sessionOwner = passwordOf != null ? users.find(item => item.accountHash === passwordOf) : null;
    if (sessionOwner?.deviceLock === true) user.deviceLock = true;
    else delete user.deviceLock;
    await reencryptAccountRecords(user, personalRecord, serviceRecord, fromPwd, toPwd);
    const attestations = await prepareAttestationMigration([accountHash], fromPwd, toPwd);

    const after = {
      [USER_DATA_STORAGE_INTERNAL_KEY]: JSON.stringify({...usersRecord, users}),
      [PERSONAL_DATA_STORAGE_INTERNAL_KEY]: JSON.stringify(personalRecord),
      [SERVICE_STORAGE_INTERNAL_KEY]: JSON.stringify(serviceRecord),
    };
    await commitJournaledRootsUnlocked(accountHash, before, after, attestations);
    return users;
  }));

let passwordMigrationQueue = Promise.resolve();

const resetUserPwdTransaction = async (
  accountHash,
  newPwd,
  oldPwd,
  sessionScope,
  {allAccounts = false} = {},
) => {
  const assertResetSessionCurrent = expectedScope => {
    if (!sessionScopeIsCurrent(store.getState(), expectedScope)) {
      const sessionError = new Error(
        'Account changed while the password reset was in progress.',
      );
      sessionError.code = 'SESSION_CHANGED';
      throw sessionError;
    }
  };

  assertResetSessionCurrent(sessionScope);
  // resetUserPwd already owns all three root queues here.
  await recoverPasswordMigrationUnlocked();
  assertResetSessionCurrent(sessionScope);

  const storedValues = await Promise.all(
    PASSWORD_MIGRATION_KEYS.map(key => SecureStorage.getItem(key)),
  );
  const before = PASSWORD_MIGRATION_KEYS.reduce((snapshot, key, index) => {
    snapshot[key] = storedValues[index];
    return snapshot;
  }, {});

  const usersRecord = parseStoredObject(
    before[USER_DATA_STORAGE_INTERNAL_KEY],
    "user",
  );
  // A damaged list throws here: it is never read as empty and written over.
  const users = (allAccounts
    ? strictStoredUsers(before[USER_DATA_STORAGE_INTERNAL_KEY])
    : storedUserList(usersRecord) ?? []
  ).map(user => ({...user}));
  const userIndex = users.findIndex(user => user.accountHash === accountHash);

  if (accountHash == null || userIndex === -1) {
    Alert.alert("Error", `User with ID ${accountHash} not found`);
    return false;
  }

  if (typeof newPwd !== 'string' || newPwd.length === 0) return false;
  // An account that the old password opens only in part is damaged: change none.
  if (allAccounts && users.some(item => accountPasswordState(item, oldPwd) === 'partial')) {
    throw codedError('ACCOUNT_DAMAGED', 'An account on this phone is damaged. Nothing was changed.');
  }

  // One account (old wallet UI), or every account that the old password opens (redesign: one
  // password for all accounts). The open account always belongs to the set. An account with a
  // different password (old wallet UI) keeps it. All of them change in one journal, or none.
  const targets = allAccounts
    ? users.filter(
        (item, index) => index === userIndex || accountOpensWith(item, oldPwd),
      )
    : [users[userIndex]];
  for (const target of targets) {
    target.biometry = false;
    // A typed password replaces the phone lock secret (option B, "Add a password"): in the same
    // journal, the account is a password account again.
    delete target.deviceLock;
  }
  const personalRecord = parseStoredObject(
    before[PERSONAL_DATA_STORAGE_INTERNAL_KEY],
    "personal data",
  );
  const serviceRecord = parseStoredObject(
    before[SERVICE_STORAGE_INTERNAL_KEY],
    "service data",
  );
  const oldSessionKey = store.getState().authentication.sessionKey;
  let oldSessionCredential;

  try {
    oldSessionCredential = await getSessionCredential();
  } catch (sessionError) {
    console.warn(sessionError);
    return false;
  }

  if (oldSessionKey != null && typeof oldSessionCredential === "string") {
    const sessionPassword = decryptkey(oldSessionKey, oldSessionCredential);
    if (sessionPassword === false || sessionPassword !== oldPwd) {
      Alert.alert("Authentication Error", "Incorrect password");
      return false;
    }
  }

  try {
    for (const target of targets) {
      await reencryptAccountRecords(
        target,
        personalRecord,
        serviceRecord,
        oldPwd,
        newPwd,
      );
    }
  } catch (encryptionError) {
    if (encryptionError.code === "INCORRECT_PASSWORD") {
      Alert.alert("Authentication Error", "Incorrect password");
      return false;
    }

    throw encryptionError;
  }

  const after = {
    [USER_DATA_STORAGE_INTERNAL_KEY]: JSON.stringify({...usersRecord, users}),
    [PERSONAL_DATA_STORAGE_INTERNAL_KEY]: JSON.stringify(personalRecord),
    [SERVICE_STORAGE_INTERNAL_KEY]: JSON.stringify(serviceRecord),
  };
  // Also the change of one account (old wallet UI): its attestations follow its password.
  const attestations = await prepareAttestationMigration(targets.map(t => t.accountHash), oldPwd, newPwd);

  const journal = {
    version: journalVersion(attestations),
    accountHash,
    phase: "prepared",
    before,
    after,
    ...(attestations ? {attestationsBefore: attestations.before} : {}),
  };
  let committedDurable = false;
  let sessionCredentialMutationStarted = false;

  try {
    assertResetSessionCurrent(sessionScope);
    await SecureStorage.setItem(
      PASSWORD_MIGRATION_STORAGE_INTERNAL_KEY,
      JSON.stringify(journal),
    );
    await applyPasswordMigrationSnapshot(after);
    if (attestations) await storeAttestationData(JSON.parse(attestations.after));

    // The committed marker is the durable boundary: every protected root is
    // already in its new version, while no new session or Redux data has been
    // exposed yet. A marker failure therefore remains safely rollbackable.
    assertResetSessionCurrent(sessionScope);
    await SecureStorage.setItem(
      PASSWORD_MIGRATION_STORAGE_INTERNAL_KEY,
      JSON.stringify(createCommittedJournalTombstone(journal)),
    );
    committedDurable = true;

    // initSession writes the process-wide Keychain credential. Mark the
    // mutation attempt before awaiting so an account switch during that await
    // is handled by fail-closed global session invalidation.
    assertResetSessionCurrent(sessionScope);
    sessionCredentialMutationStarted = true;
    const sessionKey = await initSession(newPwd);
    assertResetSessionCurrent(sessionScope);
    store.dispatch(
      scopeSessionAction(updateSessionKey(sessionKey), sessionScope),
    );
    const postResetSessionScope = {
      ...sessionScope,
      sessionEpoch: sessionScope.sessionEpoch + 1,
    };
    assertResetSessionCurrent(postResetSessionScope);

    const nextPersonalData = personalRecord[accountHash] || {};
    const nextServiceData = serviceRecord[accountHash] || {};
    store.dispatch(scopeSessionAction(
      setPersonalData(nextPersonalData),
      postResetSessionScope,
    ));
    assertResetSessionCurrent(postResetSessionScope);
    if (store.getState().personal !== nextPersonalData) {
      throw new Error('Failed to publish migrated personal data');
    }
    store.dispatch(scopeSessionAction(
      setServiceStored(nextServiceData),
      postResetSessionScope,
    ));
    assertResetSessionCurrent(postResetSessionScope);
    if (store.getState().services.stored !== nextServiceData) {
      throw new Error('Failed to publish migrated service data');
    }
    // The open account's attestations in the store, as now encrypted with the new password.
    const nextAttestationData = attestations ? JSON.parse(attestations.after)[accountHash] : null;
    if (nextAttestationData != null) {
      store.dispatch(scopeSessionAction(
        setAttestationData(nextAttestationData),
        postResetSessionScope,
      ));
      assertResetSessionCurrent(postResetSessionScope);
    }

    try {
      await SecureStorage.removeItem(PASSWORD_MIGRATION_STORAGE_INTERNAL_KEY);
    } catch (cleanupError) {
      // Roots and visible state are committed. Retain the marker so normal
      // protected writes fail closed until explicit recovery finishes cleanup.
      console.warn(cleanupError);
    }

    return users;
  } catch (err) {
    console.warn(err);

    if (committedDurable) {
      if (sessionCredentialMutationStarted) {
        // The Keychain credential is process-wide. Never restore account A's
        // old credential after a concurrent switch to account B; invalidate
        // the current session globally and require fresh authentication.
        try {
          await removeSessionCredential();
        } catch (credentialCleanupError) {
          console.warn(credentialCleanupError);
        }
        store.dispatch(signOut());
      }

      // A committed transaction cannot be rolled back or replayed. Keep its
      // marker so startup recovery can finish cleanup without touching roots.
      return false;
    }

    try {
      await applyPasswordMigrationSnapshot(before);
      if (attestations) await storeAttestationData(JSON.parse(attestations.before));
      await SecureStorage.removeItem(PASSWORD_MIGRATION_STORAGE_INTERNAL_KEY);
    } catch (rollbackError) {
      // Keep the prepared journal so the next startup can finish rolling back.
      console.warn(rollbackError);
    }

    return false;
  }
};

export const resetUserPwd = (
  accountHash,
  newPwd,
  oldPwd,
  sessionScope = captureSessionScope(store.getState(), accountHash),
  options = {},
) => {
  const transaction = () => queuePasswordProtectedStorageMigration(
    () => resetUserPwdTransaction(
      accountHash,
      newPwd,
      oldPwd,
      sessionScope,
      options,
    ),
  );
  // The change also rewrites the attestation file (all accounts, or the one account of the old
  // wallet UI): it holds that file's lock from its copy to its commit, and its startup recovery.
  // Lock order: the attestation file first, then the password roots.
  const run = () => withAttestationLock(transaction);
  const migration = passwordMigrationQueue.then(run, run);

  passwordMigrationQueue = migration.catch(() => {});
  return migration;
};

// Redesign "Change password": the open account and every account that the old password opens
// change to the new password in one journal, or none does. Returns the users, or false.
export const resetPasswordForAllAccounts = (
  accountHash,
  newPwd,
  oldPwd,
  sessionScope = captureSessionScope(store.getState(), accountHash),
) => resetUserPwd(accountHash, newPwd, oldPwd, sessionScope, {allAccounts: true});

const setUserSetting = (accountHash, settingKey, setting) =>
  queueUserStorageWrite(() => new Promise((resolve, reject) => {
    SecureStorage.getItem(USER_DATA_STORAGE_INTERNAL_KEY)
      .then(async (res) => {
        const storedRecord = res ? JSON.parse(res) : {users: []};
        let _users = storedRecord.users;
        if(accountHash !== null) {
          let userIndex = _users.findIndex(n => n.accountHash === accountHash);

          if (userIndex > -1) {
            _users[userIndex][settingKey] = setting
            await SecureStorage.setItem(USER_DATA_STORAGE_INTERNAL_KEY, JSON.stringify({...storedRecord, users: _users}))
            resolve(_users)
          } else {
            throw new Error("User with hash " + accountHash + " not found")
          }
        } else {
          throw new Error("UserID is null")
        }
      })
      .catch(err => {
        reject(err)
        console.warn(err)
      });
  }));

export const setUserBiometry = (accountHash, biometry) => {
  return setUserSetting(accountHash, "biometry", biometry)
};

export const setUserHideSeedWarnings = (accountHash, hideSeedWarnings) => {
  return setUserSetting(accountHash, "hideSeedWarnings", hideSeedWarnings)
};

export const setUserKeyDerivationVersion = (accountHash, keyDerivationVersion) => {
  return setUserSetting(accountHash, "keyDerivationVersion", keyDerivationVersion)
};

export const setUserDisabledServices = (accountHash, disabledServices) => {
  return setUserSetting(accountHash, "disabledServices", disabledServices)
};

export const setUserTestnetOverrides = (accountHash, testnetOverrides) => {
  return setUserSetting(accountHash, "testnetOverrides", testnetOverrides)
}

//TODO: Stop using wifKey to encrypt payment methods before using them in production
export const putUserPaymentMethods = async (user, paymentMethods) => {
  //const encryptedPaymentMethods = encryptkey(user.wifKey, JSON.stringify(paymentMethods))
  const encryptedPaymentMethods = "none"
  return await putUser(user.id, {
    paymentMethods: encryptedPaymentMethods,
  })
}

export const putUser = (userID, userParams) =>
  queueUserStorageWrite(() => new Promise((resolve, reject) => {
    SecureStorage.getItem(USER_DATA_STORAGE_INTERNAL_KEY)
      .then(res => {
        const _users = res ? JSON.parse(res).users : [];
        if(userID !== null) {
          let userIndex = _users.findIndex(n => n.id === userID);

          if (userIndex > -1) {
            _users[userIndex] = {
              ..._users[userIndex],
              ...userParams,
            }
            const _toStore = { users: _users }
            const promiseArr = [SecureStorage.setItem(USER_DATA_STORAGE_INTERNAL_KEY, JSON.stringify(_toStore)), _users]
            return Promise.all(promiseArr)
          }
        }
        return 'error'
      })
      .then((res) => {
        if (res === "error") {
          resolve(false);
        } else if (Array.isArray(res)) {
          let _users = res.pop()
          resolve(_users);
        }
      })
      .catch(err => {
        reject(err)
        console.warn(err)
      });
  }));

//Get array of encrypted user data
export const getUsers = () => {
  let users = {}
  return new Promise((resolve, reject) => {
    SecureStorage.getItem(USER_DATA_STORAGE_INTERNAL_KEY)
      .then(res => {
        users = res ? JSON.parse(res) : {users: []};
        resolve(users.users)
      })
      .catch(err => reject(err));
  })
};

// Check user password
export const checkPinForUser = (pin, userName, alertOnFail = true, alertOnCorruptedSeed = false) =>
  queueUserStorageWrite(() => new Promise((resolve, reject) => {
    SecureStorage.getItem(USER_DATA_STORAGE_INTERNAL_KEY)
      .then(async res => {
        let users = res ? JSON.parse(res) : {users: []};
        if(pin !== null && users.users) {
          let user = users.users.find(n => n.id === userName);

          if (user) {
            const { electrum, dlight_private, wyre_service, valu_service } = user.encryptedKeys
            const _decryptedSeeds = {
              [ELECTRUM]: electrum != null ? decryptkey(pin, electrum) : null,
              [DLIGHT_PRIVATE]: dlight_private != null ? decryptkey(pin, dlight_private) : null,
              [WYRE_SERVICE]: wyre_service != null ? decryptkey(pin, wyre_service) : null,
              [VALU_SERVICE]: valu_service != null ? decryptkey(pin, valu_service) : null
            }

            if (
              (electrum == null || _decryptedSeeds.electrum) &&
              (dlight_private == null || _decryptedSeeds.dlight_private) &&
              (wyre_service == null || _decryptedSeeds.wyre_service) &&
              (valu_service == null || _decryptedSeeds.valu_service)
            ) {
              let seedPotentiallyCorrupted = false;

              // Legacy decryption is unauthenticated; password checks must not rewrite seeds.
              for (const channel in _decryptedSeeds) {
                if (_decryptedSeeds[channel]) {
                  try {
                    if (alertOnCorruptedSeed) {
                      seedPotentiallyCorrupted = (SUSPICIOUS_UNICODE_CHARACTER_TEST).test(_decryptedSeeds[channel])
                    }
                  } catch (e) {
                    Alert.alert("Authentication Error", "Internal authentication error.");
                  }
                }
              }

              if (seedPotentiallyCorrupted) {
                if (!user.hideSeedWarnings) {
                  Alert.alert(
                    "Possible Seed Corruption Detected",
                    "Non-standard characters were detected in your profile seed.\n\nIf your seed is a standard word-based phrase, or a WIF key, this could indicate that your seed data was corrupted, and may not match your seed backup.\n\nCheck your seed by going into Settings > Profile > Recover Seed. If it does not match your backup, create a new profile from your backup and send any funds on this profile to that new profile.\n\nYou can disable this warning in Profile > Settings."
                  );
                }

                store.dispatch(setShowHideSeedCorruptionSetting(true));
              }

              resolve(_decryptedSeeds);
            } else {
              setTimeout(() => {
                if (alertOnFail) Alert.alert("Authentication Error", "Incorrect password");

                reject(new Error("Incorrect password"));
              }, INCORRECT_PASSWORD_DELAY_ERROR_MS);
            }
          }
          else {
            if (alertOnFail) Alert.alert("Authentication Error", "Please select an existing user")
            throw new Error("Please select an existing user");
          }
        }
        else {
          if (alertOnFail) Alert.alert("Authentication Error", "Please enter a password")
          throw new Error("Please enter a password");
        }
      })
      .catch(err => {
        reject(err)
      });
  }));
