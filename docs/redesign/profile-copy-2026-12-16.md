# Profile and ValuMe copy (2026-12-16)

Max's rule: a profile IS a wallet, so user text says "profile" where it said
"wallet". One password or one Face ID opens all profiles, so the lock belongs to
the app: user text says "ValuMe" for the lock. Where "the wallet" was the app
that acts ("The wallet could not ..."), the text now says "ValuMe". Scope:
`src/redesign` only. Code names, routes, test IDs and comments do not change.

## Changed

| File | Old | New |
| --- | --- | --- |
| home/HomeScreen.js | Wallet created / Wallet imported | Profile created / Profile imported |
| home/HomeScreen.js | Wallet backup, "You backed up your wallet" | Profile backup, "You backed up your profile" |
| home/HomeScreen.js | Your wallet is set up. ... | Your profile is set up. ... |
| home/HomeScreen.js | Back up your wallet now. ... | Back up your profile now. ... |
| home/SettingsScreen.js | Back up wallet | Back up profile |
| home/SettingsScreen.js, accounts/AccountTab.js | Lock wallet | Lock ValuMe |
| money/moneyPreview.js | Sample bars (not wallet data) | Sample bars (not profile data) |
| logic/steps.js, onboarding/screens/LockWallet.js | Lock your wallet (step title) | Lock ValuMe |
| logic/steps.js | Import wallet (step-list name) | removed with the step list |
| onboarding/deviceLockProbe.js | Your wallet is encrypted on this phone. X opens it. | Your profiles are encrypted on this phone. X opens ValuMe. (X unchanged: Face ID, Touch ID, Your fingerprint, Face unlock, Your iPhone passcode, Your screen lock) |
| onboarding/TestnetSheet.js | The wallet will use mainnet/testnet currencies. | The profile will use ... |
| onboarding/createWallet.js | The wallet is locked. / The wallet changed. | ValuMe is locked. / The profile changed. |
| onboarding/import/nfcImport.js | Use the chip that holds your wallet backup. | ... your profile backup. |
| onboarding/import/ImportWaySheet.js | Recover your wallet | Recover your profile |
| onboarding/screens/NameProfile.js | For example, Main wallet; Testnet wallet | For example, Main profile; Testnet profile |
| onboarding/screens/Welcome.js | Testnet wallet; Wallet recovery | Testnet profile; Profile recovery |
| onboarding/screens/VerifyIdentity.js | ... use your wallet. / Your wallet is ready / Go to wallet | ... use your profile. / Your profile is ready / Go to Home |
| onboarding/screens/ImportKey.js | Type or paste the key of your wallet. | ... of your profile. |
| onboarding/screens/LockWallet.js | This phone already has a wallet locked this way. | ... a profile locked this way. |
| onboarding/screens/Creating.js | Creating your wallet (label and text), Wallet not created, Wallet saved | Creating your profile, Profile not created, Profile saved |
| onboarding/screens/Creating.js | Your wallet is saved on this phone, but it did not open. Unlock it to continue. / Unlock wallet | Your profile is saved ..., Unlock ValuMe to continue. / Unlock ValuMe |
| onboarding/screens/CreatePassword.js | ... a backup of your wallet to get back in. | ... of your profile ... |
| credentials/shareResponse.js | an address the wallet cannot read; The wallet cannot answer this request.; ... still in this wallet. | an address ValuMe cannot read; ValuMe cannot answer ...; ... still in this profile. |
| credentials/CredentialDetail.js | This card is no longer in the wallet.; The wallet does not share it. | ... in this profile.; ValuMe does not share it. |
| credentials/ReceiveCredential.js | The wallet cannot check / could not check / allows / could not download / could not read / could not save | ValuMe ... |
| credentials/shareFields.js | The wallet sends it to X.; Then the wallet opens X ...; The wallet only signs. | ValuMe sends ...; Then ValuMe opens ...; ValuMe only signs. |
| credentials/CredentialCard.js | The wallet does not show a code for this pass. | ValuMe does not show ... |
| credentials/ShareRequest.js | This wallet cannot answer ... (2); The wallet could not reach / check / send / read; the wallet does not support; The wallet checked ... | ValuMe ... |
| credentials/ShareRequest.js | No credential (or pass) in this wallet ... (3) | ... in this profile ... |
| credentials/ShareRequest.js | Only these fields leave the wallet. | Only these fields leave ValuMe. |
| credentials/IdentityCheck.js | The wallet could not reach Valu. | ValuMe could not reach Valu. |
| credentials/CredentialsTab.js | The wallet could not read your credentials. Lock and open the profile, then try again. | ValuMe could not read your credentials. Lock ValuMe and open it again, then try again. |
| backup/BackupWaySheet.js, backup/screens/ChooseWay.js | Back up your wallet | Back up your profile |
| backup/useWalletAuth.js, ChipPassword.js, ChooseWay.js, CloudPassword.js | Enter the password of this wallet ... | Enter the password of this profile ... |
| backup/secretLane.js | These words / This key restore(s) your wallet; This text is the secret of your wallet | ... your profile |
| backup/screens/VerifyPhrase.js, ShowSecret.js | Wallet backed up; ... to restore your wallet. | Profile backed up; ... your profile. |
| backup/screens/ChipPassword.js | The phone lock did not open the wallet.; Enter your wallet password ...; Wallet password; Use the wallet password; This wallet was not made from 24 words. | ... did not open ValuMe.; Enter your ValuMe password ...; ValuMe password; Use the ValuMe password; This profile was not made ... |
| backup/screens/CloudPassword.js | Save your wallet backup (prompt title); This wallet has a second key ...; Could not check this wallet ... | Save your profile backup; This profile has ...; ... this profile ... |
| backup/screens/ShowSecret.js | This wallet also has a second key ... | This profile also has ... |
| accounts/ChangePassword.js | The phone lock did not open the wallet.; The wallet is then encrypted with this password. You unlock it with ... | ... did not open ValuMe.; Your profiles are then encrypted with this password. You unlock ValuMe with ... |
| accounts/AccountsContext.js | Create a new wallet; Recover a wallet; You already have this wallet | Create a new profile; Recover a profile; You already have this profile |
| accounts/AccountsContext.js | This removes the profile and its wallet from this phone. You need the recovery phrase to get the wallet back. | This removes the profile from this phone. You need its recovery phrase to get it back. |
| accounts/accountActions.js | The wallet is locked. (Unlock it and try again.) (4); The wallet changed. (Try again.) (4); The wallet opened. Nothing was removed. | ValuMe is locked. ...; The profile changed. ...; ValuMe opened. Nothing was removed. |
| accounts/SecurityScreen.js | ... The wallet is encrypted again with it. | ... Your profiles are encrypted again with it. |
| accounts/accountList.js | your wallet password | your ValuMe password |
| cloud/useCloudStore.js | ... restore your wallet. (2); Import your wallet in a different way. | ... your profile. |
| onboarding/screens/UseFaceId.js (new) | - | Turn on Face ID for ValuMe (prompt title); Face ID did not work. Try again, or skip for now. |

