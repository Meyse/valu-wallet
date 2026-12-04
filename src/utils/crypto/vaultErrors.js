// Error codes for the cloud backup file and the KDF. Messages never contain
// key material, passwords or file contents.
export const VAULT_ERROR = Object.freeze({
  FORMAT: 'VAULT_FORMAT', // Malformed file.
  UNSUPPORTED: 'VAULT_UNSUPPORTED', // Unknown version or KDF id: update the app.
  PARAMS: 'VAULT_KDF_PARAMS', // KDF parameters out of the accepted bounds.
  WRONG_PASSWORD: 'VAULT_WRONG_PASSWORD', // Tag check failed: wrong password or a changed file.
});

export class VaultError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'VaultError';
    this.code = code;
  }
}

export const isVaultError = (error, code) =>
  error instanceof VaultError && (code == null || error.code === code);
