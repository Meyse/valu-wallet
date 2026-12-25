package com.valumobile;

import android.app.Activity;
import android.content.Context;
import android.app.KeyguardManager;
import android.content.SharedPreferences;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyPermanentlyInvalidatedException;
import android.security.keystore.KeyProperties;
import android.security.keystore.UserNotAuthenticatedException;
import android.util.Base64;

import androidx.annotation.NonNull;
import androidx.annotation.RequiresApi;
import androidx.biometric.BiometricManager;
import androidx.biometric.BiometricPrompt;
import androidx.core.content.ContextCompat;
import androidx.fragment.app.FragmentActivity;
import androidx.fragment.app.FragmentManager;
import androidx.lifecycle.Lifecycle;
import androidx.lifecycle.LifecycleEventObserver;

import com.facebook.react.bridge.Arguments;
import com.facebook.react.bridge.Promise;
import com.facebook.react.bridge.ReactApplicationContext;
import com.facebook.react.bridge.ReactContextBaseJavaModule;
import com.facebook.react.bridge.ReactMethod;
import com.facebook.react.bridge.WritableMap;

import java.security.Key;
import java.security.KeyPairGenerator;
import java.security.KeyStore;
import java.security.PrivateKey;
import java.security.PublicKey;
import java.security.spec.MGF1ParameterSpec;
import java.util.Arrays;
import java.util.concurrent.Executor;
import java.util.concurrent.atomic.AtomicBoolean;

import javax.crypto.Cipher;
import javax.crypto.spec.OAEPParameterSpec;
import javax.crypto.spec.PSource;

/**
 * Stores the biometric-vault wrapping credential behind an auth-per-use
 * Android Keystore key. The alias is deliberately app-owned and cannot be
 * supplied over the React Native bridge.
 *
 * <p>The previous react-native-keychain Android storage permitted a successful
 * authentication to be reused for five seconds. Passing this module's decrypt
 * Cipher as BiometricPrompt.CryptoObject instead binds every credential read to
 * the prompt that immediately precedes it. The private key is also permanently
 * invalidated when the enrolled strong-biometric set changes.</p>
 */
public class VerusBiometricEnrollmentModule extends ReactContextBaseJavaModule {
  private static final String ANDROID_KEYSTORE = "AndroidKeyStore";
  private static final String KEY_ALIAS =
    "Verus_Mobile_BiometricEnrollmentBoundVaultV3";
  private static final String PREFERENCES_NAME =
    "VerusBiometricEnrollmentBoundVaultV3";
  private static final String CREDENTIAL_CIPHERTEXT = "credentialCiphertext";
  private static final String CIPHER_TRANSFORMATION =
    "RSA/ECB/OAEPPadding";
  private static final int RSA_KEY_SIZE_BITS = 2048;
  private static final int RSA_CIPHERTEXT_BYTE_LENGTH = RSA_KEY_SIZE_BITS / 8;
  private static final int CREDENTIAL_BYTE_LENGTH = 128;
  private static final int CREDENTIAL_BASE64_LENGTH = 172;
  private static final long AUTHENTICATION_WATCHDOG_MS = 120_000L;
  private static final OAEPParameterSpec OAEP_PARAMETERS = new OAEPParameterSpec(
    "SHA-256",
    "MGF1",
    MGF1ParameterSpec.SHA1,
    PSource.PSpecified.DEFAULT
  );

  // "Lock your wallet" (option B): the wallet secret that Face ID / fingerprint OR the screen lock
  // opens. Its own alias and file; per-use auth BIOMETRIC_STRONG | DEVICE_CREDENTIAL (API 30+), and
  // NOT invalidated by a new fingerprint. Android still invalidates it for good when the secure lock
  // screen is turned off (KeyGenParameterSpec.Builder#setUserAuthenticationRequired).
  private static final String DEVICE_LOCK_KEY_ALIAS = "Valu_DeviceLockSecretV1";
  private static final String DEVICE_LOCK_PREFERENCES_NAME = "ValuDeviceLockSecretV1";
  private static final int DEVICE_LOCK_SECRET_BYTE_LENGTH = 32;
  private static final int DEVICE_LOCK_SECRET_BASE64_LENGTH = 44;

  private static final String STATUS_VALID = "VALID";
  private static final String STATUS_MISSING = "MISSING";
  // The key alias exists and is usable, but no ciphertext was read. Android can load an empty
  // preferences map after an I/O failure, so this is not proof that the credential is gone: JS keeps
  // the vault and decides (biometrics.js) whether a new credential may be written with this key.
  private static final String STATUS_KEY_ONLY = "KEY_ONLY";

  // The ONLY status and codes after which JS may erase a vault, a secret or a key. They are reached
  // only from (a) the key is gone or permanently invalidated (no alias, no private key, or
  // KeyPermanentlyInvalidatedException) or (b) MALFORMED: a non-empty stored value of the wrong type
  // or form. Nothing read (null, empty, an I/O failure) is never one of them: see
  // readStoredCiphertext. androidBiometricPromptPolicy.unit.test.js enforces this.
  private static final String STATUS_KEY_PERMANENTLY_INVALIDATED =
    "KEY_PERMANENTLY_INVALIDATED";
  private static final String E_VAULT_KEY_PERMANENTLY_INVALIDATED =
    "E_BIOMETRIC_KEY_PERMANENTLY_INVALIDATED";
  private static final String E_DEVICE_LOCK_KEY_PERMANENTLY_INVALIDATED =
    "E_DEVICE_LOCK_KEY_PERMANENTLY_INVALIDATED";

  private final ReactApplicationContext reactContext;
  private final Object credentialStateLock = new Object();
  private final Handler mainHandler = new Handler(Looper.getMainLooper());
  private long credentialGeneration = 0;
  private PendingAuthentication activeAuthentication;

  // Use Face ID step of the onboarding (Max 2026-12-16, one prompt): the vault credential that the
  // prompt at the tap opened, held in this process only until Creating writes the password with it.
  // One slot. It is wiped when taken (one use), released, replaced, at the time below (a timer, and
  // checked at take), when the vault key or its ciphertext changes, and when the module closes. JS
  // holds only the handle id.
  private static final long AUTHORIZED_CREDENTIAL_TTL_MS = 15 * 60_000L;
  private String authorizedHandle;
  private byte[] authorizedCredential;
  private String authorizedCiphertext;
  private long authorizedAt;
  // The wipe at AUTHORIZED_CREDENTIAL_TTL_MS of the held handle (an idle onboarding keeps no
  // credential). It wipes only its own handle: a later hold replaces it and cancels it.
  private Runnable authorizedExpiryRunnable;

  private final class PendingAuthentication {
    final FragmentActivity activity;
    final Promise promise;
    final String encodedCiphertext;
    final long generation;
    // The slot this read opens: its ciphertext file and key alias, the length of its plaintext, the
    // code for a real, different ciphertext read after the prompt (retryable: never erases), and the
    // dedicated code for a key permanently invalidated or a malformed ciphertext.
    String preferencesName = PREFERENCES_NAME;
    String keyAlias = KEY_ALIAS;
    int credentialLength = CREDENTIAL_BYTE_LENGTH;
    String changedCode = "E_BIOMETRIC_ENROLLMENT_CHANGED";
    String invalidatedCode = E_VAULT_KEY_PERMANENTLY_INVALIDATED;
    // Not null (authorizeEnrollmentBoundCredential): the success keeps the credential in this module
    // under this handle and resolves the handle, never the credential.
    String holdHandle;
    volatile Cipher expectedCipher;
    final AtomicBoolean clientSettled = new AtomicBoolean(false);
    final AtomicBoolean terminalCallbackReceived = new AtomicBoolean(false);
    volatile BiometricPrompt prompt;
    volatile LifecycleEventObserver lifecycleObserver;
    volatile Runnable timeoutRunnable;
    volatile boolean promptLaunchAttempted;
    volatile boolean cancellationRequested;

    PendingAuthentication(
      FragmentActivity activity,
      Promise promise,
      String encodedCiphertext,
      long generation,
      Cipher expectedCipher
    ) {
      this.activity = activity;
      this.promise = promise;
      this.encodedCiphertext = encodedCiphertext;
      this.generation = generation;
      this.expectedCipher = expectedCipher;
    }
  }

