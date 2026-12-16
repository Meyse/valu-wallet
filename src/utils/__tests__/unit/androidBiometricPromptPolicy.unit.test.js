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
      'readStoredCiphertext(\n            pending.preferencesName,\n            pending.keyAlias',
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
    expect(takeBody).toContain('!authorizedCiphertext.equals(current.encoded)');
    expect(takeBody).toContain('checkSlotKey(KEY_ALIAS, true)');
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

  // The transient-empty-read class, closed once (Codex found it at the status, the reread after the
  // prompt, and the read before it). Android can load an empty preferences map after an I/O failure,
  // so nothing read is never proof that a credential is gone. These checks enforce the rule on the
  // source: one helper reads every ciphertext, and the dedicated code (after which JS may erase) is
  // reached only from (a) the key is gone or permanently invalidated or (b) MALFORMED data.
  describe('a stored ciphertext is read once, and nothing read never erases', () => {
    const lines = source.split('\n');
    // The method (or class member) each line belongs to.
    const memberOf = index => {
      for (let i = index; i >= 0; i--) {
        const m = lines[i].match(/^ {2}(?:@\w+\s+)?(?:public|private|protected|static)[^=;]*?\b(\w+)\(/);
        if (m) return m[1];
      }
      return null;
    };
    // The nearest line at or before `index` that opens a branch.
    const BRANCH = /^\s*(?:\} )?(?:case \w+:|default:|if \(|else if \(|else \{|catch \(|switch \()/;
    const branchOf = index => {
      for (let i = index; i >= 0; i--) if (BRANCH.test(lines[i])) return lines[i].trim();
      return null;
    };
    const ALLOWED_GUARDS = [
      'case MALFORMED:',
      'case ABSENT_NO_KEY:',
      'if (key.permanentlyInvalidated) {',
      'if (wasPermanentlyInvalidated(error)) {',
      'if (wasPermanentlyInvalidated(error)) return new SlotKey(true, null, error);',
      'if (isKeyGone(alias)) return new SlotKey(true, null, null);',
      'if (read.state == CiphertextState.MALFORMED) {',
    ];
    const uses = pattern =>
      lines
        .map((line, index) => ({line, index}))
        .filter(
          ({line}) =>
            pattern.test(line) &&
            // Declarations: the constants, their values, and the field defaults of a read.
            !/static final String|invalidatedCode = |SlotKey\(boolean|^\s*"\w+";$/.test(line),
        );

    it('one helper reads every ciphertext, in every status, read, authorize, take, write and device lock path', () => {
      const getAll = uses(/\.getAll\(\)/);
      expect(getAll).toHaveLength(1);
      expect(memberOf(getAll[0].index)).toBe('readStoredCiphertext');
      expect(source).not.toContain('.contains(CREDENTIAL_CIPHERTEXT)');
      expect(source).not.toMatch(/readCanonicalCiphertext|readDeviceLockCiphertext|CredentialReadException/);

      const callers = new Set(uses(/readStoredCiphertext\(/).map(({index}) => memberOf(index)));
      callers.delete('readStoredCiphertext');
      expect([...callers].sort()).toEqual(
        [
          'getDeviceLockSecret',
          'getDeviceLockSecretStatus',
          'getEnrollmentBoundCredentialStatus',
          'handleAuthenticationSuccess',
          'readVaultCredential',
          'setDeviceLockSecret',
          'setEnrollmentBoundCredential',
          'takeAuthorizedEnrollmentBoundCredential',
        ].sort(),
      );
    });

    it('nothing read (null, empty, a failed read) is KEY_ONLY, READ_ERROR or no key, never MALFORMED', () => {
      const helper = methodBody(
        source,
        'private StoredCiphertext readStoredCiphertext(',
        'private SlotKey checkSlotKey(',
      );
      const nothingRead = helper.indexOf('if (stored == null || "".equals(stored)) {');
      const wrongType = helper.indexOf('if (!(stored instanceof String)) {');
      expect(nothingRead).toBeGreaterThan(0);
      expect(wrongType).toBeGreaterThan(nothingRead);
      const nothingReadBranch = helper.slice(nothingRead, wrongType);
      expect(nothingReadBranch).toContain('CiphertextState.KEY_ONLY');
      expect(nothingReadBranch).toContain('CiphertextState.READ_ERROR');
      expect(nothingReadBranch).toContain('CiphertextState.ABSENT_NO_KEY');
      expect(nothingReadBranch).not.toContain('MALFORMED');
      // MALFORMED only after the value is non-empty: a wrong type, or a non-canonical ciphertext.
      expect(helper.slice(0, wrongType)).not.toContain('CiphertextState.MALFORMED');
      // Each failed read (the Keystore, the file) is READ_ERROR.
      expect(helper.match(/catch \(Throwable error\) \{\s*return new StoredCiphertext\(CiphertextState\.READ_ERROR/g)).toHaveLength(2);
      // A missing private key under an existing alias can be a failed lookup: retryable, not gone.
      const keyBody = methodBody(source, 'private SlotKey checkSlotKey(', 'private boolean isKeyGone(');
      expect(keyBody).toMatch(/if \(privateKey == null\) \{\s*throw new IllegalStateException/);
    });

    it('isKeyGone: "gone" only after two separate Keystore loads both report no alias; a failed load throws', () => {
      const body = methodBody(source, 'private boolean isKeyGone(String alias) throws Exception {', 'private static Exception asException(');
      expect(body).toMatch(
        /if \(loadKeyStore\(\)\.containsAlias\(alias\)\) return false;\s*return !loadKeyStore\(\)\.containsAlias\(alias\);\s*\}/,
      );
      expect(body).not.toMatch(/catch|null/);
      // The residual risk is named where the decision is made (open for Max).
      const doc = source.slice(source.lastIndexOf('/**', source.indexOf('private boolean isKeyGone(')), source.indexOf('private boolean isKeyGone('));
      expect(doc).toContain('AndroidKeyStoreSpi.engineContainsAlias suppresses lookup');
      // Its two callers: the ciphertext read (a failed check is READ_ERROR) and the slot key check.
      expect(uses(/isKeyGone\(alias\)/).map(({index}) => memberOf(index)).sort()).toEqual(['checkSlotKey', 'readStoredCiphertext']);
      const helper = methodBody(source, 'private StoredCiphertext readStoredCiphertext(', 'private SlotKey checkSlotKey(');
      expect(helper).toMatch(/hasAlias = !isKeyGone\(alias\);\s*\} catch \(Throwable error\) \{\s*return new StoredCiphertext\(CiphertextState\.READ_ERROR/);
    });

    it('the dedicated status and codes are reached only from a gone or invalidated key, or MALFORMED data', () => {
      const dedicated = uses(
        /STATUS_KEY_PERMANENTLY_INVALIDATED|E_VAULT_KEY_PERMANENTLY_INVALIDATED|E_DEVICE_LOCK_KEY_PERMANENTLY_INVALIDATED|pending\.invalidatedCode|new SlotKey\(true|eraseSlot = true/,
      );
      expect(dedicated.length).toBeGreaterThanOrEqual(15);
      for (const {line, index} of dedicated) {
        const guard = branchOf(index);
        if (!ALLOWED_GUARDS.includes(guard)) {
          throw new Error(`line ${index + 1} (${line.trim()}) is reached from "${guard}"`);
        }
      }
      // No null or empty check is ever such a guard.
      for (const guard of ALLOWED_GUARDS) expect(guard).not.toMatch(/isEmpty|== null|"".equals/);

      // The literal codes exist once each (their declaration); the old ones are gone.
      for (const literal of [
        '"KEY_PERMANENTLY_INVALIDATED"',
        '"E_BIOMETRIC_KEY_PERMANENTLY_INVALIDATED"',
        '"E_DEVICE_LOCK_KEY_PERMANENTLY_INVALIDATED"',
        '"E_BIOMETRIC_ENROLLMENT_CHANGED"',
        '"E_DEVICE_LOCK_CHANGED"',
      ]) {
        expect(source.split(literal)).toHaveLength(2);
      }
      expect(source).not.toMatch(/STATUS_INVALIDATED|"INVALIDATED"|E_DEVICE_LOCK_INVALIDATED|_KEY_MISSING/);
    });

    it('"changed" is only a real, non-empty, different ciphertext read after the prompt', () => {
      const changed = uses(/changedCode/).filter(({line}) => !/String changedCode =|changedCode = "/.test(line));
      expect(changed).toHaveLength(1);
      expect(branchOf(changed[0].index)).toBe('if (!pending.encodedCiphertext.equals(current.encoded)) {');
      const successBody = methodBody(
        source,
        'private void handleAuthenticationSuccess(',
        'private void startBiometricAuthentication(',
      );
      // Only PRESENT reaches the comparison; every other state returned before it.
      const sw = successBody.indexOf('switch (current.state) {');
      const compare = successBody.indexOf('!pending.encodedCiphertext.equals(current.encoded)');
      expect(sw).toBeGreaterThan(0);
      expect(compare).toBeGreaterThan(sw);
      expect(successBody.slice(sw, compare)).toMatch(/default:\s*rejectKeystoreFailure\(\s*pending\.promise,\s*"READ",/);
    });

    it('every erase site of a key or a ciphertext, and the only condition that reaches it', () => {
      const erase = uses(/deleteEntry\(|\.remove\(CREDENTIAL_CIPHERTEXT\)/).map(({line, index}) => ({
        member: memberOf(index),
        guard: branchOf(index),
        line: line.trim(),
      }));
      expect(erase.map(({member}) => member).sort()).toEqual(
        [
          // Explicit removal (JS: the dedicated error, or the user turns Face ID off).
          'deleteKeyAndCredential',
          'deleteKeyAndCredential',
          // A key made by this same call whose ciphertext write failed.
          'writeCredentialCiphertext',
          // The vault slot: only eraseSlot (MALFORMED or a gone/invalidated key).
          'setEnrollmentBoundCredential',
          'setEnrollmentBoundCredential',
          // The device lock write: after the READ_ERROR refusal (and a fresh key whose write failed).
          'setDeviceLockSecret',
          'setDeviceLockSecret',
          'setDeviceLockSecret',
          // Explicit removal of the device lock secret.
          'removeDeviceLockSecret',
          'removeDeviceLockSecret',
        ].sort(),
      );
      const setBody = methodBody(
        source,
        'public void setEnrollmentBoundCredential(',
        'private boolean isPendingAuthenticationActive(',
      );
      const refuse = setBody.indexOf('if (read.state == CiphertextState.READ_ERROR) {');
      const eraseBlock = setBody.indexOf('if (eraseSlot) {');
      expect(refuse).toBeGreaterThan(0);
      expect(eraseBlock).toBeGreaterThan(refuse);
      expect(setBody.slice(0, eraseBlock)).not.toMatch(/deleteEntry|\.remove\(/);
      // KEY_ONLY with a usable key: the key is reused, nothing erased.
      expect(setBody.slice(refuse, eraseBlock)).toContain(
        'writeCredentialCiphertext(credentialPreferences, credentialBytes, false);',
      );
      expect(erase.filter(({member}) => member === 'writeCredentialCiphertext')[0].guard).toBe(
        'if (deleteKeyOnFailure) {',
      );

      const deviceSet = methodBody(source, 'public void setDeviceLockSecret(', 'public void getDeviceLockSecret(');
      const deviceRefuse = deviceSet.indexOf('if (read.state == CiphertextState.READ_ERROR) {');
      expect(deviceRefuse).toBeGreaterThan(0);
      expect(deviceRefuse).toBeLessThan(deviceSet.search(/deleteEntry|\.remove\(/));
    });
  });
});
