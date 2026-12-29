// Screens and rules of the accessibility matrix (`corepack pnpm a11y:matrix`).
// A screen owns source files (a path, or a folder that ends in "/") and the screen names that the
// `where` texts of theme/contrastPairs.js use. A file or a `where` name that no screen owns goes to
// "Shared parts" and the matrix lists it, so this map can be completed.

// Rule levels: WCAG 2.2 success criteria. `top` is the highest level WCAG has for the rule (AAA
// where it exists); `floor` is the gate (AA, or A where WCAG has no AA). Rule 5 is a project rule
// with no WCAG criterion. `tool`: `corepack pnpm a11y` checks it. `hand`: a person checks it.
const RULES = [
  {no: 1, name: 'Text contrast', sc: '1.4.3 AA, 1.4.6 AAA', floor: 'AA', top: 'AAA', tool: true, hand: false},
  {no: 2, name: 'Icon and border contrast', sc: '1.4.11 AA', floor: 'AA', top: 'AA', tool: true, hand: false},
  {no: 3, name: 'Not colour alone', sc: '1.4.1 A', floor: 'A', top: 'A', tool: false, hand: true},
  {no: 4, name: 'Touch area', sc: '2.5.8 AA, 2.5.5 AAA', floor: 'AAA', top: 'AAA', tool: true, hand: false},
  {no: 5, name: 'Text size', sc: 'project rule', floor: 'Min', top: 'Target', tool: true, hand: false},
  {no: 6, name: 'System text size', sc: '1.4.4 AA, 1.4.10 AA', floor: 'AA', top: 'AA', tool: true, hand: true},
  {no: 7, name: 'Line height', sc: '1.4.8 AAA', floor: 'AA', top: 'AAA', tool: true, hand: false},
  {no: 8, name: 'Name, role, state', sc: '4.1.2 A', floor: 'A', top: 'A', tool: true, hand: true},
  {no: 9, name: 'Visible labels', sc: '3.3.2 A', floor: 'A', top: 'A', tool: false, hand: true},
  {no: 10, name: 'Error text', sc: '3.3.1 A, 3.3.3 AA', floor: 'AA', top: 'AA', tool: false, hand: true},
  {no: 11, name: 'Reduce Motion', sc: '2.2.1 A, 2.3.3 AAA', floor: 'A', top: 'AAA', tool: false, hand: true},
  {no: 12, name: 'Gesture has a button', sc: '2.5.1 A, 2.5.7 AA', floor: 'AA', top: 'AA', tool: false, hand: true},
];

