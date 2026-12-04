// Error codes for the cloud backup file and the KDF. Messages never contain
// key material, passwords or file contents.
export const CRYPTO_ERROR = Object.freeze({
  FORMAT: 'CRYPTO_FORMAT', // Malformed file.
  UNSUPPORTED: 'CRYPTO_UNSUPPORTED', // Unknown version or KDF id: update the app.
  PARAMS: 'CRYPTO_KDF_PARAMS', // KDF parameters out of the accepted bounds.
  WRONG_PASSWORD: 'CRYPTO_WRONG_PASSWORD', // Tag check failed: wrong password or a changed file.
});

export class CryptoError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'CryptoError';
    this.code = code;
  }
}

export const isCryptoError = (error, code) =>
  error instanceof CryptoError && (code == null || error.code === code);
