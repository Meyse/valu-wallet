// Cloud restore of more than one wallet (Max, 2026-12-09, option A). "From iCloud" (and Google
// Drive) gives back every wallet whose backup file opens with the typed backup password, not only
// the newest one (openAllCloudBackups groups the files by wallet, newest file per wallet).
//
// The wallet of the newest file goes through the import path as before (name, password, Face ID,
// Creating) and opens. Creating then stores each other wallet as a further account of the account
// switcher, with the one app password and the one Face ID entry, and does not open it. A wallet that
// an account on this phone holds is not added again. A wallet that fails to store is counted; its
// file stays in the cloud (restore never deletes a file).
//
// Seeds: each extra seed is held only in onboarding memory (OnboardingContext moreWallets) until
// Creating stores its account. restoreMoreWallets removes the seed from its entry before it stores
// it, so the entry list holds no seed after the call. Nothing here logs.
import {
  accountWithoutPublicIdHolding,
  assertProfileNameFree,
  readStoredAccounts,
} from '../../utils/asyncStore/authDataStorage';
import {createProfileFromSeed} from '../../utils/profile/createProfileFromSeed';
import {hashAccountId} from '../../utils/crypto/hash';
import {clearBackupRecord, recordRestoredCloudBackup} from '../state/backupState';
import {recordWalletMade} from '../state/welcomeState';
import {clearAccountLeftovers, codedError, sessionPassword} from '../accounts/accountActions';
import {publicIdsForSecret} from '../accounts/walletIdentity';
import {accountHoldingWallet} from '../accounts/accountList';
import {PROFILE_NAME_MAX} from '../logic/profileName';
import {secretHasShieldedSeed} from '../logic/recoverySecret';

const defaultDeps = () => ({
  readStoredAccounts,
  accountWithoutPublicIdHolding,
  publicIdsForSecret,
  createProfileFromSeed,
  sessionPassword,
});

// Whether an account on this phone holds the wallet: by its public id, and (with the app password)
// an older account without a public id, by the same seed or a seed with one of the same public ids.
const holdsWallet = async (stored, seed, ids, password, d) => {
  if (accountHoldingWallet(stored, ids) != null) return true;
  if (typeof password !== 'string' || password.length === 0) return false;
  const held = await d.accountWithoutPublicIdHolding(
    stored,
    password,
    async other => other === seed || (await d.publicIdsForSecret(other)).some(x => ids.includes(x)),
  );
  return held != null;
};

const heldOnPhone = async (seed, stored, password, d) => {
  try {
    return await holdsWallet(stored, seed, await d.publicIdsForSecret(seed), password, d);
  } catch (e) {
    return false;
  }
};

// ImportCloud, after the password opened the files: the wallet that the flow names and opens
// (main), the other wallets for Creating (more), and how many wallets an account on this phone
// holds already (onPhone). One wallet: as before, no look-up. When every wallet is on the phone,
// main is the newest one, as before (the name step of Add account shows "You already have this
// wallet"). mode 'add': the password of the session also finds an older account without a public id.
export async function splitRestoredWallets(wallets, {mode = 'onboarding'} = {}, deps = {}) {
  const d = {...defaultDeps(), ...deps};
  if (!Array.isArray(wallets) || wallets.length <= 1) return {main: wallets?.[0] ?? null, more: [], onPhone: 0};
  let stored = [];
  try {
    stored = await d.readStoredAccounts();
  } catch (e) {
    // Creating checks again before each write.
    stored = [];
  }
  let password = null;
  if (mode === 'add') {
    try {
      password = await d.sessionPassword(deps.session);
    } catch (e) {
      password = null;
    }
  }
  const fresh = [];
  for (const wallet of wallets) {
    if (!(await heldOnPhone(wallet.seed, stored, password, d))) fresh.push(wallet);
  }
  password = null;
  if (fresh.length === 0) return {main: wallets[0], more: [], onPhone: 0};
  return {main: fresh[0], more: fresh.slice(1), onPhone: wallets.length - fresh.length};
}

// The name of a further restored wallet: the backup has no name, so the name the user gave the
// newest wallet, with a number ("Main wallet 2"). The first number that no account has. The rule of
// logic/profileName.js: at most 50 characters, a duplicate is an exact match.
export function restoredWalletName(base, accounts = []) {
  const taken = new Set(accounts.map(a => a?.id));
  for (let n = 2; n < 10000; n += 1) {
    const suffix = ` ${n}`;
    const name = `${String(base ?? '').trim().slice(0, PROFILE_NAME_MAX - suffix.length).trimEnd()}${suffix}`.trim();
    if (!taken.has(name)) return name;
  }
  throw codedError('DUPLICATE_ACCOUNT', 'No free name.');
}

