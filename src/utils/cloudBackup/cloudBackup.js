// Save and restore of the encrypted cloud backup (plan B1-B4, decision record section 4).
//
// The file is the envelope of src/utils/crypto/envelope.js (sealBackupFile / openBackupFile):
// Argon2id key from the backup password, AES-256-GCM, the header bytes as associated data. Its
// plaintext is {"seed": <the electrum seed string, exactly as stored>, "channel": "electrum"}.
// Nothing else goes into the file: no address, balance, device or account name.
//
// The seed and the passwords exist only in memory, in the arguments of these calls. No function
// here logs, and no error carries them: an error from a parse of the plaintext is replaced by a
// fixed one, because a JSON parse message can quote its input.
import {
  openBackupFile,
  parseBackupFile,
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
// v1 compares the dates of all backup files (names carry no date). A store with more files than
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
export async function saveCloudBackup({store, seed, password, backupId, now = () => new Date()}) {
  if (typeof seed !== 'string' || seed.length === 0 || seed.length > SEED_MAX_LENGTH) {
    throw new CloudError(CLOUD_ERROR.VERIFY, 'No seed to back up');
  }
  if (!ID_RE.test(backupId ?? '')) throw new CloudError(CLOUD_ERROR.VERIFY, 'Invalid backup id');
  const createdAt = now().toISOString().replace(/\.\d{3}Z$/, 'Z');
  const file = await sealBackupFile({
    password,
    plaintext: JSON.stringify({seed, channel: SEED_CHANNEL}),
    backupId,
    createdAt,
  });
  const name = backupFileName(backupId);
  try {
    await store.write(name, JSON.stringify(file));
  } catch (e) {
    throw storeError(e, CLOUD_ERROR.UNREACHABLE);
  }

  let text;
  try {
    text = await store.read(name);
  } catch (e) {
    throw storeError(e, CLOUD_ERROR.UNREACHABLE);
  }
  try {
    const opened = await openBackupFile(parseFileText(text), password);
    if (opened.header.backupId !== backupId || opened.header.createdAt !== createdAt || readPayload(opened.plaintext) !== seed) {
      throw new Error('mismatch');
    }
  } catch (e) {
    throw new CloudError(CLOUD_ERROR.VERIFY, 'The saved backup did not read back');
  }
  // iCloud: the file must be uploaded, not only written on this phone.
  if (store.confirmUploaded) {
    try {
      await store.confirmUploaded(name);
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

// The newest backup in the store (v1: no list). Runs no KDF: it parses and bounds-checks each file
// and compares the header dates. The result also holds all valid files, newest first (candidates):
// openCloudBackup tries them in that order, so a newer file that does not open with the password
// (damaged, or made with another password) does not hide an older one that does. A file that does
// not read, or has a damaged header, is skipped when another file is valid. Throws NO_BACKUP when the
// store has no backup file, UNREACHABLE when no file is valid and a read failed, the "newer app"
// error when a file is from a newer app (also next to valid files), else DAMAGED (or the envelope
// error) when no file is a valid backup.
// A file whose header id is not the id in its file name is not used (counted as unread): restore
// records that id, and the next save writes and deletes by it, so it must name this file only.
// unread: the number of listed files that did not read or are damaged (the screen tells the user).
export async function findLatestCloudBackup(store) {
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
  let parseError = null;
  let readError = null;
  let newerFormat = null;
  let unread = 0;
  for (const id of ids) {
    let text;
    try {
      text = await store.read(backupFileName(id));
    } catch (e) {
      if (isCloudError(e, CLOUD_ERROR.CANCELLED)) throw e;
      // Listed but not readable (also "not found": an iCloud file that is not downloaded yet).
      readError = isCloudError(e, CLOUD_ERROR.NOT_FOUND) ? new CloudError(CLOUD_ERROR.UNREACHABLE) : storeError(e, CLOUD_ERROR.UNREACHABLE);
      unread += 1;
      continue;
    }
    try {
      const file = parseFileText(text);
      const {header} = parseBackupFile(file);
      if (!ID_RE.test(header.backupId ?? '') || header.backupId !== id) throw damaged();
      valid.push({file, header});
    } catch (e) {
      if (isCryptoError(e, CRYPTO_ERROR.UNSUPPORTED)) newerFormat = e;
      parseError = e;
      unread += 1;
    }
  }
  // A file that did not read (an iCloud file that does not download, a store error) is skipped when
  // another file is a valid backup: one bad file must not block every restore. With no valid file,
  // the read error comes first, so the screen offers a retry.
  if (readError && valid.length === 0) throw readError;
  // A file from a newer app has no date this app can read, and it can be the newest: ask for the
  // update instead of offering an older backup.
  if (newerFormat) throw newerFormat;
  if (valid.length > 0) {
    // Stable sort: files with the same date keep the list order.
    const candidates = valid
      .sort((a, b) => createdTime(b.header) - createdTime(a.header) || 0)
      .map(({file, header}) => ({file, backupId: header.backupId, createdAt: header.createdAt}));
    return {...candidates[0], candidates, unread};
  }
  if (parseError) throw parseError;
  throw new CloudError(CLOUD_ERROR.NO_BACKUP, 'No backup in this store');
}

// expectedId: the id in the file name (findLatestCloudBackup). The header is authenticated only
// here (it is the associated data of AES-GCM): a header id that is not the file name id is damage.
const openOne = async (file, password, expectedId) => {
  const {header, plaintext} = await openBackupFile(file, password);
  if (!ID_RE.test(header?.backupId ?? '') || header.backupId !== expectedId) throw damaged();
  return {seed: readPayload(plaintext), backupId: header.backupId, createdAt: header.createdAt};
};

// Opens the backup with the backup password: the candidates of findLatestCloudBackup newest first
// (one Argon2id run each), and the first one that opens and holds a valid seed. When none opens:
// wrong password (the GCM tag check failed, CRYPTO_WRONG_PASSWORD) if one file failed that way,
// else "update the app" if one file is from a newer app, else the first error ("damaged").
export async function openCloudBackup(found, password) {
  const candidates = Array.isArray(found?.candidates) && found.candidates.length > 0 ? found.candidates : [found];
  const errors = [];
  for (const candidate of candidates) {
    try {
      return await openOne(candidate?.file, password, candidate?.backupId);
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

// Restore all (Max, 2026-12-09, option A): opens EVERY candidate of findLatestCloudBackup with the
// backup password (one Argon2id run each), not only the first that opens. The files that open are
// grouped by wallet: the same seed string is the same wallet (an exact compare, in memory only; no
// fingerprint is made, logged or stored). Each wallet keeps its newest file (the candidates come
// newest first). Returns {wallets: [{seed, backupId, createdAt}, ...]}, newest wallet first. When no
// file opens, it throws the error of openCloudBackup.
// unread: the files that did not read or are damaged (findLatestCloudBackup), and the files that
// opened with the password but are damaged. A file made with another password is not counted.
// isCancelled: checked before each file. When it is true (the user left the screen), the seeds that
// opened are dropped and no other file is opened; it throws CANCELLED.
export async function openAllCloudBackups(found, password, {isCancelled = () => false} = {}) {
  const candidates = Array.isArray(found?.candidates) && found.candidates.length > 0 ? found.candidates : [found];
  const wallets = [];
  const errors = [];
  let unread = Number.isInteger(found?.unread) ? found.unread : 0;
  const cancel = () => {
    for (const w of wallets) w.seed = null;
    wallets.length = 0;
    return new CloudError(CLOUD_ERROR.CANCELLED, 'Restore left');
  };
  for (const candidate of candidates) {
    if (isCancelled()) throw cancel();
    let opened;
    try {
      opened = await openOne(candidate?.file, password, candidate?.backupId);
    } catch (e) {
      errors.push(e);
      if (!isCryptoError(e, CRYPTO_ERROR.WRONG_PASSWORD)) unread += 1;
      continue;
    }
    if (isCancelled()) {
      opened.seed = null;
      throw cancel();
    }
    // An older file of a wallet that is in the list already: drop it (and its copy of the seed).
    if (!wallets.some(w => w.seed === opened.seed)) wallets.push(opened);
    opened = null;
  }
  if (wallets.length > 0) return {wallets, unread};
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