const R = 'src/redesign/';
const SCREENS = [
  {id: 'shared', area: 'Shared', name: 'Shared parts (tokens, components, every screen)', files: [`${R}components/`, `${R}theme/`, `${R}credentials/SheetScreen.js`]},

  {id: 'welcome', area: 'Onboarding', name: 'Welcome and first sheet', files: [`${R}onboarding/screens/Welcome.js`, `${R}onboarding/RedesignSplash.js`, `${R}onboarding/TestnetSheet.js`, `${R}onboarding/import/ChooseSheet.js`]},
  {id: 'create-password', area: 'Onboarding', name: 'Create password', files: [`${R}onboarding/screens/CreatePassword.js`]},
  {id: 'name-profile', area: 'Onboarding', name: 'Name your account', files: [`${R}onboarding/screens/NameProfile.js`]},
  {id: 'use-face-id', area: 'Onboarding', name: 'Use Face ID', files: [`${R}onboarding/screens/UseFaceId.js`]},
  {id: 'creating', area: 'Onboarding', name: 'Creating, wallet ready', files: [`${R}onboarding/screens/Creating.js`]},
  {id: 'import-way', area: 'Onboarding', name: 'Recover-way sheet', files: [`${R}onboarding/import/ImportWaySheet.js`]},
  {id: 'import-phrase', area: 'Onboarding', name: 'Import recovery phrase', files: [`${R}onboarding/screens/ImportPhrase.js`]},
  {id: 'import-key', area: 'Onboarding', name: 'Import private key', files: [`${R}onboarding/screens/ImportKey.js`]},
  {id: 'import-cloud', area: 'Onboarding', name: 'Import cloud backup', files: [`${R}onboarding/screens/ImportCloud.js`, `${R}cloud/BackupListSheet.js`]},
  {id: 'import-nfc', area: 'Onboarding', name: 'Import from chip', files: [`${R}onboarding/screens/ImportNfcPassword.js`]},
  {id: 'onboarding-scan', area: 'Onboarding', name: 'Scan QR (onboarding)', files: [`${R}onboarding/screens/ScanQr.js`]},

  {id: 'unlock', area: 'Unlock', name: 'Unlock (sign in)', files: [`${R}unlock/`]},

  {id: 'home', area: 'Home', name: 'Home', files: [`${R}home/HomeScreen.js`, `${R}credentials/HomeRequests.js`]},
  {id: 'home-scan', area: 'Home', name: 'Scan QR (Home)', files: [`${R}credentials/ScanRequest.js`]},
  {id: 'activity', area: 'Home', name: 'Activity', files: [`${R}home/ActivityScreen.js`, `${R}home/ActivityList.js`]},
  {id: 'settings', area: 'Home', name: 'Settings', files: [`${R}home/SettingsScreen.js`]},
  {id: 'tab-bar', area: 'Home', name: 'Tab bar', files: [`${R}home/AndroidTabBar.js`, `${R}home/AndroidTabIcon.js`, `${R}home/HomeShell.js`, `${R}home/tabs.js`, `${R}home/PlaceholderScreen.js`]},

  {id: 'credentials', area: 'Credentials', name: 'Credentials tab', files: [`${R}credentials/CredentialsTab.js`, `${R}credentials/CredentialCard.js`, `${R}credentials/IdentityPill.js`]},
  {id: 'credential-detail', area: 'Credentials', name: 'Credential detail', files: [`${R}credentials/CredentialDetail.js`]},
  {id: 'receive-credential', area: 'Credentials', name: 'Receive credential', files: [`${R}credentials/ReceiveCredential.js`]},
  {id: 'share-request', area: 'Credentials', name: 'Share request', files: [`${R}credentials/ShareRequest.js`, `${R}credentials/shareParts.js`]},
  {id: 'request-sheet', area: 'Credentials', name: 'Request sheet', files: [`${R}requests/`]},

  {id: 'money', area: 'Money', name: 'Money tab', files: [`${R}money/MoneyScreen.js`, `${R}money/parts.js`]},
  {id: 'money-details', area: 'Money', name: 'Money details', files: [`${R}money/MoneyDetailsScreen.js`]},
  {id: 'coin-detail', area: 'Money', name: 'Coin detail', files: [`${R}money/CoinDetailScreen.js`]},
  {id: 'tx-sheet', area: 'Money', name: 'Transaction sheet', files: [`${R}money/TxSheet.js`]},
  {id: 'receive', area: 'Money', name: 'Receive and request', files: [`${R}money/ReceiveSheet.js`]},

  {id: 'account', area: 'Account', name: 'Account tab', files: [`${R}accounts/AccountTab.js`, `${R}accounts/AccountUi.js`, `${R}accounts/AccountsContext.js`]},
  {id: 'manage-accounts', area: 'Account', name: 'Manage accounts', files: [`${R}accounts/ManageAccounts.js`]},
  {id: 'security', area: 'Account', name: 'Security', files: [`${R}accounts/SecurityScreen.js`]},
  {id: 'change-password', area: 'Account', name: 'Change password', files: [`${R}accounts/ChangePassword.js`]},

  {id: 'backup-way', area: 'Backup', name: 'Backup way', files: [`${R}backup/BackupWaySheet.js`, `${R}backup/screens/ChooseWay.js`]},
  {id: 'backup-phrase', area: 'Backup', name: 'Backup phrase (show, write, verify, done)', files: [`${R}backup/screens/ShowSecret.js`, `${R}backup/screens/WritePhrase.js`, `${R}backup/screens/VerifyPhrase.js`, `${R}backup/screens/BackupDone.js`]},
  {id: 'backup-cloud', area: 'Backup', name: 'Backup to cloud', files: [`${R}backup/screens/CloudPassword.js`, `${R}backup/screens/CloudSaving.js`]},
  {id: 'backup-chip', area: 'Backup', name: 'Backup to chip', files: [`${R}backup/screens/ChipPassword.js`]},
];

// The screen name in a `where` text of theme/contrastPairs.js (the part before ":" of each "; "
// segment) -> screen ids. A name that starts with "Android" is for Android only.
const WHERE = {
  'All screens': ['shared'],
  'All forms': ['shared'],
  Sheets: ['shared'],
  Onboarding: ['shared'],
  'Onboarding, Backup': ['shared'],
  'Text links (ValuButton TextLink) on screens and sheets': ['shared'],
  'close circle on a tall sheet': ['shared'],
  Android: ['shared'],
  'Android tab bar': ['tab-bar'],
  Account: ['account'],
  'Account card': ['account'],
  'Account tile outline': ['account', 'manage-accounts'],
  'Coin detail': ['coin-detail'],
  'Create password': ['create-password'],
  'Create password footnote': ['create-password'],
  Home: ['home'],
  'Home Scan QR': ['home-scan'],
  'Import cloud, NFC password': ['import-cloud', 'import-nfc'],
  'Import recovery phrase, Backup words': ['import-phrase', 'backup-phrase'],
  'Import way sheet': ['import-way'],
  'Manage accounts': ['manage-accounts'],
  'Manage profiles': ['manage-accounts'],
  Money: ['money'],
  'Money details, Coin detail': ['money-details', 'coin-detail'],
  'Name profile': ['name-profile'],
  'Name profile, Import key, Import cloud, NFC password, password pill, phrase words': ['name-profile', 'import-key', 'import-cloud', 'import-nfc', 'shared', 'import-phrase'],
  'Onboarding Scan QR': ['onboarding-scan'],
  'Receive amount, old-wallet password': ['receive', 'account'],
  'Scan QR': ['onboarding-scan', 'home-scan'],
  'Share request': ['share-request'],
  'Sign in, passwords, Receive amount': ['unlock', 'create-password', 'receive'],
  'Transaction sheet': ['tx-sheet'],
  'Welcome, Name profile': ['welcome', 'name-profile'],
  'copy button (transaction sheet)': ['tx-sheet'],
  'refusal box': ['receive-credential', 'share-request'],
};

module.exports = {RULES, SCREENS, WHERE};
