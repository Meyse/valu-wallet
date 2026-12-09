// The cloud backup file: a versioned envelope sealed with a key from the
// backup password (kdf.js, Argon2id by default) and AES-256-GCM. See
// ~/dev/valu-wallet-qa/cloud-backup-plan/plan.md A3.
//
// The local wallet storage does not use this file. It keeps the Verus Mobile
// format (src/utils/crypto/aes256.js, src/utils/seedCrypt.js).
import crypto from 'react-native-crypto';
import { Buffer } from 'buffer';
import { randomBytes } from './randomBytes';
import {
  createKdfParams,
  decodeBase64Strict,
  deriveKey,
  KDF_SALT_BYTES,
  validateKdfParams,
} from './kdf';
import { CryptoError, CRYPTO_ERROR } from './cryptoErrors';

const CIPHER_ID = 'aes-256-gcm';
const NONCE_BYTES = 12;
const TAG_BYTES = 16;

// ---------------------------------------------------------------------------
// AES-256-GCM primitive

const assertKey = key => {
  if (!Buffer.isBuffer(key) || key.length !== 32) {
    throw new CryptoError(CRYPTO_ERROR.FORMAT, 'An AES-256 key must be 32 bytes');
  }
};

export const gcmEncrypt = (key, nonce, plaintext, aad) => {
  assertKey(key);
  const cipher = crypto.createCipheriv(CIPHER_ID, key, nonce);
  if (aad != null) cipher.setAAD(aad);
  const ct = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  return Buffer.concat([ct, cipher.getAuthTag()]);
};

// Returns the plaintext Buffer, or null when the tag check fails.
export const gcmDecrypt = (key, nonce, ctAndTag, aad) => {
  assertKey(key);
  if (ctAndTag.length < TAG_BYTES) return null;
  const ct = ctAndTag.subarray(0, ctAndTag.length - TAG_BYTES);
  const tag = ctAndTag.subarray(ctAndTag.length - TAG_BYTES);
  try {
    const decipher = crypto.createDecipheriv(CIPHER_ID, key, nonce);
    if (aad != null) decipher.setAAD(aad);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(ct), decipher.final()]);
  } catch (_) {
    return null;
  }
};

// ---------------------------------------------------------------------------
// Cloud backup file (plan A3). The exact header bytes are the GCM associated
// data, so any header edit fails the tag check.

export const BACKUP_FORMAT = 'valu-wallet-backup';
export const BACKUP_VERSION = 1;
const HEADER_MAX_BYTES = 4096;
const BACKUP_CT_MAX_BYTES = 64 * 1024;

const toBase64Url = buf =>
  buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

const fromBase64Url = (value, what) => {
  if (typeof value !== 'string' || !/^[A-Za-z0-9_-]*$/.test(value) || value.length % 4 === 1) {
    throw new CryptoError(CRYPTO_ERROR.FORMAT, `Invalid ${what}`);
  }
  const b64 = value.replace(/-/g, '+').replace(/_/g, '/');
  return decodeBase64Strict(b64 + '='.repeat((4 - (b64.length % 4)) % 4), what);
};

// fields: optional extra header values (cloudBackup.js: the account name and the wallet id). They
// are part of the associated data like the rest of the header. They never replace a field above.
// The envelope version stays 1: a reader of version 1 ignores header fields it does not know.
export const sealBackupFile = async ({ password, plaintext, backupId, createdAt, kdfId, fields }) => {
  if (typeof backupId !== 'string' || !/^[0-9a-f]{32}$/.test(backupId)) {
    throw new CryptoError(CRYPTO_ERROR.FORMAT, 'backupId must be 16 bytes as hex');
  }
  const kdf = createKdfParams(await randomBytes(KDF_SALT_BYTES), kdfId);
  const nonce = await randomBytes(NONCE_BYTES);
  const headerBytes = Buffer.from(
    JSON.stringify({
      ...(fields ?? {}),
      v: BACKUP_VERSION,
      createdAt,
      backupId,
      kdf,
      cipher: { id: CIPHER_ID, nonce: nonce.toString('base64') },
    }),
    'utf8',
  );
  const plaintextBytes = Buffer.from(plaintext, 'utf8');
  // Never write a file that parseBackupFile would reject.
  if (headerBytes.length > HEADER_MAX_BYTES || plaintextBytes.length + TAG_BYTES > BACKUP_CT_MAX_BYTES) {
    throw new CryptoError(CRYPTO_ERROR.FORMAT, 'Backup content is too large');
  }
  const key = await deriveKey(password, kdf);
  try {
    const ct = gcmEncrypt(key, nonce, plaintextBytes, headerBytes);
    return { format: BACKUP_FORMAT, header: toBase64Url(headerBytes), ct: ct.toString('base64') };
  } finally {
    key.fill(0);
  }
};

