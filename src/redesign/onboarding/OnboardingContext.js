// In-memory state of one onboarding run. The phrase, key and password live only here,
// in React state, until createProfileFromSeed encrypts them. Nothing is persisted or logged.
import React, {createContext, useContext, useEffect, useMemo, useRef, useState} from 'react';
import {flowFor, nextRoute} from '../logic/steps';
import {recoverySecretChange} from '../logic/recoverySecret';
import {releaseBiometricPasswordStore} from '../../utils/keychain/biometrics';

const OnboardingContext = createContext(null);

// mode: 'onboarding' (first wallet) or 'add' (Add account inside the app, A1-A6: no password and no
// Face ID step; the wallet uses the one password of the session).
export function OnboardingProvider({
  children,
  background,
  mode = 'onboarding',
  restoring = false,
  initialPath = 'create',
  initialTestProfile = false,
  // The stored account entries of this phone (the store's list), or none.
  getAccounts = null,
}) {
  const [path, setPath] = useState(initialPath); // 'create' | 'import'
  const [secret, setSecret] = useState(null); // recovery phrase or private key
  const [password, setPassword] = useState('');
  const [useBiometrics, setUseBiometrics] = useState(false);
  // "Lock Valu Wallet" (option B): what this phone allows ({supported, reason, biometric}, null until
  // read) and the user's choice ('device' | 'password' | null). With 'device', `password` holds the
  // phone lock secret (made and stored on the Lock step): in memory only, as a typed password.
  const [deviceLock, setDeviceLockState] = useState(null);
  // Welcome waits for the probe before the first step (the Lock step or Create password): the
  // name step that gave it time is gone (Max, 2026-12-17). Resolves with the probe's answer.
  const deviceLockKnown = useRef(null);
  if (deviceLockKnown.current == null) {
    let resolve;
    const promise = new Promise(r => {
      resolve = r;
    });
    deviceLockKnown.current = {promise, resolve};
  }
  // The latest answer, also before React shows it (an import lane routes from it at once).
  const deviceLockRef = useRef(null);
  const setDeviceLock = lock => {
    deviceLockRef.current = lock;
    setDeviceLockState(lock);
    deviceLockKnown.current.resolve(lock);
  };
  const whenDeviceLockKnown = (ms = 3000) =>
    new Promise(resolve => {
      const timer = setTimeout(() => resolve(null), ms);
      deviceLockKnown.current.promise.then(lock => {
        clearTimeout(timer);
        resolve(lock);
      });
    });
  // The one wait of an import lane that may still route (a token). A newer wait, its cancel (the lane
  // left: useAfterImport) or a reset (a new run) drops it, so only the latest lane on screen routes.
  const importWait = useRef(null);
  const [lockChoice, setLockChoice] = useState(null);
  const [testProfile, setTestProfile] = useState(initialTestProfile);
  // "I'm new to Valu": the Valu ID chosen on Choose your Valu ID ({label, name}: the free ID label
  // with its four digits, and its name part), claimed at Creating. null: no ID (Skip).
  const [valuIdChoice, setValuIdChoice] = useState(null);
  // "I'm new to Valu" while other profiles are on this phone (Restore from backup on the unlock
  // screen): one of the new profile's network has a Valu ID, so the run has no "Choose your Valu ID"
  // step (one free Valu ID per app, state/oneIdPerApp.js; set by Welcome when the run starts).
  const [skipValuId, setSkipValuId] = useState(false);
  const accountsOf = useRef(getAccounts);
  accountsOf.current = getAccounts;
  // Choose your Valu ID while it is open: {part, digits}, the name as the user left it and the four
  // digits. Back and forward again keep them for the run (Android QA of mockup v2: the edited name
  // was lost and new digits drawn).
  const valuIdDraft = useRef(null);
  const [biometry, setBiometryState] = useState(null); // result of getSupportedBiometryType()
  // The latest result, also before React shows it (read after the wait of an import lane).
  const biometryRef = useRef(null);
  const setBiometry = next => {
    biometryRef.current = next;
    setBiometryState(next);
  };
  // NFC import: the encrypted chip record until its password opens it, and whether the phrase
  // from the chip also gives the shielded (Z) seed (as the old NFC import).
  const [nfcBackup, setNfcBackup] = useState(null);
  const [seedHasZ, setSeedHasZ] = useState(false);
  // Cloud import: the backup file found in the cloud until its password opens it, then the id of
  // the opened backup. Creating records that id, so a later backup replaces the same file.
  const [cloudBackup, setCloudBackup] = useState(null);
  const [cloudBackupId, setCloudBackupId] = useState(null);
  const [cloudWalletId, setCloudWalletId] = useState(null);
  // The profile name stored in the opened cloud backup (already cleaned), or null: Creating shows it
  // as the restored profile's name (createWallet.js restoredShownName).
  const [cloudName, setCloudName] = useState(null);
  // The date (ms) of the opened cloud backup, for the Activity row "Profile restored"; null if unknown.
  const [cloudBackupAt, setCloudBackupAt] = useState(null);
  const creationStarted = useRef(false);
  // Set when a step goes back to Welcome: Welcome opens that sheet again. 'ways' (the import sheet,
  // from the first screen of an import lane) or 'choose' (Add profile, "Create").
  const sheetReturn = useRef(null);
  // The secret of the last setRecoverySecret call, also before React shows it.
  const secretRef = useRef(null);
  // Android, Use Face ID (one prompt): the opaque id of the vault credential that the prompt at
  // "Turn on" opened; the native module holds the credential, Creating writes the password with it.
  // A new value, reset (Back to the start, Skip, dropSecrets) and leaving the onboarding release it.
  const biometricHandle = useRef(null);
  const setBiometricHandle = next => {
    const previous = biometricHandle.current;
    biometricHandle.current = next ?? null;
    if (previous != null && previous !== next) releaseBiometricPasswordStore(previous);
  };
  useEffect(
    () => () => {
      const held = biometricHandle.current;
      biometricHandle.current = null;
      if (held != null) releaseBiometricPasswordStore(held);
    },
    [],
  );

  const value = useMemo(
    () => ({
      mode,
      restoring,
      path,
      setPath,
      secret,
      // Every recover way gives its phrase or key here, never to separate setters: the shielded
      // seed flag and the cloud file id follow the secret by one rule (logic/recoverySecret.js).
      // cloudBackupId, cloudWalletId and name: only the cloud way (the ids of the opened file and the
      // profile name in it, already cleaned). The stored name (the key) is still the auto name; the
      // backup's name becomes the shown name (Creating).
      setRecoverySecret: (next, {cloudBackupId: id = null, cloudWalletId: walletId = null, name = null, createdAt = null} = {}) => {
        const change = recoverySecretChange(secretRef.current, next, id);
        secretRef.current = next;
        setSecret(change.secret);
        setSeedHasZ(change.seedHasZ);
        setCloudBackupId(change.cloudBackupId);
        setCloudWalletId(change.cloudBackupId ? walletId : null);
        setCloudName(change.cloudBackupId && name ? name : null);
        const backupTime = Date.parse(createdAt);
        setCloudBackupAt(change.cloudBackupId && Number.isFinite(backupTime) ? backupTime : null);
      },
      password,
      setPassword,
      useBiometrics,
      setUseBiometrics,
      biometricHandle,
      setBiometricHandle,
      deviceLock,
      setDeviceLock,
      // The probe's answer once it came; at most `ms` later, null (then no Lock step: Create
      // password, as on a phone where B cannot work).
      whenDeviceLockKnown,
      lockChoice,
      setLockChoice,
      // The options of nextRoute (logic/steps.js) for this run.
      flow: flowFor(deviceLock, biometry?.biometry === true, {add: mode === 'add', lockChoice, skipValuId}),
      // The options of nextRoute for a probe answer that React may not show yet (Welcome, after its wait).
      flowWith: lock => flowFor(lock, biometry?.biometry === true, {add: mode === 'add', lockChoice, skipValuId}),
      // The step after an import lane (`lane`: its route), given to `go`. It waits for the shared
      // phone lock probe as Welcome does (at most 3 s), so a fast lane never routes before the probe
      // answered (a phone with the Lock step would get Create password). Add profile needs no probe.
      // Returns a cancel: the lane calls it when it is left (useAfterImport), so a wait of a lane that
      // is gone (another lane, Back) never navigates. A newer call replaces the wait (a second tap
      // routes once); a reset (a new run) drops it.
      afterImport: (lane, go) => {
        const route = lock => nextRoute('import', lane, flowFor(lock, biometryRef.current?.biometry === true, {add: mode === 'add'}));
        importWait.current = null;
        if (mode === 'add' || deviceLockRef.current != null) {
          go(route(deviceLockRef.current));
          return () => {};
        }
        const token = {};
        importWait.current = token;
        whenDeviceLockKnown().then(lock => {
          if (importWait.current !== token) return;
          importWait.current = null;
          go(route(lock));
        });
        return () => {
          if (importWait.current === token) importWait.current = null;
        };
      },
      testProfile,
      setTestProfile,
      valuIdChoice,
      setValuIdChoice,
      skipValuId,
      // Sets skipValuId for a run of "I'm new to Valu" on `network` (the new profile's: VRSCTEST
      // with the testnet switch of Welcome, else VRSC): a profile of that network on this phone has
      // a Valu ID, one being made or one found (state/useOneIdPerApp.js profilesHaveValuId). Never
      // in Add profile (no Valu ID step there). Resolves to the answer; never throws.
      checkSkipValuId: async network => {
        let skip = false;
        try {
          const accounts = mode === 'add' ? [] : accountsOf.current?.() ?? [];
          // Required here: the rules read the search and claim modules (the Valu service).
          if (accounts.length > 0) skip = await require('../state/useOneIdPerApp').profilesHaveValuId(accounts, network);
        } catch (e) {
          skip = false;
        }
        setSkipValuId(skip);
        return skip;
      },
      valuIdDraft,
      biometry,
      setBiometry,
      nfcBackup,
      setNfcBackup,
      seedHasZ,
      cloudBackup,
      setCloudBackup,
      cloudBackupId,
      cloudWalletId,
      cloudName,
      cloudBackupAt,
      creationStarted,
      sheetReturn,
      background,
      reset: () => {
        importWait.current = null;
        setValuIdChoice(null);
        valuIdDraft.current = null;
        setSecret(null);
        secretRef.current = null;
        setPassword('');
        setUseBiometrics(false);
        setBiometricHandle(null);
        setLockChoice(null);
        setNfcBackup(null);
        setSeedHasZ(false);
        setCloudBackup(null);
        setCloudBackupId(null);
        setCloudWalletId(null);
        setCloudName(null);
        setCloudBackupAt(null);
        creationStarted.current = false;
      },
    }),
    [
      mode,
      restoring,
      path,
      secret,
      password,
      useBiometrics,
      deviceLock,
      lockChoice,
      testProfile,
      valuIdChoice,
      skipValuId,
      biometry,
      nfcBackup,
      seedHasZ,
      cloudBackup,
      cloudBackupId,
      cloudWalletId,
      cloudName,
      cloudBackupAt,
      background,
    ],
  );

  return <OnboardingContext.Provider value={value}>{children}</OnboardingContext.Provider>;
}

export const useOnboarding = () => useContext(OnboardingContext);
