const fs = require('fs');
const path = require('path');

const MODULE_PATH = path.resolve(
  __dirname,
  '../../../../android/app/src/main/java/com/valumobile/VerusBiometricEnrollmentModule.java',
);

const methodBody = (source, start, end) => {
  const startIndex = source.indexOf(start);
  const endIndex = source.indexOf(end, startIndex + start.length);
  expect(startIndex).toBeGreaterThanOrEqual(0);
  expect(endIndex).toBeGreaterThan(startIndex);
  return source.slice(startIndex, endIndex);
};

describe('Android biometric prompt security policy', () => {
  const source = fs.readFileSync(MODULE_PATH, 'utf8');

  it('keeps caller settlement separate from the AndroidX terminal callback', () => {
    expect(source).toContain(
      'final AtomicBoolean clientSettled = new AtomicBoolean(false);',
    );
    expect(source).toContain(
      'final AtomicBoolean terminalCallbackReceived = new AtomicBoolean(false);',
    );

    const rejectBody = methodBody(
      source,
      'private void rejectPendingAuthentication(',
      'private void handleAuthenticationError(',
    );
    expect(rejectBody).toContain(
      'waitForTerminalCallback = pending.promptLaunchAttempted;',
    );
    expect(rejectBody).toContain(
      'if (!waitForTerminalCallback) {',
    );
    expect(rejectBody).toContain('requestPromptCancellation(pending);');

    const getBody = methodBody(
      source,
      'public void getEnrollmentBoundCredential(String title, Promise promise)',
      '@Override\n  public void invalidate()',
    );
    expect(getBody).toContain('if (activeAuthentication != null) {');
  });

  it('binds success to the exact launched Cipher before state or storage work', () => {
    const successBody = methodBody(
      source,
      'private void handleAuthenticationSuccess(',
      'private void startBiometricAuthentication(',
    );
    const exactCipherCheck = successBody.indexOf(
      'authenticatedCipher != pending.expectedCipher',
    );
    const generationCheck = successBody.indexOf(
      'pending.generation != credentialGeneration',
    );
    // The ciphertext file of the slot this read opens (Face ID vault or the device lock secret).
    const storageCheck = successBody.indexOf(
      'readCanonicalCiphertext(\n              preferences(pending.preferencesName),\n              true',
    );
    const decrypt = successBody.indexOf('authenticatedCipher.doFinal(');

    expect(exactCipherCheck).toBeGreaterThanOrEqual(0);
    expect(generationCheck).toBeGreaterThan(exactCipherCheck);
    expect(storageCheck).toBeGreaterThan(generationCheck);
    expect(decrypt).toBeGreaterThan(storageCheck);
    expect(successBody).toContain(
      'if (!pending.clientSettled.compareAndSet(false, true)) return;',
    );
  });

  it('allows AndroidX to reuse its retained fragment across prompt sessions', () => {
    const startBody = methodBody(
      source,
      'private void startBiometricAuthentication(',
      'public void getEnrollmentBoundCredential(String title, Promise promise)',
    );
    const constructor = startBody.indexOf('new BiometricPrompt(');
    const authenticate = startBody.indexOf('createdPrompt.authenticate(');
    const terminalRecheck = startBody.indexOf(
      '!pending.terminalCallbackReceived.get()',
      authenticate,
    );
    const watchdogPost = startBody.indexOf(
      'mainHandler.postDelayed(',
      authenticate,
    );

    expect(constructor).toBeGreaterThanOrEqual(0);
    expect(terminalRecheck).toBeGreaterThan(authenticate);
    expect(watchdogPost).toBeGreaterThan(terminalRecheck);
    expect(source).not.toContain('ANDROIDX_BIOMETRIC_FRAGMENT_TAG');
    expect(startBody).not.toContain('findFragmentByTag(');
    expect(source).not.toContain('PRE_NATIVE_SENTINEL_ALIAS');
  });

  it('cancels on background without releasing the prompt slot before terminal', () => {
    const stopBody = methodBody(
      source,
      'private void handleAuthenticationActivityStopped(',
      'private void handleAuthenticationSuccess(',
    );
    expect(stopBody).toContain('rejectPendingAuthentication(');
    expect(stopBody).toContain('true\n    );');

    const observerBody = methodBody(
      source,
      'final LifecycleEventObserver observer = (source, event) -> {',
      'BiometricPrompt createdPrompt = null;',
    );
    expect(observerBody).toContain('Lifecycle.Event.ON_STOP');
    expect(observerBody).toContain(
      'handleAuthenticationActivityStopped(pending);',
    );
    expect(observerBody).toContain('Lifecycle.Event.ON_DESTROY');
    expect(observerBody).toContain(
      'handleAuthenticationActivityDestroyed(pending);',
    );

    const destroyBody = methodBody(
      source,
      'private void handleAuthenticationActivityDestroyed(',
      'private void handleAuthenticationActivityStopped(',
    );
    const configurationGuard = destroyBody.indexOf(
      'pending.activity.isChangingConfigurations()',
    );
    const terminalClaim = destroyBody.indexOf(
      'pending.terminalCallbackReceived.compareAndSet(false, true)',
    );
    expect(configurationGuard).toBeGreaterThanOrEqual(0);
    expect(terminalClaim).toBeGreaterThan(configurationGuard);
    expect(destroyBody).toContain('rejectPendingAuthentication(');
  });

  // "Lock your wallet" (option B): the device lock slot.
  it('device lock slot: own alias and file, strong biometric OR screen lock per use, API 30+, kept on a new fingerprint', () => {
    const setBody = methodBody(
      source,
      'public void setDeviceLockSecret(String value, Promise promise)',
      'public void getDeviceLockSecret(String title, Promise promise)',
    );
    expect(setBody).toContain('Build.VERSION.SDK_INT < Build.VERSION_CODES.R');
    expect(setBody).toContain('.setUserAuthenticationRequired(true)');
    expect(setBody).toContain('.setInvalidatedByBiometricEnrollment(false)');
    expect(setBody).toContain('Api30Impl.requireStrongBiometricOrCredentialPerUse(builder);');
    expect(setBody).toContain('DEVICE_LOCK_KEY_ALIAS');
    expect(setBody).not.toMatch(/\bKEY_ALIAS\b(?!_)/);
    expect(source).toMatch(
      /setUserAuthenticationParameters\(\s*0,\s*KeyProperties\.AUTH_BIOMETRIC_STRONG \|\s*KeyProperties\.AUTH_DEVICE_CREDENTIAL\s*\)/,
    );
    expect(source).toContain('private static final String DEVICE_LOCK_KEY_ALIAS = "Valu_DeviceLockSecretV1";');
    expect(source).toContain('private static final String DEVICE_LOCK_PREFERENCES_NAME = "ValuDeviceLockSecretV1";');
  });

  it('device lock read: one prompt with the Cipher, "Use PIN" from the system, no negative button', () => {
    const getBody = methodBody(
      source,
      'public void getDeviceLockSecret(String title, Promise promise)',
      'public void removeDeviceLockSecret(Promise promise)',
    );
    expect(getBody).toContain('Build.VERSION.SDK_INT < Build.VERSION_CODES.R');
    expect(getBody).toContain('if (activeAuthentication != null) {');
    expect(getBody).toContain('.setAllowedAuthenticators(DEVICE_LOCK_AUTHENTICATORS)');
    expect(getBody).not.toContain('setNegativeButtonText');
    expect(getBody).toContain('pending.preferencesName = DEVICE_LOCK_PREFERENCES_NAME;');
    expect(getBody).toContain('pending.credentialLength = DEVICE_LOCK_SECRET_BYTE_LENGTH;');
    expect(getBody).toContain('startBiometricAuthentication(pending, promptInfo);');
    // The Face ID vault read still allows strong biometrics only.
    const vaultBody = methodBody(
      source,
      'public void getEnrollmentBoundCredential(String title, Promise promise)',
      'private boolean isDeviceSecure()',
    );
    expect(vaultBody).toContain('BiometricManager.Authenticators.BIOMETRIC_STRONG\n        )');
    expect(vaultBody).toContain('.setNegativeButtonText("Cancel")');
  });

  // Use Face ID step (one prompt, Max 2026-12-16): the prompt at the tap holds the credential in the
  // module; JS gets a handle, and the credential once, only while the key and ciphertext are unchanged.
  it('holds the authorized credential natively, one use, bound to the current key and ciphertext', () => {
    const successBody = methodBody(
      source,
      'private void handleAuthenticationSuccess(',
      'private void startBiometricAuthentication(',
    );
    const hold = successBody.indexOf('if (pending.holdHandle != null) {');
    expect(hold).toBeGreaterThan(successBody.indexOf('authenticatedCipher.doFinal('));
    expect(successBody.slice(hold, hold + 400)).toContain('pending.promise.resolve(pending.holdHandle);');

    const takeBody = methodBody(
      source,
      'public void takeAuthorizedEnrollmentBoundCredential(',
      'public void releaseAuthorizedEnrollmentBoundCredential(',
    );
    expect(takeBody).toContain('!authorizedHandle.equals(handle)');
    expect(takeBody).toContain('AUTHORIZED_CREDENTIAL_TTL_MS');
    expect(takeBody).toContain('authorizedCiphertext.equals(currentCiphertext)');
    expect(takeBody).toContain('wasPermanentlyInvalidated(error)');
    expect(takeBody).toContain('clearAuthorizedCredentialLocked();');

    const clearBody = methodBody(
      source,
      'private void clearAuthorizedCredentialLocked() {',
      'private void readVaultCredential(',
    );
    expect(clearBody).toContain('Arrays.fill(authorizedCredential, (byte) 0);');

    // A new key, its removal and the end of the module drop the held credential.
    for (const [start, end] of [
      ['public void setEnrollmentBoundCredential(', 'private boolean isPendingAuthenticationActive('],
      ['public void invalidate()', 'public void removeEnrollmentBoundCredential('],
    ]) {
      expect(methodBody(source, start, end)).toContain('clearAuthorizedCredentialLocked();');
    }
    expect(source.slice(source.indexOf('public void removeEnrollmentBoundCredential('))).toContain(
      'clearAuthorizedCredentialLocked();',
    );
  });

  // Android can load an empty preferences map after an I/O failure: a key with no ciphertext read is
  // KEY_ONLY (JS keeps the vault), the read is the retryable READ error, and a write reuses the key.
  it('a key with no ciphertext read is never treated as a missing key', () => {
    const statusBody = methodBody(
      source,
      'public void getEnrollmentBoundCredentialStatus(Promise promise)',
      'public void setEnrollmentBoundCredential(',
    );
    expect(statusBody).toContain('encoded == null ? STATUS_KEY_ONLY : STATUS_VALID');
    expect(statusBody).not.toMatch(/if \(encoded == null\) \{\s*promise\.resolve\(STATUS_MISSING\)/);

    const setBody = methodBody(
      source,
      'public void setEnrollmentBoundCredential(',
      'private boolean isPendingAuthenticationActive(',
    );
    const reuse = setBody.indexOf('if (hasAlias && !hasCiphertext) {');
    const deleteAlias = setBody.indexOf('if (hasAlias) keyStore.deleteEntry(KEY_ALIAS);');
    expect(reuse).toBeGreaterThan(0);
    expect(deleteAlias).toBeGreaterThan(reuse);
    const reuseBranch = setBody.slice(reuse, deleteAlias);
    expect(reuseBranch).toContain('writeCredentialCiphertext(credentialPreferences, credentialBytes, false);');
    expect(reuseBranch).toContain('if (!wasPermanentlyInvalidated(error)) throw error;');
    expect(reuseBranch).not.toContain('deleteEntry');

    const readBody = methodBody(
      source,
      'private void readVaultCredential(',
      'private String readDeviceLockCiphertext()',
    );
    const missing = readBody.indexOf('"E_BIOMETRIC_ENROLLMENT_KEY_MISSING"');
    expect(readBody.indexOf('if (hasAlias) {')).toBeGreaterThan(0);
    expect(readBody.indexOf('if (hasAlias) {')).toBeLessThan(missing);
    expect(readBody.slice(readBody.indexOf('if (hasAlias) {'), missing)).toContain(
      'rejectKeystoreFailure(\n            promise,\n            "READ",',
    );
  });

  // The reread after a prompt (read, authorize, the write's read) and at take: nothing read (null or
  // an empty string) can be a failed load of the preferences file. The retryable READ error comes
  // before the ciphertext comparison, so only a real, different ciphertext is "changed".
  it('nothing read after a prompt is the retryable READ error, never a changed credential', () => {
    const readBody = methodBody(
      source,
      'private String readCanonicalCiphertext(\n    SharedPreferences credentialPreferences,\n    boolean emptyAsMissing',
      'static Cipher initializeOaepCipher(',
    );
    expect(readBody).toContain('if (emptyAsMissing && "".equals(stored)) return null;');

    const successBody = methodBody(
      source,
      'private void handleAuthenticationSuccess(',
      'private void startBiometricAuthentication(',
    );
    const takeBody = methodBody(
      source,
      'public void takeAuthorizedEnrollmentBoundCredential(',
      'public void releaseAuthorizedEnrollmentBoundCredential(',
    );
    for (const [body, rereadCall, promise, comparison] of [
      [
        successBody,
        'preferences(pending.preferencesName),\n              true',
        'pending.promise',
        '!pending.encodedCiphertext.equals(currentCiphertext)',
      ],
      [takeBody, 'readCanonicalCiphertext(preferences(), true)', 'promise', '!authorizedCiphertext.equals(currentCiphertext)'],
    ]) {
      const reread = body.indexOf(rereadCall);
      const nothingRead = body.indexOf('if (currentCiphertext == null) {');
      const compare = body.indexOf(comparison);
      expect(reread).toBeGreaterThan(0);
      expect(nothingRead).toBeGreaterThan(reread);
      expect(compare).toBeGreaterThan(nothingRead);
      const branch = body.slice(nothingRead, compare);
      expect(branch).toContain(`rejectKeystoreFailure(\n`);
      expect(branch).toContain(`${promise},\n`);
      expect(branch).toContain('"READ",');
      expect(branch).not.toContain('changedCode');
      expect(body.slice(reread, nothingRead)).toContain('catch (CredentialReadException error) {');
    }
  });
});
