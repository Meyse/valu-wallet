// Save and restore of the encrypted cloud backup (plan B1-B4, decision record section 4).
//
// The file is the envelope of src/utils/crypto/envelope.js (sealBackupFile / openBackupFile):
// Argon2id key from the backup password, AES-256-GCM, the header bytes as associated data. Its
// plaintext is {"seed": <the electrum seed string, exactly as stored>, "channel": "electrum"}.
//
// The clear header (envelope version 1) also says which account the file is, so a restore can
// list the backups before any password (decision 2026-12-09, owner: a list with account name and
// date). Two optional fields, written by this version and later:
//   name      the account name, 1 to 50 characters (the account name rule). User text.
//   walletId  16 random bytes as hex. Made at the first cloud save of the account and kept in its
//             backup record (state/backupState.js); a cloud restore gives the new account the id
//             of the file. Not derived from the seed or the address: a seed-derived value would
//             let anyone with the file test guesses of a weak legacy text seed without Argon2id
//             (plan B1), and the address (or a hash of it, salted or not: the salt would be in the
//             same file) shows the funds and history to anyone with the cloud folder.
// Files of one wallet share the wallet id; the list shows the newest of them. Files without the
// fields (the first version) still open; each is its own row, except one whose file id is the
// wallet id of another file (the first new-version save after it, cloudSave.js): that one is in
// the row of that wallet. A reader of version 1 ignores the
// fields (they are in the associated data, so they are authenticated after the password). Before
// the password they are not: a forged or damaged file can say anything, so the list takes only a
// cleaned name (backupAccountName) and a well-formed id.
// Nothing else goes into the file: no address, balance or device.
//
// The seed and the passwords exist only in memory, in the arguments of these calls. No function
// here logs, and no error carries them: an error from a parse of the plaintext is replaced by a
// fixed one, because a JSON parse message can quote its input.
import {
  openBackupFile,
  parseBackupFile,
  peekBackupHeader,
  sealBackupFile,
} from '../crypto/envelope';
import {randomBytes} from '../crypto/randomBytes';
import {isCryptoError, CryptoError, CRYPTO_ERROR} from '../crypto/cryptoErrors';
import {CloudError, CLOUD_ERROR, isCloudError} from './cloudErrors';
import {DLIGHT_PRIVATE, ELECTRUM} from '../constants/intervalConstants';
import {isValid24WordBip39Mnemonic} from '../walletBackup/walletBackup';

const FILE_PREFIX = 'valu-backup-';
const FILE_SUFFIX = '.json';
const ID_RE = /^[0-9a-f]{32}$/;
const SEED_CHANNEL = 'electrum';
const SEED_MAX_LENGTH = 4096;
// The list compares the dates of all backup files (names carry no date). A store with more files than
// this is not one this app made: restore stops instead of picking from a part of it.
const MAX_FILES_READ = 100;
// The largest file text the envelope can accept: header (5,462 base64url characters) + ciphertext
// (87,384 base64 characters) + the JSON frame. Longer text is damaged and is never parsed.
const FILE_TEXT_MAX_CHARS = 96 * 1024;

export const backupFileName = backupId => `${FILE_PREFIX}${backupId}${FILE_SUFFIX}`;

export const backupIdFromName = name => {
  if (typeof name !== 'string' || !name.startsWith(FILE_PREFIX) || !name.endsWith(FILE_SUFFIX)) return null;
  const id = name.slice(FILE_PREFIX.length, -FILE_SUFFIX.length);
  return ID_RE.test(id) ? id : null;
};

// 16 random bytes as hex. Not derived from the seed (plan B1: a seed-derived id is an offline
// oracle for a weak legacy text seed).
export const newBackupId = async () => (await randomBytes(16)).toString('hex');
// The id that the files of one wallet share (see the top of this file). Random, as the file id.
export const newWalletId = newBackupId;

// The account name rule (redesign/logic/profileName.js PROFILE_NAME_MAX).
export const BACKUP_NAME_MAX = 50;
// Control characters and line breaks become spaces; direction overrides and invisible marks go.
const NAME_BREAKS = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g;
const NAME_INVISIBLE = /[\u200b\u200e\u200f\u202a-\u202e\u2060-\u2064\u2066-\u2069\ufeff]/g;

