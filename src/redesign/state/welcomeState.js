// First-run record for the new Home: how the wallet was made and when (the Activity row "Profile
// created"). It holds no key material. One record per account hash. The welcome card it once
// served is gone (Max, 2026-12-17); an older record may still hold `dismissed`, which nothing reads.
import AsyncStorage from '@react-native-async-storage/async-storage';

const keyFor = accountHash => `valu.redesign.welcome.${accountHash}`;

// kind: 'created' | 'imported' | 'restored'. 'restored' = a cloud restore (Activity row "Profile
// restored"); backupAt (ms) is the date of the backup that was opened, left out when it is unknown.
// A phrase, key, QR code or chip import stays 'imported'.
export async function recordWalletMade(accountHash, kind, {backupAt} = {}) {
  try {
    const record = {kind, at: Date.now()};
    if (kind === 'restored' && Number.isFinite(backupAt)) record.backupAt = backupAt;
    await AsyncStorage.setItem(keyFor(accountHash), JSON.stringify(record));
  } catch (e) {
    // Optional; a failed write only leaves out the Activity row.
  }
}

export async function readWelcome(accountHash) {
  try {
    const raw = await AsyncStorage.getItem(keyFor(accountHash));
    return raw ? JSON.parse(raw) : null;
  } catch (e) {
    return null;
  }
}

// Account removed (R1): its record goes with it.
export async function removeWelcome(accountHash) {
  await AsyncStorage.removeItem(keyFor(accountHash));
}

// The Activity row of the record: title and second line, or null (no record, a kind this build does
// not know). "Profile created" and "Profile imported" are on this phone; a cloud restore says which
// backup it came from, by its date in the phone's language ("12 Dec 2026").
export function walletActivityCopy(welcome) {
  switch (welcome?.kind) {
    case 'created':
      return {title: 'Profile created', body: 'On this phone'};
    case 'imported':
      return {title: 'Profile imported', body: 'On this phone'};
    case 'restored': {
      const date = backupDateLabel(welcome.backupAt);
      return {title: 'Profile restored', body: date ? `From your cloud backup of ${date}` : 'From your cloud backup'};
    }
    default:
      return null;
  }
}

// Same short form as the credential dates ("12 Dec 2026"), in the phone's time zone; null when the
// date is not a time.
export function backupDateLabel(at) {
  if (!Number.isFinite(at)) return null;
  const date = new Date(at);
  if (!Number.isFinite(date.getTime())) return null;
  return date.toLocaleDateString(undefined, {year: 'numeric', month: 'short', day: 'numeric'});
}

// "Just now", "5 min ago", "3 h ago", then the date.
export function timeAgo(at, now = Date.now()) {
  const minutes = Math.floor((now - at) / 60000);
  if (minutes < 1) return 'Just now';
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  return new Date(at).toLocaleDateString();
}
