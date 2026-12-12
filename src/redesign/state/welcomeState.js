// First-run record for the new Home: how the wallet was made, when, and whether the welcome card
// was dismissed. It holds no key material. One record per account hash.
import AsyncStorage from '@react-native-async-storage/async-storage';

const keyFor = accountHash => `valu.redesign.welcome.${accountHash}`;

// The record as last read or written in this run (null: none), so Home has it in its first frame.
// Filled at app start for every stored account (preloadWelcome) and by every read and write here.
const known = new Map();
export const peekWelcome = accountHash => (known.has(accountHash) ? known.get(accountHash) : undefined);

// One read of every account's record, at app start (VerusMobile, with the other start-up reads).
// A record that does not parse stays unknown: Home then reads it as before.
export async function preloadWelcome(accountHashes) {
  const hashes = (accountHashes || []).filter(Boolean);
  if (hashes.length === 0) return;
  try {
    for (const [key, raw] of await AsyncStorage.multiGet(hashes.map(keyFor))) {
      const hash = key.slice(keyFor('').length);
      if (known.has(hash)) continue;
      try {
        known.set(hash, raw ? JSON.parse(raw) : null);
      } catch (e) {}
    }
  } catch (e) {
    // Home reads the record itself.
  }
}

// kind: 'created' | 'imported'
export async function recordWalletMade(accountHash, kind) {
  try {
    const record = {kind, at: Date.now(), dismissed: false};
    await AsyncStorage.setItem(keyFor(accountHash), JSON.stringify(record));
    known.set(accountHash, record);
  } catch (e) {
    // The welcome card is optional; a failed write only hides it.
  }
}

export async function readWelcome(accountHash) {
  try {
    const raw = await AsyncStorage.getItem(keyFor(accountHash));
    const record = raw ? JSON.parse(raw) : null;
    known.set(accountHash, record);
    return record;
  } catch (e) {
    return null;
  }
}

export async function dismissWelcome(accountHash) {
  const current = await readWelcome(accountHash);
  if (!current) return;
  try {
    const record = {...current, dismissed: true};
    await AsyncStorage.setItem(keyFor(accountHash), JSON.stringify(record));
    known.set(accountHash, record);
  } catch (e) {}
}

// Account removed (R1): its record goes with it.
export async function removeWelcome(accountHash) {
  known.delete(accountHash);
  await AsyncStorage.removeItem(keyFor(accountHash));
  known.set(accountHash, null);
}

export const __resetWelcomeForTests = () => known.clear();

// "Just now", "5 min ago", "3 h ago", then the date.
export function timeAgo(at, now = Date.now()) {
  const minutes = Math.floor((now - at) / 60000);
  if (minutes < 1) return 'Just now';
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  return new Date(at).toLocaleDateString();
}