  private static final class InvalidCredentialStateException
    extends Exception {
    InvalidCredentialStateException(String message) {
      super(message);
    }

    InvalidCredentialStateException(String message, Throwable cause) {
      super(message, cause);
    }
  }

  /**
   * What one read of a stored ciphertext found (readStoredCiphertext). Exactly one of:
   * PRESENT: a non-empty canonical ciphertext (its key alias may be gone: checkSlotKey decides).
   * ABSENT_NO_KEY: no key alias and no ciphertext.
   * KEY_ONLY: the key alias exists, no ciphertext entry was read. Android can load an empty
   *   preferences map after an I/O failure, so the credential may still be stored: never erased.
   * READ_ERROR: the Keystore or the preferences file could not be read, or an empty value was read
   *   while the key alias exists: retryable, never erased.
   * MALFORMED: a non-empty stored value of the wrong type or form: confirmed damaged.
   */
  private enum CiphertextState {
    PRESENT,
    ABSENT_NO_KEY,
    KEY_ONLY,
    READ_ERROR,
    MALFORMED,
  }

  private static final class StoredCiphertext {
    final CiphertextState state;
    final String encoded;
    final Throwable error;

    StoredCiphertext(CiphertextState state, String encoded, Throwable error) {
      this.state = state;
      this.encoded = encoded;
      this.error = error;
    }
  }

  /**
   * The key of a slot (checkSlotKey): a decrypt Cipher (null when the key is usable but Android
   * wants an authentication first), or permanentlyInvalidated: the alias is gone, it holds no private
   * key, or Android threw KeyPermanentlyInvalidatedException. Every other failure throws (retryable).
   */
  private static final class SlotKey {
    final boolean permanentlyInvalidated;
    final Cipher cipher;
    final Throwable error;

    SlotKey(boolean permanentlyInvalidated, Cipher cipher, Throwable error) {
      this.permanentlyInvalidated = permanentlyInvalidated;
      this.cipher = cipher;
      this.error = error;
    }
  }

  /** Keeps API-31 symbols out of verification paths on Android 7-11. */
  @RequiresApi(Build.VERSION_CODES.S)
  private static class Api31Impl {
    static boolean isBackendBusy(Throwable error) {
      return error instanceof android.security.keystore.BackendBusyException;
    }
  }

  /** Keeps API-33 methods out of verification paths on Android 7-12L. */
  @RequiresApi(Build.VERSION_CODES.TIRAMISU)
  private static class Api33Impl {
    static boolean isTransientKeyStoreFailure(Throwable error) {
      return
        error instanceof android.security.KeyStoreException &&
        ((android.security.KeyStoreException) error).isTransientFailure();
    }
  }

  /** Keeps the API-30 auth parameters off older verifier paths. */
  @RequiresApi(Build.VERSION_CODES.R)
  private static class Api30Impl {
    static void requireStrongBiometricOrCredentialPerUse(
      KeyGenParameterSpec.Builder builder
    ) {
      builder.setUserAuthenticationParameters(
        0,
        KeyProperties.AUTH_BIOMETRIC_STRONG |
          KeyProperties.AUTH_DEVICE_CREDENTIAL
      );
    }
  }

  /** Keeps the API-35 MGF1 authorization method off older verifier paths. */
  @RequiresApi(Build.VERSION_CODES.VANILLA_ICE_CREAM)
  private static class Api35Impl {
    static void authorizeSha1Mgf1(KeyGenParameterSpec.Builder builder) {
      builder.setMgf1Digests(KeyProperties.DIGEST_SHA1);
    }
  }

  VerusBiometricEnrollmentModule(ReactApplicationContext reactContext) {
    super(reactContext);
    this.reactContext = reactContext;
  }

  @NonNull
  @Override
  public String getName() {
    return "VerusBiometricEnrollment";
  }

  private KeyStore loadKeyStore() throws Exception {
    KeyStore keyStore = KeyStore.getInstance(ANDROID_KEYSTORE);
    keyStore.load(null);
    return keyStore;
  }

  private SharedPreferences preferences() {
    return preferences(PREFERENCES_NAME);
  }

  private SharedPreferences preferences(String name) {
    return reactContext.getSharedPreferences(name, Context.MODE_PRIVATE);
  }

  static byte[] decodeCanonicalCredential(String value) {
    return decodeCanonicalCredential(
      value,
      CREDENTIAL_BYTE_LENGTH,
      CREDENTIAL_BASE64_LENGTH
    );
  }

  static byte[] decodeCanonicalCredential(
    String value,
    int byteLength,
    int base64Length
  ) {
    if (value == null || value.length() != base64Length) {
      throw new IllegalArgumentException(
        "Biometric credential must be canonical Base64 for exactly 128 bytes."
      );
    }

    final byte[] decoded;
    try {
      decoded = Base64.decode(value, Base64.NO_WRAP);
    } catch (IllegalArgumentException error) {
      throw new IllegalArgumentException(
        "Biometric credential is not canonical Base64.",
        error
      );
    }

    if (
      decoded.length != byteLength ||
      !Base64.encodeToString(decoded, Base64.NO_WRAP).equals(value)
    ) {
      throw new IllegalArgumentException(
        "Biometric credential must be canonical Base64 for exactly 128 bytes."
      );
    }
    return decoded;
  }

  static byte[] decodeCanonicalCiphertext(String encoded)
    throws InvalidCredentialStateException {
    if (encoded == null) return null;

    final byte[] decoded;
    try {
      decoded = Base64.decode(encoded, Base64.NO_WRAP);
    } catch (IllegalArgumentException error) {
      throw new InvalidCredentialStateException(
        "Biometric credential ciphertext is not canonical Base64.",
        error
      );
    }

    if (
      decoded.length != RSA_CIPHERTEXT_BYTE_LENGTH ||
      !Base64.encodeToString(decoded, Base64.NO_WRAP).equals(encoded)
    ) {
      throw new InvalidCredentialStateException(
        "Biometric credential ciphertext has an invalid representation."
      );
    }
    return decoded;
  }

  /**
   * THE read of a stored ciphertext. Every status, read, authorize, take, write and device lock path
   * reads its ciphertext only here. Nothing read (null, an empty value, a failed read of the
   * Keystore or the file) is never MALFORMED: with the key alias it is KEY_ONLY or READ_ERROR, which
   * no caller erases. Only a non-empty value of the wrong type or form is MALFORMED.
   */
  private StoredCiphertext readStoredCiphertext(String preferencesName, String alias) {
    final boolean hasAlias;
    try {
      hasAlias = !isKeyGone(alias);
    } catch (Throwable error) {
      return new StoredCiphertext(CiphertextState.READ_ERROR, null, error);
    }

    final Object stored;
    try {
      stored = preferences(preferencesName).getAll().get(CREDENTIAL_CIPHERTEXT);
    } catch (Throwable error) {
      return new StoredCiphertext(CiphertextState.READ_ERROR, null, error);
    }

    if (stored == null || "".equals(stored)) {
      if (!hasAlias) {
        return new StoredCiphertext(CiphertextState.ABSENT_NO_KEY, null, null);
      }
      if (stored == null) {
        return new StoredCiphertext(CiphertextState.KEY_ONLY, null, null);
      }
      return new StoredCiphertext(
        CiphertextState.READ_ERROR,
        null,
        new IllegalStateException("An empty credential ciphertext was read.")
      );
    }

    if (!(stored instanceof String)) {
      return new StoredCiphertext(
        CiphertextState.MALFORMED,
        null,
        new InvalidCredentialStateException(
          "Credential ciphertext has an invalid storage type."
        )
      );
    }
    try {
      decodeCanonicalCiphertext((String) stored);
    } catch (InvalidCredentialStateException error) {
      return new StoredCiphertext(CiphertextState.MALFORMED, null, error);
    }
    return new StoredCiphertext(CiphertextState.PRESENT, (String) stored, null);
  }

  /**
   * allowUnauthenticated: a UserNotAuthenticatedException is a usable key (status checks; the read
   * itself authenticates through the prompt). Throws every failure that is not a permanent one.
   */
  private SlotKey checkSlotKey(String alias, boolean allowUnauthenticated)
    throws Exception {
    try {
      if (isKeyGone(alias)) return new SlotKey(true, null, null);
      PrivateKey privateKey = getPrivateKey(loadKeyStore(), alias);
      // The alias exists but no key was returned: Android Keystore returns null on a failed lookup
      // too, so this is retryable, never "gone".
      if (privateKey == null) {
        throw new IllegalStateException("The credential key could not be loaded.");
      }
      return new SlotKey(false, initializeDecryptCipher(privateKey), null);
    } catch (UserNotAuthenticatedException error) {
      if (allowUnauthenticated) return new SlotKey(false, null, null);
      throw error;
    } catch (Throwable error) {
      if (wasPermanentlyInvalidated(error)) return new SlotKey(true, null, error);
      throw error;
    }
  }

