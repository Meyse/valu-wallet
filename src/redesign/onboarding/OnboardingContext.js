// In-memory state of one onboarding run. The phrase, key and password live only here,
// in React state, until createProfileFromSeed encrypts them. Nothing is persisted or logged.
import React, {createContext, useContext, useEffect, useMemo, useRef, useState} from 'react';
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
}) {
  const [path, setPath] = useState(initialPath); // 'create' | 'import'
  const [profileName, setProfileName] = useState(''); // V11, already cut (logic/profileName.js)
  const [secret, setSecret] = useState(null); // recovery phrase or private key
  const [password, setPassword] = useState('');
  const [useBiometrics, setUseBiometrics] = useState(false);
  // "Lock ValuMe" (option B): what this phone allows ({supported, reason, biometric}, null until
  // read) and the user's choice ('device' | 'password' | null). With 'device', `password` holds the
  // phone lock secret (made and stored on the Lock step): in memory only, as a typed password.
  const [deviceLock, setDeviceLock] = useState(null);
  const [lockChoice, setLockChoice] = useState(null);
  const [testProfile, setTestProfile] = useState(initialTestProfile);
  // "I'm new to Valu": the Valu ID chosen on Create a Valu@ address ({label, name, from}: the free
  // ID label with its four digits, its name part, and the profile name it was prepared from),
  // claimed at Creating. null: no ID (Skip).
  const [valuIdChoice, setValuIdChoice] = useState(null);
  // Create a Valu@ address while it is open: {from, part, digits}, the profile name it was
  // prepared from, the name part as the user left it and the four digits. Back and forward again
  // keep them for the run (Android QA of mockup v2: the edited name was lost and new digits drawn).
  const valuIdDraft = useRef(null);
  const [biometry, setBiometry] = useState(null); // result of getSupportedBiometryType()
  // NFC import: the encrypted chip record until its password opens it, and whether the phrase
  // from the chip also gives the shielded (Z) seed (as the old NFC import).
  const [nfcBackup, setNfcBackup] = useState(null);
  const [seedHasZ, setSeedHasZ] = useState(false);
  // Cloud import: the backup file found in the cloud until its password opens it, then the id of
  // the opened backup. Creating records that id, so a later backup replaces the same file.
  const [cloudBackup, setCloudBackup] = useState(null);
  const [cloudBackupId, setCloudBackupId] = useState(null);
  const [cloudWalletId, setCloudWalletId] = useState(null);
  const creationStarted = useRef(false);
  // Set when a step goes back to Welcome: Welcome opens that sheet again. 'ways' (the import sheet,
  // from the first screen of an import lane) or 'choose' (V10, from the name step of the create path).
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
      profileName,
      setProfileName,
      secret,
      // Every recover way gives its phrase or key here, never to separate setters: the shielded
      // seed flag and the cloud file id follow the secret by one rule (logic/recoverySecret.js),
      // and a different secret clears the confirmed name. cloudBackupId, cloudWalletId and name:
      // only the cloud way (the ids of the opened file and the account name in it, already cleaned).
      // The name step then shows that name; the user can keep or change it.
      setRecoverySecret: (next, {cloudBackupId: id = null, cloudWalletId: walletId = null, name = null} = {}) => {
        const change = recoverySecretChange(secretRef.current, next, id);
        secretRef.current = next;
        setSecret(change.secret);
        setSeedHasZ(change.seedHasZ);
        setCloudBackupId(change.cloudBackupId);
        setCloudWalletId(change.cloudBackupId ? walletId : null);
        if (change.cloudBackupId && name) setProfileName(name);
        else if (change.clearName) setProfileName('');
      },
      password,
      setPassword,
      useBiometrics,
      setUseBiometrics,
      biometricHandle,
      setBiometricHandle,
      deviceLock,
      setDeviceLock,
      lockChoice,
      setLockChoice,
      // The options of nextRoute (logic/steps.js) for this run.
      flow: {
        biometry: biometry?.biometry === true,
        add: mode === 'add',
        deviceLock: mode !== 'add' && deviceLock?.supported === true,
        lockChoice,
      },
      testProfile,
      setTestProfile,
      valuIdChoice,
      setValuIdChoice,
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
      creationStarted,
      sheetReturn,
      background,
      reset: () => {
        setProfileName('');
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
        creationStarted.current = false;
      },
    }),
    [
      mode,
      restoring,
      path,
      profileName,
      secret,
      password,
      useBiometrics,
      deviceLock,
      lockChoice,
      testProfile,
      valuIdChoice,
      biometry,
      nfcBackup,
      seedHasZ,
      cloudBackup,
      cloudBackupId,
      cloudWalletId,
      background,
    ],
  );

  return <OnboardingContext.Provider value={value}>{children}</OnboardingContext.Provider>;
}

export const useOnboarding = () => useContext(OnboardingContext);