// Parses and checks the file without running the KDF. Returns the header and
// the raw parts that openBackupFile needs.
export const parseBackupFile = file => {
  if (file == null || typeof file !== 'object' || file.format !== BACKUP_FORMAT) {
    throw new CryptoError(CRYPTO_ERROR.FORMAT, 'Not a Valu Wallet backup file');
  }
  // Check the encoded lengths before decoding, so a large file is never
  // decoded into memory.
  if (
    typeof file.header !== 'string' || file.header.length > Math.ceil(HEADER_MAX_BYTES * 4 / 3) ||
    typeof file.ct !== 'string' || file.ct.length > Math.ceil(BACKUP_CT_MAX_BYTES / 3) * 4
  ) {
    throw new CryptoError(CRYPTO_ERROR.FORMAT, 'Invalid backup file size');
  }
  const headerBytes = fromBase64Url(file.header, 'backup header');
  if (headerBytes.length === 0 || headerBytes.length > HEADER_MAX_BYTES) {
    throw new CryptoError(CRYPTO_ERROR.FORMAT, 'Invalid backup header length');
  }
  let header;
  try {
    header = JSON.parse(headerBytes.toString('utf8'));
  } catch (_) {
    throw new CryptoError(CRYPTO_ERROR.FORMAT, 'Invalid backup header');
  }
  if (header == null || typeof header !== 'object' || header.v !== BACKUP_VERSION) {
    throw new CryptoError(CRYPTO_ERROR.UNSUPPORTED, 'Unknown backup version. Update the app.');
  }
  validateKdfParams(header.kdf);
  if (header.cipher == null || header.cipher.id !== CIPHER_ID) {
    throw new CryptoError(CRYPTO_ERROR.UNSUPPORTED, 'Unsupported backup cipher');
  }
  const nonce = decodeBase64Strict(header.cipher.nonce, 'backup nonce');
  if (nonce.length !== NONCE_BYTES) {
    throw new CryptoError(CRYPTO_ERROR.FORMAT, 'Invalid backup nonce length');
  }
  const ct = decodeBase64Strict(file.ct, 'backup ciphertext');
  if (ct.length < TAG_BYTES || ct.length > BACKUP_CT_MAX_BYTES) {
    throw new CryptoError(CRYPTO_ERROR.FORMAT, 'Invalid backup ciphertext length');
  }
  return { header, headerBytes, nonce, ct };
};

// The header of a file that parseBackupFile refused, read only to learn what it says it is (the
// list marks a wallet whose newest file is damaged). Unauthenticated and maybe forged: the caller
// takes plain values only. Returns null when there is no readable header. Never throws.
export const peekBackupHeader = file => {
  try {
    if (file == null || typeof file !== 'object' || file.format !== BACKUP_FORMAT) return null;
    if (typeof file.header !== 'string' || file.header.length > Math.ceil(HEADER_MAX_BYTES * 4 / 3)) return null;
    const header = JSON.parse(fromBase64Url(file.header, 'backup header').toString('utf8'));
    return header != null && typeof header === 'object' && !Array.isArray(header) ? header : null;
  } catch (_) {
    return null;
  }
};

// Returns { header, plaintext }. A failed tag check is WRONG_PASSWORD; every
// other failure is FORMAT or UNSUPPORTED ("This backup is damaged").
export const openBackupFile = async (file, password) => {
  const { header, headerBytes, nonce, ct } = parseBackupFile(file);
  const key = await deriveKey(password, header.kdf);
  try {
    const pt = gcmDecrypt(key, nonce, ct, headerBytes);
    if (pt == null) {
      throw new CryptoError(CRYPTO_ERROR.WRONG_PASSWORD, 'Incorrect backup password');
    }
    return { header, plaintext: pt.toString('utf8') };
  } finally {
    key.fill(0);
  }
};