// Creating, after the wallet of the newest file is made and open. run: {mode, password, mainName,
// testProfile, wallets} (wallets: [{seed, backupId}], the list of OnboardingContext moreWallets).
// Stores each wallet as an account that is not opened, one at a time. Never throws. Returns
// {restored, failed, onPhone}: the further accounts made, the wallets that did not store, and the
// wallets that an account on this phone holds.
export async function restoreMoreWallets(run, {getState, dispatch}, deps = {}) {
  const d = {...defaultDeps(), ...deps};
  const wallets = Array.isArray(run?.wallets) ? run.wallets : [];
  const result = {restored: 0, failed: 0, onPhone: 0};
  if (wallets.length === 0) return result;
  const mainHash = hashAccountId(run.mainName);
  // The one app password: the password of this onboarding, or of the session (Add account).
  let password = null;
  try {
    password = run.mode === 'add' ? await d.sessionPassword(deps.session) : run.password;
  } catch (e) {
    password = null;
  }
  for (const wallet of wallets) {
    let seed = wallet?.seed;
    if (wallet) wallet.seed = null;
    let hash = null;
    let publicId = null;
    try {
      if (typeof seed !== 'string' || seed.length === 0) throw codedError('NO_SEED');
      const ids = await d.publicIdsForSecret(seed);
      publicId = ids[0] ?? null;
      const stored = await d.readStoredAccounts();
      if (await holdsWallet(stored, seed, ids, password, d)) {
        result.onPhone += 1;
        continue;
      }
      if (typeof password !== 'string' || password.length === 0) throw codedError('NO_SESSION_PASSWORD');
      const state = getState();
      const accounts = state.authentication.accounts || [];
      const name = restoredWalletName(run.mainName, [...stored, ...accounts]);
      hash = hashAccountId(name);
      // As createWallet for an import: a name check in durable storage before the first write, no
      // leftovers of a removed account with this name, no backup record of an earlier attempt.
      await assertProfileNameFree(name);
      await clearAccountLeftovers(hash, name);
      await clearBackupRecord(hash);
      await d.createProfileFromSeed({
        profileName: name,
        password,
        seed,
        accounts,
        activeCoinList: state.coins.activeCoinList,
        dispatch,
        testProfile: run.testProfile,
        includeDlightSeed: secretHasShieldedSeed(seed),
        useBiometrics: false,
        // The one Face ID entry serves every account: the flag of the open account.
        biometryFlag: accounts.find(a => a.accountHash === mainHash)?.biometry === true,
        // The password must open the account that was just made (storeUser STALE_PASSWORD).
        passwordOf: mainHash,
        publicId,
        open: false,
      });
      seed = null;
      await recordRestoredCloudBackup(hash, wallet.backupId).catch(() => {});
      await recordWalletMade(hash, 'imported').catch(() => {});
      result.restored += 1;
    } catch (e) {
      seed = null;
      // A step after the profile write failed (the starting coins): the account is stored and
      // holds this wallet. Count it as restored; making it again would be a duplicate.
      let stored = false;
      if (hash != null && publicId != null) {
        try {
          stored = (await d.readStoredAccounts()).some(a => a.accountHash === hash && a.publicId === publicId);
        } catch (err) {
          stored = false;
        }
      }
      if (stored) {
        await recordRestoredCloudBackup(hash, wallet.backupId).catch(() => {});
        await recordWalletMade(hash, 'imported').catch(() => {});
        result.restored += 1;
      } else {
        result.failed += 1;
      }
    }
  }
  return result;
}

// What the restore gave, for the ready sheet of Creating. null when the restore gave one wallet
// and nothing else happened: the flow is as before.
export function restoreSummary(more, result) {
  if (more == null) return null;
  const summary = {
    kind: more.kind,
    restored: 1 + (result?.restored ?? 0),
    failed: result?.failed ?? 0,
    onPhone: (more.onPhone ?? 0) + (result?.onPhone ?? 0),
    unread: more.unread > 0 ? more.unread : 0,
  };
  return summary.restored > 1 || summary.failed > 0 || summary.onPhone > 0 || summary.unread > 0 ? summary : null;
}
