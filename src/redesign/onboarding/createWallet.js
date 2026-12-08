// The stored steps of Create 06 (Creating.js): the backup record, the profile (createProfileFromSeed,
// unchanged) and the first-run record. The screen keeps the phases, the navigation and the secrets.
import {assertProfileNameFree} from '../../utils/asyncStore/authDataStorage';
import {createProfileFromSeed} from '../../utils/profile/createProfileFromSeed';
import {hashAccountId} from '../../utils/crypto/hash';
import {getKey} from '../../utils/keyGenerator/keyGenerator';
import {clearBackupRecord, recordNeedsBackup, recordRestoredCloudBackup} from '../state/backupState';
import {recordWalletMade} from '../state/welcomeState';

// run: the onboarding values of this attempt ({path, profileName, secret, password, seedHasZ,
// testProfile, useBiometrics, cloudBackupId}). Returns the account hash. Throws when no wallet
// was made, or when a step after the profile failed (the caller checks the store).
export async function createWallet(run, {getState, dispatch}) {
  const {path, profileName} = run;
  const accountHash = hashAccountId(profileName);
  // The name check of the name step uses the store, which can be empty after a startup that failed
  // before it loaded the accounts. Check durable storage before the first write: the records below
  // are keyed by the name, and a refused duplicate must leave the records of that account as they are.
  await assertProfileNameFree(profileName);
  // Create path: the "not backed up" record first (a failed write stops here, before any
  // wallet exists), then a new phrase for this attempt only. It is never put in shared state.
  if (path === 'create') await recordNeedsBackup(accountHash);
  // Import: no record yet, also no record left by an earlier attempt with this name. A failed delete
  // stops here. A cloud restore writes its file id only after the profile is saved (below): if the
  // app stops in between, no record can give that id to a later profile with this name.
  if (path === 'import') await clearBackupRecord(accountHash);
  const seed = path === 'create' ? await getKey(256) : run.secret;
  const state = getState();
  // Cloud restore: the id of the opened backup file, so a later cloud backup replaces that file.
  // Written only after the creation ended with no error. A failed write does not undo the wallet: it
  // then has no file id, and a later cloud backup makes a new file (the old file stays in the cloud).
  const recordCloudFile = () =>
    path === 'import' && run.cloudBackupId
      ? recordRestoredCloudBackup(accountHash, run.cloudBackupId).catch(() => {})
      : null;
  await createProfileFromSeed({
    profileName,
    password: run.password,
    seed,
    accounts: state.authentication.accounts,
    activeCoinList: state.coins.activeCoinList,
    dispatch,
    testProfile: run.testProfile,
    // As the old flows: a new mainnet wallet also gets the shielded (Z) seed (SeedWords
    // useSeedAsZ = !testProfile). An import does when the phrase is 24 BIP39 words, typed or
    // from a chip (ImportNfc useSeedAsZ). Unlike the old ImportText: a typed Valu backup must
    // give back the shielded funds too.
    includeDlightSeed: path === 'create' ? !run.testProfile : run.seedHasZ,
    useBiometrics: run.useBiometrics,
  });
  // Only after a creation with no error. After an error, a stored profile with this name can be
  // the one of another creation that saved first, so this attempt must not write its file id.
  // A wallet of this attempt that was saved before the error has no file id then: its next cloud
  // backup makes a new file.
  await recordCloudFile();
  await recordWalletMade(accountHash, path === 'import' ? 'imported' : 'created');
  return accountHash;
}