  /**
   * The key alias is gone: two separate Keystore loads both report no alias. (Android Keystore can
   * report a missing alias for a failed lookup; one more load keeps a single failure from reading as
   * a lost key.) A failed load throws (retryable).
   *
   * Residual risk (open decision for Max): AndroidKeyStoreSpi.engineContainsAlias suppresses lookup
   * exceptions and returns false, so two transient lookup failures in a row still read as "gone"
   * and lead to the dedicated KEY_PERMANENTLY_INVALIDATED error (vault and key erased).
   */
  private boolean isKeyGone(String alias) throws Exception {
    if (loadKeyStore().containsAlias(alias)) return false;
    return !loadKeyStore().containsAlias(alias);
  }

  private static Exception asException(Throwable error, String message) {
    return error instanceof Exception
      ? (Exception) error
      : new IllegalStateException(message, error);
  }

  static Cipher initializeOaepCipher(int mode, Key key) throws Exception {
    Cipher cipher = Cipher.getInstance(CIPHER_TRANSFORMATION);
    cipher.init(mode, key, OAEP_PARAMETERS);
    return cipher;
  }

  private boolean wasPermanentlyInvalidated(Throwable error) {
    Throwable current = error;
    while (current != null) {
      if (current instanceof KeyPermanentlyInvalidatedException) return true;
      current = current.getCause();
    }
    return false;
  }

  private boolean isRetryableKeystoreFailure(Throwable error) {
    Throwable current = error;
    while (current != null) {
      if (
        Build.VERSION.SDK_INT >= Build.VERSION_CODES.S &&
        Api31Impl.isBackendBusy(current)
      ) {
        return true;
      }

      if (
        Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
        Api33Impl.isTransientKeyStoreFailure(current)
      ) {
        return true;
      }

      current = current.getCause();
    }
    return false;
  }

  private void rejectKeystoreFailure(
    Promise promise,
    String operation,
    Throwable error
  ) {
    if (isRetryableKeystoreFailure(error)) {
      promise.reject(
        "E_BIOMETRIC_ENROLLMENT_KEY_RETRYABLE",
        "Android Keystore is temporarily unavailable; retry biometric authentication.",
        error
      );
    } else {
      promise.reject(
        "E_BIOMETRIC_ENROLLMENT_KEY_" + operation,
        "Unable to access the enrollment-bound biometric credential.",
        error
      );
    }
  }

  private void deleteKeyAndCredential() throws Exception {
    KeyStore keyStore = loadKeyStore();
    if (keyStore.containsAlias(KEY_ALIAS)) keyStore.deleteEntry(KEY_ALIAS);
    if (!preferences().edit().remove(CREDENTIAL_CIPHERTEXT).commit()) {
      throw new IllegalStateException(
        "Unable to persist removal of biometric credential ciphertext."
      );
    }
  }

  /**
   * Encrypts the credential with the public key of KEY_ALIAS and stores it. On a failed write a
   * key made by this call is deleted again; a reused key (deleteKeyOnFailure false) is kept.
   */
  private void writeCredentialCiphertext(
    SharedPreferences credentialPreferences,
    byte[] credentialBytes,
    boolean deleteKeyOnFailure
  ) throws Exception {
    PublicKey publicKey = loadKeyStore()
      .getCertificate(KEY_ALIAS)
      .getPublicKey();
    byte[] encrypted = initializeOaepCipher(
      Cipher.ENCRYPT_MODE,
      publicKey
    ).doFinal(credentialBytes);
    String encoded = Base64.encodeToString(encrypted, Base64.NO_WRAP);

    if (
      !credentialPreferences
        .edit()
        .putString(CREDENTIAL_CIPHERTEXT, encoded)
        .commit()
    ) {
      if (deleteKeyOnFailure) {
        try {
          loadKeyStore().deleteEntry(KEY_ALIAS);
        } catch (Throwable ignored) {}
      }
      throw new IllegalStateException(
        "Unable to persist biometric credential ciphertext."
      );
    }
  }

  private PrivateKey getPrivateKey(KeyStore keyStore) throws Exception {
    return getPrivateKey(keyStore, KEY_ALIAS);
  }

  private PrivateKey getPrivateKey(KeyStore keyStore, String alias)
    throws Exception {
    return (PrivateKey) keyStore.getKey(alias, null);
  }

  private Cipher initializeDecryptCipher(PrivateKey privateKey) throws Exception {
    return initializeOaepCipher(Cipher.DECRYPT_MODE, privateKey);
  }

  /**
   * Returns VALID, KEY_ONLY, MISSING (no key alias, no ciphertext), or
   * KEY_PERMANENTLY_INVALIDATED (the key is gone or permanently invalidated, or the stored
   * ciphertext is malformed). A read that failed or read nothing with the key present rejects (CHECK,
   * retryable) or is KEY_ONLY, and never deletes either ciphertext or vault data.
   */
  @ReactMethod
  public void getEnrollmentBoundCredentialStatus(Promise promise) {
    synchronized (credentialStateLock) {
      try {
        StoredCiphertext read = readStoredCiphertext(PREFERENCES_NAME, KEY_ALIAS);
        switch (read.state) {
          case READ_ERROR:
            throw asException(read.error, "Unable to read the biometric credential.");
          case MALFORMED:
            promise.resolve(STATUS_KEY_PERMANENTLY_INVALIDATED);
            return;
          case ABSENT_NO_KEY:
            promise.resolve(STATUS_MISSING);
            return;
          default:
            break;
        }

        // PRESENT or KEY_ONLY: the key decides. Initialization detects a permanent invalidation
        // without consuming an authentication; the read itself uses a prompt-bound CryptoObject.
        SlotKey key = checkSlotKey(KEY_ALIAS, true);
        if (key.permanentlyInvalidated) {
          promise.resolve(STATUS_KEY_PERMANENTLY_INVALIDATED);
          return;
        }
        promise.resolve(
          read.state == CiphertextState.PRESENT ? STATUS_VALID : STATUS_KEY_ONLY
        );
      } catch (Throwable error) {
        rejectKeystoreFailure(promise, "CHECK", error);
      }
    }
  }

