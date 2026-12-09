// In-memory state of one onboarding run. The phrase, key and password live only here,
// in React state, until createProfileFromSeed encrypts them. Nothing is persisted or logged.

// Drops the other wallets of a cloud restore: each seed leaves its entry first, so a copy of the
// list that a screen still holds has no seed either.
const dropMoreWallets = ref => {
  const more = ref.current;
  ref.current = null;
  if (Array.isArray(more?.wallets)) for (const w of more.wallets) if (w) w.seed = null;
};
import React, {createContext, useContext, useEffect, useMemo, useRef, useState} from 'react';
import {recoverySecretChange} from '../logic/recoverySecret';

const OnboardingContext = createContext(null);

// mode: 'onboarding' (first wallet) or 'add' (Add account inside the app, A1-A6: no password and no
// Face ID step; the wallet uses the one password of the session).
export function OnboardingProvider({
  children,
  background,
  mode = 'onboarding',
  initialPath = 'create',
  initialTestProfile = false,
}) {
  const [path, setPath] = useState(initialPath); // 'create' | 'import'
  const [profileName, setProfileName] = useState(''); // V11, already cut (logic/profileName.js)
  const [secret, setSecret] = useState(null); // recovery phrase or private key
  const [password, setPassword] = useState('');
  const [useBiometrics, setUseBiometrics] = useState(false);
  const [testProfile, setTestProfile] = useState(initialTestProfile);
  const [biometry, setBiometry] = useState(null); // result of getSupportedBiometryType()
  // NFC import: the encrypted chip record until its password opens it, and whether the phrase
  // from the chip also gives the shielded (Z) seed (as the old NFC import).
  const [nfcBackup, setNfcBackup] = useState(null);
  const [seedHasZ, setSeedHasZ] = useState(false);
  // Cloud import: the backup file found in the cloud until its password opens it, then the id of
  // the opened backup. Creating records that id, so a later backup replaces the same file.
  const [cloudBackup, setCloudBackup] = useState(null);
  const [cloudBackupId, setCloudBackupId] = useState(null);
  const creationStarted = useRef(false);
  // Set when a step goes back to Welcome: Welcome opens that sheet again. 'ways' (the import sheet,
  // from the first screen of an import lane) or 'choose' (V10, from the name step of the create path).
  const sheetReturn = useRef(null);
  // The secret of the last setRecoverySecret call, also before React shows it.
  const secretRef = useRef(null);
  // Cloud restore of more than one wallet (Max, 2026-12-09, option A): the other wallets that the
  // backup password opened, newest first ({kind, wallets: [{seed, backupId}], onPhone}), or null. A ref, not
  // state: Creating clears each seed as soon as its account is written (cloudRestore.js). Every
  // setRecoverySecret call sets it (null when the way gives one wallet), and reset clears it.
  // Each of these, and the unmount of the onboarding, removes the seeds of the list it drops. The
  // app in the background keeps the list, as it keeps the main secret.
  const moreWallets = useRef(null);
  useEffect(() => () => dropMoreWallets(moreWallets), []);

  const value = useMemo(
    () => ({
      mode,
      path,
      setPath,
      profileName,
      setProfileName,
      secret,
      // Every recover way gives its phrase or key here, never to separate setters: the shielded
      // seed flag and the cloud file id follow the secret by one rule (logic/recoverySecret.js),
      // and a different secret clears the confirmed name. cloudBackupId: only the cloud way.
      setRecoverySecret: (next, {cloudBackupId: id = null, moreWallets: more = null} = {}) => {
        const change = recoverySecretChange(secretRef.current, next, id);
        secretRef.current = next;
        if (moreWallets.current !== more) dropMoreWallets(moreWallets);
        moreWallets.current = more != null && (more.wallets?.length > 0 || more.onPhone > 0 || more.unread > 0) ? more : null;
        setSecret(change.secret);
        setSeedHasZ(change.seedHasZ);
        setCloudBackupId(change.cloudBackupId);
        if (change.clearName) setProfileName('');
      },
      password,
      setPassword,
      useBiometrics,
      setUseBiometrics,
      testProfile,
      setTestProfile,
      biometry,
      setBiometry,
      nfcBackup,
      setNfcBackup,
      seedHasZ,
      cloudBackup,
      setCloudBackup,
      cloudBackupId,
      moreWallets,
      creationStarted,
      sheetReturn,
      background,
      reset: () => {
        setProfileName('');
        setSecret(null);
        secretRef.current = null;
        setPassword('');
        setUseBiometrics(false);
        setNfcBackup(null);
        setSeedHasZ(false);
        setCloudBackup(null);
        setCloudBackupId(null);
        dropMoreWallets(moreWallets);
        creationStarted.current = false;
      },
    }),
    [
      mode,
      path,
      profileName,
      secret,
      password,
      useBiometrics,
      testProfile,
      biometry,
      nfcBackup,
      seedHasZ,
      cloudBackup,
      cloudBackupId,
      background,
    ],
  );

  return <OnboardingContext.Provider value={value}>{children}</OnboardingContext.Provider>;
}

export const useOnboarding = () => useContext(OnboardingContext);