## Kept

| File | Text | Reason |
| --- | --- | --- |
| home/SettingsScreen.js, accounts/AccountTab.js | Old wallet UI | Name of the old interface (Max). |
| accounts/accountList.js | ... its own password from the old wallet. | Means the old interface, as "Old wallet UI". |
| money/parts.js | Send Verus to another wallet user | A wallet of another person, any app; not a profile of this app. |
| backup/chipBackup.js | 'already contains a wallet backup' | Matches a library error message; not shown. |
| logic/password.js | APP_WORDS 'wallet' | Weak-password word list, not shown. |
| theme/contrastPairs.js | old-wallet password | Contrast check notes for the old interface, not shown. |
| Code names, routes, test IDs, comments | LockWallet, wallet-auth-*, createWallet ... | Rule: code keeps its names. |

## Follow-up: src/redesign/unlock/ReturningUser.js (not changed here; claude/lock-screen-a rewrites it)

- 'This removes the profile and its wallet from this phone. You need the recovery phrase to get the wallet back.'
- 'This phone can no longer open the wallet. ... Restore the wallet from your backup.'
- 'This phone has no passcode / screen lock now, so it cannot open the wallet. ... restore the wallet from your backup.'
- 'Restore your wallet' (title)
- 'Open the old wallet UI' (keep: old interface name)

Outside `src/redesign` (not changed, by the rule): the messages of
`src/utils/keychain/deviceLock.js` ("This phone can no longer open the wallet." and others) can reach
the screen through error text.