  /**
   * Creates the wrapped credential only when no usable one exists. Encryption
   * uses only the public key; every later private-key decrypt still requires a
   * fresh strong biometric authentication.
   */
  @ReactMethod
  public void setEnrollmentBoundCredential(String value, Promise promise) {
    synchronized (credentialStateLock) {
      byte[] credentialBytes = null;
      try {
        if (activeAuthentication != null) {
          promise.reject(
            "E_BIOMETRIC_OPERATION_IN_PROGRESS",
            "Biometric authentication is in progress or still cancelling."
          );
          return;
        }

        // Validate before loading/deleting the existing alias: malformed bridge
        // input must never make an established vault unrecoverable.
        credentialBytes = decodeCanonicalCredential(value);

        SharedPreferences credentialPreferences = preferences();
        StoredCiphertext read = readStoredCiphertext(PREFERENCES_NAME, KEY_ALIAS);
        // Nothing replaced on a read that failed: a later try can read the credential again.
        if (read.state == CiphertextState.READ_ERROR) {
          throw asException(read.error, "Unable to read the biometric credential.");
        }

        // PRESENT with a usable key: never replaced. KEY_ONLY with a usable key: the key is reused,
        // never deleted (an empty read may be a failed load of the preferences file; JS decided
        // before this call that a new credential may be written, biometrics.js). Unknown and
        // transient key failures throw and change nothing.
        boolean eraseSlot = false;
        if (read.state == CiphertextState.MALFORMED) {
          // (b) A non-empty malformed record can never be decrypted.
          eraseSlot = true;
        } else if (
          read.state == CiphertextState.PRESENT ||
          read.state == CiphertextState.KEY_ONLY
        ) {
          SlotKey key = checkSlotKey(KEY_ALIAS, true);
          if (key.permanentlyInvalidated) {
            // (a) The key is gone or permanently invalidated.
            eraseSlot = true;
          } else if (read.state == CiphertextState.PRESENT) {
            promise.reject(
              "E_BIOMETRIC_ENROLLMENT_KEY_ALREADY_EXISTS",
              "An enrollment-bound biometric credential already exists."
            );
            return;
          } else {
            credentialGeneration++;
            clearAuthorizedCredentialLocked();
            writeCredentialCiphertext(credentialPreferences, credentialBytes, false);
            promise.resolve(true);
            return;
          }
        }
        // ABSENT_NO_KEY: nothing stored, nothing to erase.

        if (eraseSlot) {
          // Remove the ciphertext first; if persistence fails, leave the old alias untouched and
          // fail closed.
          if (!credentialPreferences.edit().remove(CREDENTIAL_CIPHERTEXT).commit()) {
            throw new IllegalStateException(
              "Unable to clear an invalid biometric credential ciphertext."
            );
          }
          KeyStore keyStore = loadKeyStore();
          if (keyStore.containsAlias(KEY_ALIAS)) keyStore.deleteEntry(KEY_ALIAS);
        }
        credentialGeneration++;
        clearAuthorizedCredentialLocked();

        KeyGenParameterSpec.Builder builder = new KeyGenParameterSpec.Builder(
          KEY_ALIAS,
          KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT
        )
          .setKeySize(RSA_KEY_SIZE_BITS)
          .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_RSA_OAEP)
          .setDigests(KeyProperties.DIGEST_SHA256)
          .setUserAuthenticationRequired(true)
          .setInvalidatedByBiometricEnrollment(true);

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.VANILLA_ICE_CREAM) {
          Api35Impl.authorizeSha1Mgf1(builder);
        }

        // Device credentials are deliberately excluded. Per-use authentication
        // is required for enrollment invalidation on Android 7-10 as well.
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
          builder.setUserAuthenticationParameters(
            0,
            KeyProperties.AUTH_BIOMETRIC_STRONG
          );
        } else {
          builder.setUserAuthenticationValidityDurationSeconds(-1);
        }

        KeyPairGenerator generator = KeyPairGenerator.getInstance(
          KeyProperties.KEY_ALGORITHM_RSA,
          ANDROID_KEYSTORE
        );
        generator.initialize(builder.build());
        generator.generateKeyPair();