// The account name of a backup as the app shows and saves it, or null: not text, empty, or longer
// than the account name rule allows (then it is not a name this app wrote: it is left out, not cut).
export const backupAccountName = raw => {
  if (typeof raw !== 'string' || raw.length > BACKUP_NAME_MAX * 4) return null;
  const name = raw.replace(NAME_BREAKS, ' ').replace(NAME_INVISIBLE, '').trim();
  return name.length > 0 && name.length <= BACKUP_NAME_MAX ? name : null;
};

const walletIdOf = header => (typeof header?.walletId === 'string' && ID_RE.test(header.walletId) ? header.walletId : undefined);
const nameOf = header => backupAccountName(header?.name) ?? undefined;

const damaged = () => new CryptoError(CRYPTO_ERROR.FORMAT, 'Invalid backup content');

const parseFileText = text => {
  if (typeof text !== 'string' || text.length > FILE_TEXT_MAX_CHARS) throw damaged();
  try {
    return JSON.parse(text);
  } catch (e) {
    throw damaged();
  }
};

const readPayload = plaintext => {
  let payload;
  try {
    payload = JSON.parse(plaintext);
  } catch (e) {
    throw damaged();
  }
  if (
    payload == null ||
    typeof payload !== 'object' ||
    payload.channel !== SEED_CHANNEL ||
    typeof payload.seed !== 'string' ||
    payload.seed.length === 0 ||
    payload.seed.length > SEED_MAX_LENGTH
  ) {
    throw damaged();
  }
  return payload.seed;
};

const storeError = (error, fallback) => (error instanceof CloudError ? error : new CloudError(fallback));

// The file holds only the main (electrum) seed. A restore adds the private (shielded) key only when
// that seed is a 24-word BIP39 phrase (ImportCloud: chipSeedHasZ). True when the wallet has a
// private key that such a restore would not give back: another seed, or the same seed that is not
// 24 words. The cloud save refuses these wallets.
export const backupLosesPrivateKey = seeds => {
  const privateSeed = seeds?.[DLIGHT_PRIVATE];
  if (!privateSeed) return false;
  return privateSeed !== seeds[ELECTRUM] || !isValid24WordBip39Mnemonic(seeds[ELECTRUM]);
};

// Seals the seed, writes the file, then reads it back from the store and opens it with the same
// password. It resolves only when the file in the store gives back the same seed: the caller marks
// the backup done after that, and never before.
// name: the account name (left out when the name rule does not allow it). walletId: the wallet id
// of the account (newWalletId). Both optional: without them the file is as in the first version.
export async function saveCloudBackup({store, seed, password, backupId, name, walletId, now = () => new Date()}) {
  if (typeof seed !== 'string' || seed.length === 0 || seed.length > SEED_MAX_LENGTH) {
    throw new CloudError(CLOUD_ERROR.VERIFY, 'No seed to back up');
  }
  if (!ID_RE.test(backupId ?? '')) throw new CloudError(CLOUD_ERROR.VERIFY, 'Invalid backup id');
  if (walletId != null && !ID_RE.test(walletId)) throw new CloudError(CLOUD_ERROR.VERIFY, 'Invalid wallet id');
  const accountName = backupAccountName(name);
  const fields = {};
  if (accountName) fields.name = accountName;
  if (walletId != null) fields.walletId = walletId;
  const createdAt = now().toISOString().replace(/\.\d{3}Z$/, 'Z');
  const file = await sealBackupFile({
    password,
    plaintext: JSON.stringify({seed, channel: SEED_CHANNEL}),
    backupId,
    createdAt,
    fields,
  });
  const fileName = backupFileName(backupId);
  try {
    await store.write(fileName, JSON.stringify(file));
  } catch (e) {
    throw storeError(e, CLOUD_ERROR.UNREACHABLE);
  }

  let text;
  try {
    text = await store.read(fileName);
  } catch (e) {
    throw storeError(e, CLOUD_ERROR.UNREACHABLE);
  }
  try {
    const opened = await openBackupFile(parseFileText(text), password);
    if (
      opened.header.backupId !== backupId ||
      opened.header.createdAt !== createdAt ||
      opened.header.name !== fields.name ||
      opened.header.walletId !== fields.walletId ||
      readPayload(opened.plaintext) !== seed
    ) {
      throw new Error('mismatch');
    }
  } catch (e) {
    throw new CloudError(CLOUD_ERROR.VERIFY, 'The saved backup did not read back');
  }
  // iCloud: the file must be uploaded, not only written on this phone.
  if (store.confirmUploaded) {
    try {
      await store.confirmUploaded(fileName);
    } catch (e) {
      throw storeError(e, CLOUD_ERROR.UNREACHABLE);
    }
  }
  return {backupId, createdAt};
}

const createdTime = header => {
  const t = Date.parse(header?.createdAt);
  return Number.isFinite(t) ? t : -Infinity;
};

// The backups in the store, for the restore list: one row per wallet, its newest readable file,
// newest first. Runs no KDF: it parses and bounds-checks each file and compares the header dates.
// Returns {backups: [{file, backupId, createdAt, name?, walletId?, newerUnreadable, files}], unreadable, newerApp}.
//   name, walletId    from the header, unauthenticated until the password: cleaned or left out.
//   newerUnreadable   a file that does not parse (or has no date this app can read) says it is a
//                     newer file of this wallet: the row is an older backup, and the list says so.
//   files             all valid files of the wallet, newest first ({file, backupId, createdAt}).
//                     openCloudBackup tries them in that order: a second save (cloudSave.js) keeps
//                     the earlier file until the new one is verified and recorded, and a newer file
//                     that does not open with the password must not hide an older one that does.
//   unreadable        the number of backup files that do not read or do not parse (not newerApp).
//   newerApp          the number of files from a newer app (UNSUPPORTED). The list shows the readable
//                     rows and one line that asks for the update: one such file must not block them.
// A file of the first version (no walletId) is in the row of the wallet whose id is its file id: the
// first save of the new version after such a file takes the old file id as the wallet id
// (cloudSave.js), so the old file and its replacement are one row, also while the old file waits
// for its delete. Otherwise such a file is its own row.
// A file that did not read (an iCloud file that does not download, a store error) is skipped and
// counted when another file is a valid backup: one bad file must not block every restore.
// Throws UNREACHABLE when no file is valid and a read failed, UNSUPPORTED (update the app) when no
// file is valid and a file is from a newer app, NO_BACKUP when the store has no backup file, DAMAGED (or the envelope
// error) when no file is a valid backup.
export async function listCloudBackups(store) {
  let names;
  try {
    names = await store.list();
  } catch (e) {
    throw storeError(e, CLOUD_ERROR.UNREACHABLE);
  }
  const ids = [...new Set((names ?? []).map(backupIdFromName).filter(Boolean))];
  if (ids.length === 0) throw new CloudError(CLOUD_ERROR.NO_BACKUP, 'No backup in this store');
  if (ids.length > MAX_FILES_READ) throw new CloudError(CLOUD_ERROR.DAMAGED, 'Too many backup files');

  const valid = [];
  const damagedHeaders = [];
  let notRead = 0;
  let parseError = null;
  let readError = null;
  let newerFormat = null;
  let newerApp = 0;
  for (const id of ids) {
    let text;
    try {
      text = await store.read(backupFileName(id));
    } catch (e) {
      if (isCloudError(e, CLOUD_ERROR.CANCELLED)) throw e;
      // Listed but not readable (also "not found": an iCloud file that is not downloaded yet).
      readError = isCloudError(e, CLOUD_ERROR.NOT_FOUND) ? new CloudError(CLOUD_ERROR.UNREACHABLE) : storeError(e, CLOUD_ERROR.UNREACHABLE);
      notRead += 1;
      continue;
    }
    let file = null;
    try {
      file = parseFileText(text);
      const {header} = parseBackupFile(file);
      // The id in the header names the file: a copy under another name would make the next save of
      // the restored wallet write to a file the user did not pick.
      if (!ID_RE.test(header.backupId ?? '') || header.backupId !== id) throw damaged();
      valid.push({file, header});
    } catch (e) {
      if (isCryptoError(e, CRYPTO_ERROR.UNSUPPORTED)) {
        newerFormat = e;
        newerApp += 1;
      }
      parseError = e;
      damagedHeaders.push(file ? peekBackupHeader(file) : null);
    }
  }
  // With no valid file, the read error comes first, so the screen offers a retry.
  if (readError && valid.length === 0) throw readError;
  if (valid.length === 0) {
    // Only a file from a newer app could be a backup: ask for the update.
    if (newerFormat) throw newerFormat;
    if (parseError) throw parseError;
    throw new CloudError(CLOUD_ERROR.NO_BACKUP, 'No backup in this store');
  }

  // A file of the first version joins the wallet whose id is its file id (see above).
  const walletIds = new Set(valid.map(({header}) => walletIdOf(header)).filter(Boolean));
  const walletKeyOf = header => walletIdOf(header) ?? (walletIds.has(header.backupId) ? header.backupId : undefined);

  // Newest first; the same date in a fixed order.
  valid.sort((a, b) => createdTime(b.header) - createdTime(a.header) || (a.header.backupId < b.header.backupId ? -1 : 1));
  const rows = [];
  const byWallet = new Map();
  for (const {file, header} of valid) {
    const walletId = walletKeyOf(header);
    const entry = {file, backupId: header.backupId, createdAt: header.createdAt};
    if (walletId && byWallet.has(walletId)) {
      const row = byWallet.get(walletId);
      row.files.push(entry);
      // Sorted last because its date does not read: it can be the newest file of this wallet.
      if (!Number.isFinite(Date.parse(header.createdAt))) row.newerUnreadable = true;
      continue;
    }
    const row = {
      ...entry,
      name: nameOf(header),
      walletId,
      newerUnreadable: false,
      files: [entry],
    };
    if (walletId) byWallet.set(walletId, row);
    rows.push(row);
  }
  // A damaged file that names a wallet of the list, with a date after its row (or no date this app
  // can read): the row is not the newest backup of that wallet.
  for (const header of damagedHeaders) {
    const row = byWallet.get(walletIdOf(header));
    const at = Date.parse(header?.createdAt);
    if (row && (!Number.isFinite(at) || at > createdTime(row))) row.newerUnreadable = true;
  }
  return {backups: rows, unreadable: damagedHeaders.length - newerApp + notRead, newerApp};
}