        writeCredentialCiphertext(credentialPreferences, credentialBytes, true);
        promise.resolve(true);
      } catch (Throwable error) {
        rejectKeystoreFailure(promise, "CREATE", error);
      } finally {
        if (credentialBytes != null) {
          Arrays.fill(credentialBytes, (byte) 0);
        }
      }
    }
  }

  private boolean isPendingAuthenticationActive(
    PendingAuthentication pending
  ) {
    synchronized (credentialStateLock) {
      return
        activeAuthentication == pending &&
        !pending.clientSettled.get() &&
        !pending.terminalCallbackReceived.get();
    }
  }

  private void stopAuthenticationWatchdog(PendingAuthentication pending) {
    final Runnable timeoutRunnable;
    synchronized (credentialStateLock) {
      timeoutRunnable = pending.timeoutRunnable;
      pending.timeoutRunnable = null;
    }
    if (timeoutRunnable != null) {
      mainHandler.removeCallbacks(timeoutRunnable);
    }
  }

  /**
   * Releases references only after AndroidX has delivered its terminal callback,
   * or when authentication was proven never to have been launched.
   */
  private void cleanupFinishedAuthentication(PendingAuthentication pending) {
    stopAuthenticationWatchdog(pending);
    Executor executor = ContextCompat.getMainExecutor(reactContext);
    executor.execute(() -> {
      final LifecycleEventObserver observer;
      synchronized (credentialStateLock) {
        observer = pending.lifecycleObserver;
        pending.lifecycleObserver = null;
        pending.prompt = null;
        pending.expectedCipher = null;
      }
      if (observer != null) {
        pending.activity.getLifecycle().removeObserver(observer);
      }
    });
  }

  /**
   * Requests cancellation without releasing the Activity-wide AndroidX slot.
   * Biometric 1.1.0 does not clear its retained prompt/awaiting state until a
   * terminal callback, so allowing a replacement earlier can misattribute the
   * old result to the replacement callback.
   */
  private void requestPromptCancellation(PendingAuthentication pending) {
    stopAuthenticationWatchdog(pending);
    Executor executor = ContextCompat.getMainExecutor(reactContext);
    executor.execute(() -> {
      final BiometricPrompt prompt;
      synchronized (credentialStateLock) {
        if (
          pending.terminalCallbackReceived.get() ||
          !pending.promptLaunchAttempted ||
          pending.cancellationRequested
        ) {
          return;
        }
        pending.cancellationRequested = true;
        prompt = pending.prompt;
      }

      if (prompt != null) {
        try {
          prompt.cancelAuthentication();
        } catch (Throwable ignored) {
          // Fail closed: without a terminal callback this module retains the
          // prompt slot, rather than letting a new request inherit stale state.
        }
      }
    });
  }

  private void rejectPendingAuthentication(
    PendingAuthentication pending,
    String code,
    String message,
    Throwable error,
    boolean cancelPrompt
  ) {
    boolean didSettle = false;
    boolean waitForTerminalCallback = false;
    synchronized (credentialStateLock) {
      if (pending.clientSettled.compareAndSet(false, true)) {
        if (error == null) pending.promise.reject(code, message);
        else pending.promise.reject(code, message, error);
        didSettle = true;

        waitForTerminalCallback = pending.promptLaunchAttempted;
        if (!waitForTerminalCallback) {
          pending.terminalCallbackReceived.set(true);
          if (activeAuthentication == pending) activeAuthentication = null;
        }
      }
    }
    if (!didSettle) return;

    if (waitForTerminalCallback) {
      stopAuthenticationWatchdog(pending);
      if (cancelPrompt) requestPromptCancellation(pending);
    } else {
      cleanupFinishedAuthentication(pending);
    }
  }

  private void handleAuthenticationError(
    PendingAuthentication pending,
    int errorCode,
    @NonNull CharSequence errorString
  ) {
    String code;
    if (
      errorCode == BiometricPrompt.ERROR_NEGATIVE_BUTTON ||
      errorCode == BiometricPrompt.ERROR_USER_CANCELED ||
      errorCode == BiometricPrompt.ERROR_CANCELED
    ) {
      code = "E_BIOMETRIC_AUTH_CANCELLED";
    } else if (errorCode == BiometricPrompt.ERROR_LOCKOUT_PERMANENT) {
      // A permanent lockout requires device-credential recovery; an immediate
      // biometric retry cannot clear it. The encrypted vault remains untouched.
      code = "E_BIOMETRIC_AUTH_PERMANENT_LOCKOUT";
    } else if (
      errorCode == BiometricPrompt.ERROR_HW_UNAVAILABLE ||
      errorCode == BiometricPrompt.ERROR_UNABLE_TO_PROCESS ||
      errorCode == BiometricPrompt.ERROR_TIMEOUT ||
      errorCode == BiometricPrompt.ERROR_LOCKOUT
    ) {
      code = "E_BIOMETRIC_AUTH_RETRYABLE";
    } else {
      code = "E_BIOMETRIC_AUTH_FAILED";
    }

    boolean didReceiveTerminalCallback = false;
    synchronized (credentialStateLock) {
      if (pending.terminalCallbackReceived.compareAndSet(false, true)) {
        didReceiveTerminalCallback = true;
        if (pending.clientSettled.compareAndSet(false, true)) {
          pending.promise.reject(code, errorString.toString());
        }
        if (activeAuthentication == pending) activeAuthentication = null;
      }
    }
    if (didReceiveTerminalCallback) cleanupFinishedAuthentication(pending);
  }

  /**
   * Final Activity destruction is a safe non-callback terminal boundary. A
   * configuration change is not: AndroidX retains its prompt/ViewModel across
   * recreation, so keep draining until its terminal callback arrives.
   */
  private void handleAuthenticationActivityDestroyed(
    PendingAuthentication pending
  ) {
    if (pending.activity.isChangingConfigurations()) {
      rejectPendingAuthentication(
        pending,
        "E_BIOMETRIC_ACTIVITY_UNAVAILABLE",
        "Biometric authentication was cancelled while the wallet screen changed.",
        null,
        true
      );
      return;
    }

    final BiometricPrompt prompt;
    boolean didTerminate = false;
    synchronized (credentialStateLock) {
      if (pending.terminalCallbackReceived.compareAndSet(false, true)) {
        didTerminate = true;
        if (pending.clientSettled.compareAndSet(false, true)) {
          pending.promise.reject(
            "E_BIOMETRIC_ACTIVITY_UNAVAILABLE",
            "The wallet screen closed during biometric authentication."
          );
        }
        prompt = pending.prompt;
        if (activeAuthentication == pending) activeAuthentication = null;
      } else {
        prompt = null;
      }
    }

    if (!didTerminate) return;
    if (prompt != null) {
      try {
        prompt.cancelAuthentication();
      } catch (Throwable ignored) {}
    }
    cleanupFinishedAuthentication(pending);
  }

  /**
   * AndroidX Biometric 1.1.0 cancels its hidden fragment automatically from
   * onStop() only on API levels below 29. Settle the bridge caller when the
   * wallet is backgrounded on every supported API, but retain this module's
   * prompt slot until AndroidX delivers a terminal callback (or ON_DESTROY
   * supplies the safe terminal boundary above).
   */
  private void handleAuthenticationActivityStopped(
    PendingAuthentication pending
  ) {
    rejectPendingAuthentication(
      pending,
      "E_BIOMETRIC_ACTIVITY_UNAVAILABLE",
      "Biometric authentication was cancelled because the wallet left the foreground.",
      null,
      true
    );
  }

  private void handleAuthenticationSuccess(
    PendingAuthentication pending,
    @NonNull BiometricPrompt.AuthenticationResult result
  ) {
    boolean didReceiveTerminalCallback = false;
    try {
      synchronized (credentialStateLock) {
        if (!pending.terminalCallbackReceived.compareAndSet(false, true)) return;
        didReceiveTerminalCallback = true;
        try {
          // A locally cancelled/timed-out operation may still race with a success.
          // It drains the AndroidX slot but must never resolve its caller.
          if (!pending.clientSettled.compareAndSet(false, true)) return;

          BiometricPrompt.CryptoObject cryptoObject = result.getCryptoObject();
          Cipher authenticatedCipher =
            cryptoObject == null ? null : cryptoObject.getCipher();
          if (
            authenticatedCipher == null ||
            authenticatedCipher != pending.expectedCipher
          ) {
            pending.promise.reject(
              "E_BIOMETRIC_AUTH_OPERATION_MISMATCH",
              "Biometric authentication returned a different cryptographic operation."
            );
            return;
          }

          // Removal or replacement linearizes by changing this generation under
          // the same lock. Once either reports success, this path can no longer
          // resolve a credential from an earlier CryptoObject operation.
          if (pending.generation != credentialGeneration) {
            pending.promise.reject(
              "E_BIOMETRIC_CREDENTIAL_REMOVED",
              "The biometric credential was removed during authentication."
            );
            return;
          }

          // The reread through the one helper. Nothing read (KEY_ONLY, READ_ERROR, no key) is the
          // retryable READ error, so no caller clears the vault or the key. Only a real, non-empty,
          // different ciphertext is "changed" (retryable too); only MALFORMED is the dedicated code.
          StoredCiphertext current = readStoredCiphertext(
            pending.preferencesName,
            pending.keyAlias
          );
          switch (current.state) {
            case PRESENT:
              break;
            case MALFORMED:
              pending.promise.reject(
                pending.invalidatedCode,
                "The stored credential ciphertext is malformed.",
                current.error
              );
              return;
            default:
              rejectKeystoreFailure(
                pending.promise,
                "READ",
                current.error != null
                  ? current.error
                  : new IllegalStateException(
                    "No credential ciphertext was read after authentication."
                  )
              );
              return;
          }
          if (!pending.encodedCiphertext.equals(current.encoded)) {
            pending.promise.reject(
              pending.changedCode,
              "The enrollment-bound biometric credential changed during authentication."
            );
            return;
          }

          byte[] decrypted = authenticatedCipher.doFinal(
            decodeCanonicalCiphertext(pending.encodedCiphertext)
          );
          try {
            if (decrypted.length != pending.credentialLength) {
              throw new InvalidCredentialStateException(
                "Decrypted biometric credential has an invalid length."
              );
            }
            if (pending.holdHandle != null) {
              holdAuthorizedCredentialLocked(
                pending.holdHandle,
                decrypted,
                pending.encodedCiphertext
              );
              pending.promise.resolve(pending.holdHandle);
              return;
            }
            String credential = Base64.encodeToString(
              decrypted,
              Base64.NO_WRAP
            );
            pending.promise.resolve(credential);
          } finally {
            Arrays.fill(decrypted, (byte) 0);
          }
        } catch (Throwable error) {
          if (wasPermanentlyInvalidated(error)) {
            pending.promise.reject(
              pending.invalidatedCode,
              "The key of this credential was permanently invalidated.",
              error
            );
          } else {
            pending.promise.reject(
              "E_BIOMETRIC_CREDENTIAL_DECRYPT",
              "Unable to decrypt the biometric credential.",
              error
            );
          }
        } finally {
          if (activeAuthentication == pending) activeAuthentication = null;
        }
      }
    } finally {
      if (didReceiveTerminalCallback) cleanupFinishedAuthentication(pending);
    }
  }

  private void startBiometricAuthentication(
    PendingAuthentication pending,
    BiometricPrompt.PromptInfo promptInfo
  ) {
    Executor executor = ContextCompat.getMainExecutor(reactContext);
    pending.activity.runOnUiThread(() -> {
      if (!isPendingAuthenticationActive(pending)) return;

      FragmentManager fragmentManager = pending.activity
        .getSupportFragmentManager();
      if (
        pending.activity.isFinishing() ||
        pending.activity.isDestroyed() ||
        fragmentManager.isDestroyed() ||
        fragmentManager.isStateSaved() ||
        !pending.activity
          .getLifecycle()
          .getCurrentState()
          .isAtLeast(Lifecycle.State.RESUMED)
      ) {
        rejectPendingAuthentication(
          pending,
          "E_BIOMETRIC_ACTIVITY_UNAVAILABLE",
          "Biometric authentication requires an active wallet screen.",
          null,
          false
        );
        return;
      }

      BiometricPrompt.AuthenticationCallback callback =
        new BiometricPrompt.AuthenticationCallback() {
          @Override
          public void onAuthenticationError(
            int errorCode,
            @NonNull CharSequence errorString
          ) {
            handleAuthenticationError(pending, errorCode, errorString);
          }

          @Override
          public void onAuthenticationSucceeded(
            @NonNull BiometricPrompt.AuthenticationResult result
          ) {
            handleAuthenticationSuccess(pending, result);
          }
        };

      final LifecycleEventObserver observer = (source, event) -> {
        if (event == Lifecycle.Event.ON_STOP) {
          handleAuthenticationActivityStopped(pending);
        } else if (event == Lifecycle.Event.ON_DESTROY) {
          handleAuthenticationActivityDestroyed(pending);
        }
      };
      BiometricPrompt createdPrompt = null;
      Throwable startError = null;
      synchronized (credentialStateLock) {
        if (
          activeAuthentication != pending ||
          pending.clientSettled.get() ||
          pending.terminalCallbackReceived.get() ||
          fragmentManager.isDestroyed() ||
          fragmentManager.isStateSaved() ||
          !pending.activity
            .getLifecycle()
            .getCurrentState()
            .isAtLeast(Lifecycle.State.RESUMED)
        ) {
          // The operation was settled before any AndroidX launch; no drain is
          // needed and rejectPendingAuthentication will release the slot.
          startError = new IllegalStateException(
            "Biometric Activity became unavailable before prompt construction."
          );
        } else {
          try {
            createdPrompt = new BiometricPrompt(
              pending.activity,
              executor,
              callback
            );
            pending.activity.getLifecycle().addObserver(observer);
            pending.prompt = createdPrompt;
            pending.lifecycleObserver = observer;

            // This call and the final state-saved check execute in one main-loop
            // turn. AndroidX 1.1.0 otherwise logs and returns without a callback
            // when called after onSaveInstanceState().
            pending.promptLaunchAttempted = true;
            createdPrompt.authenticate(
              promptInfo,
              new BiometricPrompt.CryptoObject(pending.expectedCipher)
            );
            // Some implementations may deliver a terminal callback before
            // authenticate() returns. Do not resurrect its cleaned references or
            // leave an orphan watchdog after that synchronous completion.
            if (
              activeAuthentication == pending &&
              !pending.clientSettled.get() &&
              !pending.terminalCallbackReceived.get()
            ) {
              Runnable timeoutRunnable = () -> rejectPendingAuthentication(
                pending,
                "E_BIOMETRIC_AUTH_TIMEOUT",
                "Biometric authentication did not complete in time.",
                null,
                true
              );
              pending.timeoutRunnable = timeoutRunnable;
              if (
                !mainHandler.postDelayed(
                  timeoutRunnable,
                  AUTHENTICATION_WATCHDOG_MS
                )
              ) {
                pending.timeoutRunnable = null;
                throw new IllegalStateException(
                  "Unable to schedule biometric authentication watchdog."
                );
              }
            }
          } catch (Throwable error) {
            startError = error;
          }
        }
      }

      if (startError != null) {
        rejectPendingAuthentication(
          pending,
          "E_BIOMETRIC_PROMPT_START",
          "Unable to start biometric authentication.",
          startError,
          true
        );
      }
    });
  }

  /**
   * Reveals the wrapped credential only through the exact Cipher operation
   * authenticated by this prompt; there is no time-based authentication reuse.
   */
  @ReactMethod
  public void getEnrollmentBoundCredential(String title, Promise promise) {
    readVaultCredential(title, null, null, promise);
  }

  /**
   * The onboarding "Turn on" prompt (one prompt, Max 2026-12-16): the same CryptoObject-bound read of
   * the vault credential as getEnrollmentBoundCredential, but the credential stays in this module.
   * Resolves an opaque handle; takeAuthorizedEnrollmentBoundCredential gives the credential once.
   * The vault key must exist (JS creates it first when there is none); it is never made here.
   */
  @ReactMethod
  public void authorizeEnrollmentBoundCredential(
    String title,
    String subtitle,
    Promise promise
  ) {
    synchronized (credentialStateLock) {
      clearAuthorizedCredentialLocked();
    }
    readVaultCredential(
      title,
      subtitle,
      java.util.UUID.randomUUID().toString(),
      promise
    );
  }

  /**
   * Gives the held credential once and wipes it. Rejects E_BIOMETRIC_AUTHORIZATION_INVALID when the
   * handle is not the held one, is too old, or the vault key or its ciphertext changed since the
   * prompt (the caller then asks with a new prompt). Never prompts.
   */
  @ReactMethod
  public void takeAuthorizedEnrollmentBoundCredential(
    String handle,
    Promise promise
  ) {
    synchronized (credentialStateLock) {
      try {
        if (
          handle == null ||
          authorizedHandle == null ||
          authorizedCredential == null ||
          !authorizedHandle.equals(handle)
        ) {
          promise.reject(
            "E_BIOMETRIC_AUTHORIZATION_INVALID",
            "No authorized biometric credential is held for this handle."
          );
          return;
        }
        if (
          android.os.SystemClock.elapsedRealtime() - authorizedAt >
          AUTHORIZED_CREDENTIAL_TTL_MS
        ) {
          promise.reject(
            "E_BIOMETRIC_AUTHORIZATION_INVALID",
            "The authorized biometric credential expired."
          );
          return;
        }
        // Through the one helper. Nothing read is the retryable READ error (JS then asks with a new
        // prompt); every other refusal is AUTHORIZATION_INVALID. Take never erases (JS reads any
        // refusal as "ask again").
        StoredCiphertext current = readStoredCiphertext(PREFERENCES_NAME, KEY_ALIAS);
        if (
          current.state == CiphertextState.READ_ERROR ||
          current.state == CiphertextState.KEY_ONLY
        ) {
          rejectKeystoreFailure(
            promise,
            "READ",
            current.error != null
              ? current.error
              : new IllegalStateException(
                "No biometric credential ciphertext was read after authorization."
              )
          );
          return;
        }
        if (
          current.state != CiphertextState.PRESENT ||
          !authorizedCiphertext.equals(current.encoded)
        ) {
          promise.reject(
            "E_BIOMETRIC_AUTHORIZATION_INVALID",
            "The biometric credential changed after authorization."
          );
          return;
        }
        // The held bytes would encrypt a vault that a later read can no longer open when the key was
        // invalidated (a new fingerprint) or removed since the prompt.
        SlotKey key = checkSlotKey(KEY_ALIAS, true);
        if (key.permanentlyInvalidated) {
          promise.reject(
            "E_BIOMETRIC_AUTHORIZATION_INVALID",
            "The biometric credential key is gone or permanently invalidated."
          );
          return;
        }
        promise.resolve(
          Base64.encodeToString(authorizedCredential, Base64.NO_WRAP)
        );
      } catch (Throwable error) {
        promise.reject(
          "E_BIOMETRIC_AUTHORIZATION_INVALID",
          "Unable to check the authorized biometric credential.",
          error
        );
      } finally {
        // One use, also after a refusal.
        clearAuthorizedCredentialLocked();
      }
    }
  }

  /** Wipes the held credential. handle null: whatever is held. Never fails. */
  @ReactMethod
  public void releaseAuthorizedEnrollmentBoundCredential(
    String handle,
    Promise promise
  ) {
    synchronized (credentialStateLock) {
      if (handle == null || handle.equals(authorizedHandle)) {
        clearAuthorizedCredentialLocked();
      }
    }
    promise.resolve(true);
  }

  private void holdAuthorizedCredentialLocked(
    String handle,
    byte[] credential,
    String ciphertext
  ) {
    clearAuthorizedCredentialLocked();
    authorizedHandle = handle;
    authorizedCredential = Arrays.copyOf(credential, credential.length);
    authorizedCiphertext = ciphertext;
    authorizedAt = android.os.SystemClock.elapsedRealtime();
    final String expiringHandle = handle;
    final Runnable expiry = new Runnable() {
      @Override
      public void run() {
        synchronized (credentialStateLock) {
          if (
            authorizedExpiryRunnable == this &&
            expiringHandle.equals(authorizedHandle)
          ) {
            clearAuthorizedCredentialLocked();
          }
        }
      }
    };
    authorizedExpiryRunnable = expiry;
    // Uptime stops in deep sleep: the elapsed-time check at take still refuses an older handle.
    mainHandler.postDelayed(expiry, AUTHORIZED_CREDENTIAL_TTL_MS);
  }

  private void clearAuthorizedCredentialLocked() {
    if (authorizedExpiryRunnable != null) {
      mainHandler.removeCallbacks(authorizedExpiryRunnable);
      authorizedExpiryRunnable = null;
    }
    if (authorizedCredential != null) {
      Arrays.fill(authorizedCredential, (byte) 0);
    }
    authorizedCredential = null;
    authorizedHandle = null;
    authorizedCiphertext = null;
    authorizedAt = 0;
  }

  private void readVaultCredential(
    String title,
    String subtitle,
    String holdHandle,
    Promise promise
  ) {
    Activity currentActivity = getCurrentActivity();
    if (!(currentActivity instanceof FragmentActivity)) {
      promise.reject(
        "E_BIOMETRIC_ACTIVITY_UNAVAILABLE",
        "Biometric authentication requires an active wallet screen."
      );
      return;
    }

    FragmentActivity activity = (FragmentActivity) currentActivity;
    final Cipher decryptCipher;
    final PendingAuthentication pending;
    synchronized (credentialStateLock) {
      if (activeAuthentication != null) {
        promise.reject(
          "E_BIOMETRIC_AUTH_IN_PROGRESS",
          "Another biometric authentication is in progress or still cancelling."
        );
        return;
      }

      // Before the prompt, through the one helper. Nothing read with the key present (KEY_ONLY,
      // READ_ERROR) is the retryable READ error, so no caller clears the vault. The dedicated code
      // only for (a) no key / a permanently invalidated key or (b) a malformed ciphertext.
      final StoredCiphertext read = readStoredCiphertext(PREFERENCES_NAME, KEY_ALIAS);
      switch (read.state) {
        case PRESENT:
          break;
        case MALFORMED:
          promise.reject(
            E_VAULT_KEY_PERMANENTLY_INVALIDATED,
            "The stored credential ciphertext is malformed.",
            read.error
          );
          return;
        case ABSENT_NO_KEY:
          promise.reject(
            E_VAULT_KEY_PERMANENTLY_INVALIDATED,
            "No credential key is stored."
          );
          return;
        default:
          rejectKeystoreFailure(
            promise,
            "READ",
            read.error != null
              ? read.error
              : new IllegalStateException("No credential ciphertext was read.")
          );
          return;
      }
      final String encoded = read.encoded;

      final SlotKey key;
      try {
        key = checkSlotKey(KEY_ALIAS, false);
      } catch (Throwable error) {
        rejectKeystoreFailure(promise, "READ", error);
        return;
      }
      if (key.permanentlyInvalidated) {
        promise.reject(
          E_VAULT_KEY_PERMANENTLY_INVALIDATED,
          "The credential key is gone or permanently invalidated.",
          key.error
        );
        return;
      }
      decryptCipher = key.cipher;

      pending = new PendingAuthentication(
        activity,
        promise,
        encoded,
        credentialGeneration,
        decryptCipher
      );
      pending.holdHandle = holdHandle;
      activeAuthentication = pending;
    }

    final BiometricPrompt.PromptInfo promptInfo;
    try {
      BiometricPrompt.PromptInfo.Builder builder =
        new BiometricPrompt.PromptInfo.Builder();
      if (subtitle != null && subtitle.trim().length() > 0) {
        builder.setSubtitle(subtitle);
      }
      promptInfo = builder
        .setTitle(
          title == null || title.trim().length() == 0
            ? "Authenticate wallet"
            : title
        )
        .setNegativeButtonText("Cancel")
        .setAllowedAuthenticators(
          BiometricManager.Authenticators.BIOMETRIC_STRONG
        )
        .setConfirmationRequired(true)
        .build();
      startBiometricAuthentication(pending, promptInfo);
    } catch (Throwable error) {
      rejectPendingAuthentication(
        pending,
        "E_BIOMETRIC_PROMPT_START",
        "Unable to start biometric authentication.",
        error,
        true
      );
    }
  }

  // ---- "Lock your wallet" (option B): the device lock slot ----

  private boolean isDeviceSecure() {
    KeyguardManager keyguard = (KeyguardManager) reactContext.getSystemService(
      Context.KEYGUARD_SERVICE
    );
    return keyguard != null && keyguard.isDeviceSecure();
  }

  private static final int DEVICE_LOCK_AUTHENTICATORS =
    BiometricManager.Authenticators.BIOMETRIC_STRONG |
    BiometricManager.Authenticators.DEVICE_CREDENTIAL;

  /**
   * {supported, reason, biometricStrong}. B needs API 30 (one prompt for a strong biometric or the
   * screen lock, bound to a CryptoObject) and a secure lock screen.
   */
  @ReactMethod
  public void getDeviceLockSupport(Promise promise) {
    try {
      WritableMap result = Arguments.createMap();
      String reason = null;
      boolean strong = false;
      if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) {
        reason = "os-version";
      } else if (!isDeviceSecure()) {
        reason = "no-lock";
      } else {
        BiometricManager manager = BiometricManager.from(reactContext);
        if (
          manager.canAuthenticate(DEVICE_LOCK_AUTHENTICATORS) !=
          BiometricManager.BIOMETRIC_SUCCESS
        ) {
          reason = "unavailable";
        } else {
          strong =
            manager.canAuthenticate(
              BiometricManager.Authenticators.BIOMETRIC_STRONG
            ) ==
            BiometricManager.BIOMETRIC_SUCCESS;
        }
      }
      result.putBoolean("supported", reason == null);
      if (reason == null) result.putNull("reason");
      else result.putString("reason", reason);
      result.putBoolean("biometricStrong", strong);
      promise.resolve(result);
    } catch (Throwable error) {
      promise.reject(
        "E_DEVICE_LOCK_UNSUPPORTED",
        "Unable to check the device lock.",
        error
      );
    }
  }

  /**
   * VALID, MISSING (no key alias, no ciphertext), KEY_ONLY (the key, no ciphertext read: may be a
   * failed read, never "missing"), KEY_PERMANENTLY_INVALIDATED (the key is gone or permanently
   * invalidated, e.g. the screen lock was turned off, or the ciphertext is malformed), or NO_LOCK
   * (the key looks usable but no secure lock screen is set). A failed read rejects (retryable).
   * Never prompts.
   */
  @ReactMethod
  public void getDeviceLockSecretStatus(Promise promise) {
    synchronized (credentialStateLock) {
      try {
        StoredCiphertext read = readStoredCiphertext(
          DEVICE_LOCK_PREFERENCES_NAME,
          DEVICE_LOCK_KEY_ALIAS
        );
        switch (read.state) {
          case READ_ERROR:
            throw asException(read.error, "Unable to read the device lock secret.");
          case MALFORMED:
            promise.resolve(STATUS_KEY_PERMANENTLY_INVALIDATED);
            return;
          case ABSENT_NO_KEY:
            promise.resolve(STATUS_MISSING);
            return;
          default:
            break;
        }
        SlotKey key = checkSlotKey(DEVICE_LOCK_KEY_ALIAS, true);
        if (key.permanentlyInvalidated) {
          promise.resolve(STATUS_KEY_PERMANENTLY_INVALIDATED);
          return;
        }
        if (read.state == CiphertextState.KEY_ONLY) {
          promise.resolve(STATUS_KEY_ONLY);
          return;
        }
        promise.resolve(isDeviceSecure() ? STATUS_VALID : "NO_LOCK");
      } catch (Throwable error) {
        rejectKeystoreFailure(promise, "CHECK", error);
      }
    }
  }

  /**
   * Stores the wallet secret (32 bytes, canonical Base64) under a new key. Replaces an earlier one:
   * the caller (onboarding) only writes when no wallet on this phone uses the earlier secret.
   */
  @ReactMethod
  public void setDeviceLockSecret(String value, Promise promise) {
    synchronized (credentialStateLock) {
      byte[] secretBytes = null;
      try {
        if (activeAuthentication != null) {
          promise.reject(
            "E_BIOMETRIC_OPERATION_IN_PROGRESS",
            "Biometric authentication is in progress or still cancelling."
          );
          return;
        }
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) {
          promise.reject(
            "E_DEVICE_LOCK_UNSUPPORTED",
            "The device lock needs Android 11 or later."
          );
          return;
        }
        if (!isDeviceSecure()) {
          promise.reject(
            "E_DEVICE_LOCK_NO_LOCK",
            "This phone has no screen lock."
          );
          return;
        }
        secretBytes = decodeCanonicalCredential(
          value,
          DEVICE_LOCK_SECRET_BYTE_LENGTH,
          DEVICE_LOCK_SECRET_BASE64_LENGTH
        );

        // Nothing replaced on a read that failed: the earlier secret may still open a wallet. Any
        // other state is replaced as the caller decided (deviceLockProbe.js secretReplaceable: no
        // wallet on this phone uses the earlier secret, or it is gone for good).
        StoredCiphertext read = readStoredCiphertext(
          DEVICE_LOCK_PREFERENCES_NAME,
          DEVICE_LOCK_KEY_ALIAS
        );
        if (read.state == CiphertextState.READ_ERROR) {
          throw asException(read.error, "Unable to read the device lock secret.");
        }
        KeyStore keyStore = loadKeyStore();
        SharedPreferences secretPreferences = preferences(
          DEVICE_LOCK_PREFERENCES_NAME
        );
        if (
          read.state != CiphertextState.ABSENT_NO_KEY &&
          !secretPreferences.edit().remove(CREDENTIAL_CIPHERTEXT).commit()
        ) {
          throw new IllegalStateException(
            "Unable to clear the earlier device lock ciphertext."
          );
        }
        if (keyStore.containsAlias(DEVICE_LOCK_KEY_ALIAS)) {
          keyStore.deleteEntry(DEVICE_LOCK_KEY_ALIAS);
        }
        credentialGeneration++;

        KeyGenParameterSpec.Builder builder = new KeyGenParameterSpec.Builder(
          DEVICE_LOCK_KEY_ALIAS,
          KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT
        )
          .setKeySize(RSA_KEY_SIZE_BITS)
          .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_RSA_OAEP)
          .setDigests(KeyProperties.DIGEST_SHA256)
          .setUserAuthenticationRequired(true)
          // A new fingerprint must not destroy the wallet secret (the spec of option B).
          .setInvalidatedByBiometricEnrollment(false);
        Api30Impl.requireStrongBiometricOrCredentialPerUse(builder);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.VANILLA_ICE_CREAM) {
          Api35Impl.authorizeSha1Mgf1(builder);
        }

        KeyPairGenerator generator = KeyPairGenerator.getInstance(
          KeyProperties.KEY_ALGORITHM_RSA,
          ANDROID_KEYSTORE
        );
        generator.initialize(builder.build());
        generator.generateKeyPair();

        PublicKey publicKey = loadKeyStore()
          .getCertificate(DEVICE_LOCK_KEY_ALIAS)
          .getPublicKey();
        byte[] encrypted = initializeOaepCipher(
          Cipher.ENCRYPT_MODE,
          publicKey
        ).doFinal(secretBytes);
        String encoded = Base64.encodeToString(encrypted, Base64.NO_WRAP);
        if (
          !secretPreferences
            .edit()
            .putString(CREDENTIAL_CIPHERTEXT, encoded)
            .commit()
        ) {
          try {
            loadKeyStore().deleteEntry(DEVICE_LOCK_KEY_ALIAS);
          } catch (Throwable ignored) {}
          throw new IllegalStateException(
            "Unable to persist the device lock ciphertext."
          );
        }
        promise.resolve(true);
      } catch (Throwable error) {
        rejectKeystoreFailure(promise, "CREATE", error);
      } finally {
        if (secretBytes != null) Arrays.fill(secretBytes, (byte) 0);
      }
    }
  }

  /**
   * Reveals the wallet secret only through the Cipher operation that this prompt (strong biometric
   * or the screen lock, "Use PIN") authenticated.
   */
  @ReactMethod
  public void getDeviceLockSecret(String title, Promise promise) {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) {
      promise.reject(
        "E_DEVICE_LOCK_UNSUPPORTED",
        "The device lock needs Android 11 or later."
      );
      return;
    }
    Activity currentActivity = getCurrentActivity();
    if (!(currentActivity instanceof FragmentActivity)) {
      promise.reject(
        "E_BIOMETRIC_ACTIVITY_UNAVAILABLE",
        "Biometric authentication requires an active wallet screen."
      );
      return;
    }

    FragmentActivity activity = (FragmentActivity) currentActivity;
    final PendingAuthentication pending;
    synchronized (credentialStateLock) {
      if (activeAuthentication != null) {
        promise.reject(
          "E_BIOMETRIC_AUTH_IN_PROGRESS",
          "Another biometric authentication is in progress or still cancelling."
        );
        return;
      }

      final Cipher decryptCipher;
      // Before the prompt, through the one helper. Nothing read with the key present (KEY_ONLY,
      // READ_ERROR) is the retryable READ error, so no caller clears the vault. The dedicated code
      // only for (a) no key / a permanently invalidated key or (b) a malformed ciphertext.
      final StoredCiphertext read = readStoredCiphertext(DEVICE_LOCK_PREFERENCES_NAME, DEVICE_LOCK_KEY_ALIAS);
      switch (read.state) {
        case PRESENT:
          break;
        case MALFORMED:
          promise.reject(
            E_DEVICE_LOCK_KEY_PERMANENTLY_INVALIDATED,
            "The stored credential ciphertext is malformed.",
            read.error
          );
          return;
        case ABSENT_NO_KEY:
          promise.reject(
            E_DEVICE_LOCK_KEY_PERMANENTLY_INVALIDATED,
            "No credential key is stored."
          );
          return;
        default:
          rejectKeystoreFailure(
            promise,
            "READ",
            read.error != null
              ? read.error
              : new IllegalStateException("No credential ciphertext was read.")
          );
          return;
      }
      final String encoded = read.encoded;

      final SlotKey key;
      try {
        key = checkSlotKey(DEVICE_LOCK_KEY_ALIAS, false);
      } catch (Throwable error) {
        rejectKeystoreFailure(promise, "READ", error);
        return;
      }
      if (key.permanentlyInvalidated) {
        promise.reject(
          E_DEVICE_LOCK_KEY_PERMANENTLY_INVALIDATED,
          "The credential key is gone or permanently invalidated.",
          key.error
        );
        return;
      }
      decryptCipher = key.cipher;
      if (!isDeviceSecure()) {
        promise.reject("E_DEVICE_LOCK_NO_LOCK", "This phone has no screen lock.");
        return;
      }

      pending = new PendingAuthentication(
        activity,
        promise,
        encoded,
        credentialGeneration,
        decryptCipher
      );
      pending.preferencesName = DEVICE_LOCK_PREFERENCES_NAME;
      pending.keyAlias = DEVICE_LOCK_KEY_ALIAS;
      pending.credentialLength = DEVICE_LOCK_SECRET_BYTE_LENGTH;
      pending.changedCode = "E_DEVICE_LOCK_CHANGED";
      pending.invalidatedCode = E_DEVICE_LOCK_KEY_PERMANENTLY_INVALIDATED;
      activeAuthentication = pending;
    }

    final BiometricPrompt.PromptInfo promptInfo;
    try {
      // With DEVICE_CREDENTIAL the system shows its own "Use PIN" and allows no negative button.
      promptInfo = new BiometricPrompt.PromptInfo.Builder()
        .setTitle(
          title == null || title.trim().length() == 0
            ? "Unlock Valu Wallet"
            : title
        )
        .setAllowedAuthenticators(DEVICE_LOCK_AUTHENTICATORS)
        .setConfirmationRequired(true)
        .build();
      startBiometricAuthentication(pending, promptInfo);
    } catch (Throwable error) {
      rejectPendingAuthentication(
        pending,
        "E_BIOMETRIC_PROMPT_START",
        "Unable to start biometric authentication.",
        error,
        true
      );
    }
  }

  @ReactMethod
  public void removeDeviceLockSecret(Promise promise) {
    final PendingAuthentication pendingToCancel;
    synchronized (credentialStateLock) {
      credentialGeneration++;
      pendingToCancel =
        activeAuthentication != null &&
        DEVICE_LOCK_PREFERENCES_NAME.equals(activeAuthentication.preferencesName)
          ? activeAuthentication
          : null;
      try {
        KeyStore keyStore = loadKeyStore();
        if (keyStore.containsAlias(DEVICE_LOCK_KEY_ALIAS)) {
          keyStore.deleteEntry(DEVICE_LOCK_KEY_ALIAS);
        }
        if (
          !preferences(DEVICE_LOCK_PREFERENCES_NAME)
            .edit()
            .remove(CREDENTIAL_CIPHERTEXT)
            .commit()
        ) {
          throw new IllegalStateException(
            "Unable to persist removal of the device lock ciphertext."
          );
        }
        promise.resolve(true);
      } catch (Throwable error) {
        rejectKeystoreFailure(promise, "REMOVE", error);
      }
    }
    if (pendingToCancel != null) {
      rejectPendingAuthentication(
        pendingToCancel,
        "E_BIOMETRIC_CREDENTIAL_REMOVED",
        "The device lock secret was removed during authentication.",
        null,
        true
      );
    }
  }

  @Override
  public void invalidate() {
    final PendingAuthentication pendingToCancel;
    synchronized (credentialStateLock) {
      credentialGeneration++;
      pendingToCancel = activeAuthentication;
      clearAuthorizedCredentialLocked();
    }

    if (pendingToCancel != null) {
      rejectPendingAuthentication(
        pendingToCancel,
        "E_BIOMETRIC_MODULE_INVALIDATED",
        "Biometric authentication was cancelled because the wallet session closed.",
        null,
        true
      );
    }
    super.invalidate();
  }

  @ReactMethod
  public void removeEnrollmentBoundCredential(Promise promise) {
    final PendingAuthentication pendingToCancel;
    synchronized (credentialStateLock) {
      credentialGeneration++;
      pendingToCancel = activeAuthentication;
      clearAuthorizedCredentialLocked();

      try {
        deleteKeyAndCredential();
        promise.resolve(true);
      } catch (Throwable error) {
        rejectKeystoreFailure(promise, "REMOVE", error);
      }
    }

    if (pendingToCancel != null) {
      rejectPendingAuthentication(
        pendingToCancel,
        "E_BIOMETRIC_CREDENTIAL_REMOVED",
        "The biometric credential was removed during authentication.",
        null,
        true
      );
    }
  }
}