// The newest backup in the store, by the rules of the list (the first version of the restore).
export async function findLatestCloudBackup(store) {
  const {backups} = await listCloudBackups(store);
  const {file, backupId, createdAt, files} = backups[0];
  return {file, backupId, createdAt, files};
}

const openOne = async (file, password) => {
  const {header, plaintext} = await openBackupFile(file, password);
  return {
    seed: readPayload(plaintext),
    backupId: header.backupId,
    createdAt: header.createdAt,
    name: nameOf(header),
    walletId: walletIdOf(header),
  };
};

// Opens the backup the user picked (a row of listCloudBackups) with the backup password: the files
// of that wallet newest first (one Argon2id run each), and the first one that opens and holds a
// valid seed. Never a file of another row. The result is of the file that opened: its id, date,
// and name and walletId, now from the authenticated header. When none opens: wrong password (the
// GCM tag check failed, CRYPTO_WRONG_PASSWORD) if one file failed that way, else "update the app"
// if one file is from a newer app, else the first error ("damaged").
// isCancelled: checked before each key derivation. The user left the screen (Back): the loop stops
// with CANCELLED and drops its password reference, and runs no more Argon2id.
export async function openCloudBackup(found, password, {isCancelled = () => false} = {}) {
  const files = Array.isArray(found?.files) && found.files.length > 0 ? found.files : [found];
  const errors = [];
  for (const candidate of files) {
    if (isCancelled()) {
      password = null;
      throw new CloudError(CLOUD_ERROR.CANCELLED, 'Restore cancelled');
    }
    try {
      return await openOne(candidate?.file, password);
    } catch (e) {
      errors.push(e);
    }
  }
  throw (
    errors.find(e => isCryptoError(e, CRYPTO_ERROR.WRONG_PASSWORD)) ??
    errors.find(e => isCryptoError(e, CRYPTO_ERROR.UNSUPPORTED)) ??
    errors[0]
  );
}

const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

// "26 November 2026" (Paper Import iCloud 03), in the phone's time zone. No Intl: Hermes builds
// can lack locale data.
export const backupDateText = createdAt => {
  const d = new Date(createdAt);
  if (!Number.isFinite(d.getTime())) return null;
  return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
};
