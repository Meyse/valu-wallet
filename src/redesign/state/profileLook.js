// The look of a profile, set on Customize your profile ("I'm new to Valu", Max 2026-12-15): the
// shown name, the icon (emoji and colour) and the photo, and, in a record of its own, the free
// ValuID chosen on Create your Valu ID (credentials/freeValuId.js; claimed at Creating by
// state/valuIdClaim.js: {fqn, label, identityAddress, network, status, refusal, claimedAt}). One
// record of each per account hash. They hold no key material. The stored profile name (account.id) stays the key of the wallet records; the look
// changes only what the app shows (accounts/accountList.js profileShown).
// The photo is a copy of the picked image in the app's Documents folder. The record keeps only the
// file name: on iOS the path of the app folder changes with an app update.
// Account hashes come from profile names: clearProfileLook (account removal, name reuse) drops the
// record and the photo, so a new profile with an old name starts clean.
import {useEffect, useState} from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import RNFS from 'react-native-fs';
import {clearProfileTabImages} from '../home/useProfileTabImages';
import {oneIdMarksKey} from './oneIdMarks';

const keyFor = accountHash => `valu.redesign.profile.${accountHash}`;
// The free ValuID of the profile has its own record (state/valuIdClaim.js writes it in the
// background while the user is on the onboarding screens): a save of the look never overwrites it.
const idKeyFor = accountHash => `valu.redesign.valuid.${accountHash}`;
const photoDir = () => `${RNFS.DocumentDirectoryPath}/profilePhotos`;
const FILE_RE = /^[0-9a-f]{8,128}-\d+\.jpg$/;

// accountHash -> look ({name, icon, photo} with photo as a file URI) | null (no record)
const cache = new Map();
const listeners = new Set();
const notify = () => listeners.forEach(fn => fn());

const plainPath = uri => String(uri ?? '').replace(/^file:\/\//, '');
export const photoUriOf = file => (typeof file === 'string' && FILE_RE.test(file) ? `file://${photoDir()}/${file}` : null);
const fileOfUri = uri => {
  const path = plainPath(uri);
  const dir = `${photoDir()}/`;
  if (!path.startsWith(dir)) return null;
  const file = path.slice(dir.length);
  return FILE_RE.test(file) ? file : null;
};

// Status of a free ValuID: 'claiming' (the claim runs, or the app stopped during it: the chain
// check decides), 'registering' (the server accepted it), 'registered' (on chain), 'refused' (the
// claim was refused: `refusal` says why, freeValuId.js ID_REFUSALS), 'failed' (not on chain in
// time, valuIdClaim.js).
export const VALU_ID_STATUSES = ['claiming', 'registering', 'registered', 'refused', 'failed'];
// The statuses that show the ID (it is or may become the profile's).
export const VALU_ID_SHOWN = ['claiming', 'registering', 'registered'];
// The statuses that the app keeps checking on the chain.
export const VALU_ID_PENDING = ['claiming', 'registering'];
// The provisioning job states of a pending ID that the record keeps (see valuIdOf `server`).
export const SERVER_JOBS = ['none', 'committed', 'registered'];

export const valuIdOf = id =>
  id && typeof id === 'object' && typeof id.fqn === 'string' && typeof id.identityAddress === 'string'
    ? {
        fqn: id.fqn,
        label: typeof id.label === 'string' ? id.label : null,
        identityAddress: id.identityAddress,
        network: id.network === 'VRSCTEST' ? 'VRSCTEST' : 'VRSC',
        status: VALU_ID_STATUSES.includes(id.status) ? id.status : 'registering',
        refusal: id.status === 'refused' && typeof id.refusal === 'string' ? id.refusal : null,
        // QA only, never shown: the server's reason (sanitized, 200 characters) of a refused or failed claim.
        cause: (id.status === 'refused' || id.status === 'failed') && typeof id.cause === 'string' ? id.cause.slice(0, 200) : null,
        // When the claim started (ms): a pending ID that the chain never shows fails after a time.
        claimedAt: Number.isFinite(id.claimedAt) ? id.claimedAt : null,
        // Registered and linked to the profile (its VerusIDs: Receive pass, Share request).
        linked: id.status === 'registered' && id.linked === true,
        // Linked, but the pending entry, its notification or the wallet refresh is still to do.
        cleanup: id.status === 'registered' && id.linked === true && id.cleanup === true,
        // A claim: whether the provisioning request may have gone out (false: it never did, the
        // claim can be tried again). A record without the field counts as sent.
        sent: id.sent !== false,
        // A pending ID: the provisioning job the Valu server last reported for the profile
        // (valuIdClaim.js readProvisioning): 'none' (no job), 'committed', 'registered', or null
        // (not read yet).
        server: VALU_ID_PENDING.includes(id.status) && SERVER_JOBS.includes(id.server) ? id.server : null,
        // A registered ID: its "ready" row was shown on Home once, or closed (the row then goes;
        // credentials/valuIdRow.js homeValuIdRow).
        seen: id.status === 'registered' && id.seen === true,
        // A registered ID: when the app found it on the chain (ms), for its Activity row.
        readyAt: id.status === 'registered' && Number.isFinite(id.readyAt) ? id.readyAt : null,
        // A registered ID that the chain search found for a restored or recovered profile
        // (state/valuIdSearch.js), not claimed on this phone: Home and Activity say "Valu ID found".
        found: id.status === 'registered' && id.found === true,
      }
    : null;

// idRecord: the ID record (its own key), or undefined to use an ID kept in the look record (a
// record of round 1 kept it there).
const lookOf = (record, idRecord) => {
  const valuId = valuIdOf(idRecord !== undefined ? idRecord : record?.valuId);
  if (!(record && typeof record === 'object') && !valuId) return null;
  const r = record && typeof record === 'object' ? record : {};
  return {
    name: typeof r.name === 'string' ? r.name : null,
    icon: r.icon && typeof r.icon === 'object' ? r.icon : null,
    photo: photoUriOf(r.photo),
    valuId,
    // "I'm new to Valu" went on without an ID (Skip on Create a Valu@ address): Home offers
    // "Create your Valu ID" while the profile has no ID.
    idOffer: r.idOffer === true,
    // Who set the offer: 'search' (the chain search found no Valu ID for a restored or recovered
    // profile, state/valuIdSearch.js; it looks once more at each app start), else null (Skip).
    idOfferFrom: r.idOffer === true && r.idOfferFrom === 'search' ? 'search' : null,
  };
};

const readJson = async key => {
  const raw = await AsyncStorage.getItem(key);
  return raw ? JSON.parse(raw) : null;
};

// The ID record, or undefined when there is none (then the look record's ID counts).
const readIdRecord = async accountHash => {
  const id = await readJson(idKeyFor(accountHash));
  return id == null ? undefined : id;
};

// null when there is no record or it does not read (the app then shows the stored name and the
// placeholders).
export async function readProfileLook(accountHash) {
  if (!accountHash) return null;
  return queued(() => readLookNow(accountHash));
}

async function readLookNow(accountHash) {
  try {
    const look = lookOf(await readJson(keyFor(accountHash)), await readIdRecord(accountHash));
    cache.set(accountHash, look);
    return look;
  } catch (e) {
    return null;
  }
}

// The shown name of a profile's look (a rename), or null when it has none. Throws when the storage
// does not read, so a name check never takes a renamed profile for one shown by its stored name. A
// record that does not parse shows as no look (lookOf), so it counts as no name here too.
export async function readProfileNameStrict(accountHash) {
  const raw = await AsyncStorage.getItem(keyFor(accountHash));
  let record = null;
  try {
    record = raw ? JSON.parse(raw) : null;
  } catch (e) {
    return null;
  }
  return typeof record?.name === 'string' && record.name.trim().length > 0 ? record.name : null;
}

// The free ValuID of a profile (valuIdOf form) or null. Throws when the storage does not read (a
// claim must not start on a guess).
export async function readValuIdStrict(accountHash) {
  if (!accountHash) return null;
  const id = await readIdRecord(accountHash);
  if (id !== undefined) return valuIdOf(id);
  return valuIdOf((await readJson(keyFor(accountHash)))?.valuId);
}

// As readValuIdStrict, null when the storage does not read.
export async function readValuId(accountHash) {
  try {
    return await readValuIdStrict(accountHash);
  } catch (e) {
    return null;
  }
}

// Writes of the look and of the ID record, and the reads that fill the cache, run one after the
// other: a claim, a chain check and a save of the look can end together, and the cache must show
// what was written last.
let queue = Promise.resolve();
const queued = fn => {
  const run = queue.then(fn, fn);
  queue = run.catch(() => {});
  return run;
};

// Sets the free ValuID of a profile. change: the new ID record, or a function of the current one
// (valuIdOf form or null) that returns the new one, or undefined for no change. Throws on a failed
// write.
export function writeValuId(accountHash, change) {
  return queued(async () => {
    const before = await readValuIdStrict(accountHash);
    const next = typeof change === 'function' ? change(before) : change;
    if (next === undefined) return before;
    const id = valuIdOf(next);
    if (id) await AsyncStorage.setItem(idKeyFor(accountHash), JSON.stringify(id));
    else await AsyncStorage.removeItem(idKeyFor(accountHash));
    const record = await readJson(keyFor(accountHash)).catch(() => null);
    cache.set(accountHash, lookOf(record, id ?? null));
    notify();
    return id;
  });
}

// Copies a picked image (a file URI of the image picker, in a temporary folder) into the photo
// folder. Returns the URI of the copy. The copy belongs to no record until saveProfileLook keeps it.
export async function keepPickedPhoto(accountHash, uri) {
  if (!/^[0-9a-f]{8,128}$/.test(String(accountHash ?? ''))) throw new Error('No profile.');
  const dir = photoDir();
  if (!(await RNFS.exists(dir))) await RNFS.mkdir(dir);
  const file = `${accountHash}-${Date.now()}.jpg`;
  await RNFS.copyFile(plainPath(uri), `${dir}/${file}`);
  return photoUriOf(file);
}

// Removes a copy that the user did not keep (a second pick, or Back before saving). Never throws.
export async function discardPhoto(uri) {
  const file = fileOfUri(uri);
  if (!file) return;
  try {
    await RNFS.unlink(`${photoDir()}/${file}`);
  } catch (e) {
    // Gone already, or it stays as an unused file until the profile is removed.
  }
}

// The other photo files of this profile (earlier picks): removed after a save. Never throws.
async function removeOtherPhotos(accountHash, keep) {
  try {
    const dir = photoDir();
    if (!(await RNFS.exists(dir))) return;
    const items = await RNFS.readDir(dir);
    await Promise.all(
      items
        .filter(item => item.name.startsWith(`${accountHash}-`) && item.name !== keep)
        .map(item => RNFS.unlink(item.path).catch(() => {})),
    );
  } catch (e) {
    // Only disk space is lost.
  }
}

// look: {name, icon, photo (URI or null)}. The free ValuID is not part of it (writeValuId).
// Throws on a failed write: the caller says it and keeps the screen, so the user's choice is not
// lost without a word.
export function saveProfileLook(accountHash, look) {
  return queued(() => saveLookNow(accountHash, look));
}

async function saveLookNow(accountHash, look) {
  const photo = look?.photo ? fileOfUri(look.photo) : null;
  const record = {
    name: typeof look?.name === 'string' ? look.name : null,
    icon: look?.icon ? {emoji: look.icon.emoji, color: look.icon.color} : null,
    photo,
  };
  // The offer of a Valu ID (setValuIdOffer) stays with the look. A failed read fails the save (the
  // screen says it and the user tries again), so the offer is never dropped; a record that does
  // not parse counts as none.
  const raw = await AsyncStorage.getItem(keyFor(accountHash));
  let before = null;
  try {
    before = raw ? JSON.parse(raw) : null;
  } catch (e) {
    before = null;
  }
  if (before?.idOffer === true) record.idOffer = true;
  if (before?.idOffer === true && before.idOfferFrom === 'search') record.idOfferFrom = 'search';
  // A record of round 1 kept the ID inside the look: move it to its own record first.
  const id = await readValuIdStrict(accountHash);
  if (id && (await readIdRecord(accountHash)) === undefined) await AsyncStorage.setItem(idKeyFor(accountHash), JSON.stringify(id));
  await AsyncStorage.setItem(keyFor(accountHash), JSON.stringify(record));
  cache.set(accountHash, lookOf(record, id));
  notify();
  await removeOtherPhotos(accountHash, photo);
}

// Rename (Profile tab, Profile name; Max 2026-12-17): sets only the shown name of the look. The
// stored name (account.id) and its hash, the key of the keys, the credentials file, the Valu ID
// record, the backup and lock records, never change, so nothing moves. The icon, colour, photo and
// the ID offer stay as stored (the record is read again inside the write queue and only `name` is
// replaced; a photo file is never touched). A profile with no look yet (made before the look
// existed) gets a record with the name only: its icon stays the placeholder of its hash. Throws on a
// failed read or write: the caller says it and keeps the screen; nothing was changed then.
export function renameProfileLook(accountHash, name) {
  if (!accountHash) return Promise.reject(new Error('No profile.'));
  if (typeof name !== 'string' || name.trim().length === 0) return Promise.reject(new Error('No name.'));
  return queued(async () => {
    const raw = await AsyncStorage.getItem(keyFor(accountHash));
    let before = null;
    try {
      before = raw ? JSON.parse(raw) : null;
    } catch (e) {
      // A record that does not parse shows as no look (lookOf): the name is all it gets.
      before = null;
    }
    const record = {...(before && typeof before === 'object' && !Array.isArray(before) ? before : {}), name};
    await AsyncStorage.setItem(keyFor(accountHash), JSON.stringify(record));
    // The ID record is not written here; a failed read of it keeps the ID the app showed.
    let look;
    try {
      look = lookOf(record, await readIdRecord(accountHash));
    } catch (e) {
      look = {...lookOf(record, null), valuId: cache.get(accountHash)?.valuId ?? null};
    }
    cache.set(accountHash, look);
    notify();
    return name;
  });
}

// Edit profile (Profile tab, Max 2026-12-17): sets the shown name, the icon and the photo of the
// look in one write. As renameProfileLook, the stored name (account.id) and its hash never change,
// and the other fields of the record (the ID offer) stay. change: {name, icon, photo}; a field left
// out (undefined) keeps the stored value; photo null removes the photo (the letter placeholder
// shows). The photo is a copy of keepPickedPhoto; the other photo files of the profile go after the
// write. Throws on a failed read or write: nothing was changed then.
export function editProfileLook(accountHash, change = {}) {
  if (!accountHash) return Promise.reject(new Error('No profile.'));
  const {name, icon, photo} = change;
  if (name !== undefined && (typeof name !== 'string' || name.trim().length === 0)) return Promise.reject(new Error('No name.'));
  const photoFile = photo ? fileOfUri(photo) : null;
  if (photo && !photoFile) return Promise.reject(new Error('No photo.'));
  return queued(async () => {
    const raw = await AsyncStorage.getItem(keyFor(accountHash));
    let before = null;
    try {
      before = raw ? JSON.parse(raw) : null;
    } catch (e) {
      before = null;
    }
    const record = {...(before && typeof before === 'object' && !Array.isArray(before) ? before : {})};
    if (name !== undefined) record.name = name;
    if (icon !== undefined) record.icon = icon ? {emoji: icon.emoji, color: icon.color} : null;
    if (photo !== undefined) record.photo = photoFile;
    await AsyncStorage.setItem(keyFor(accountHash), JSON.stringify(record));
    let look;
    try {
      look = lookOf(record, await readIdRecord(accountHash));
    } catch (e) {
      look = {...lookOf(record, null), valuId: cache.get(accountHash)?.valuId ?? null};
    }
    cache.set(accountHash, look);
    notify();
    if (photo !== undefined) await removeOtherPhotos(accountHash, photoFile);
    return look;
  });
}

// "I'm new to Valu" without an ID (Skip): Home offers "Create your Valu ID" (credentials/
// valuIdRow.js valuIdOfferRow) until the profile has an ID record. Never throws (no offer then).
// from: 'search' when the chain search found no Valu ID for the profile (state/valuIdSearch.js).
// when (optional): a check inside the write queue; false writes nothing (the search's profile is no
// longer open, or the profile has an ID record now).
// Resolves to true when the offer was written, else false.
export async function setValuIdOffer(accountHash, {from = null, when = null} = {}) {
  if (!accountHash) return false;
  try {
    return await queued(async () => {
      if (when && !(await when())) return false;
      const record = (await readJson(keyFor(accountHash))) ?? {};
      const next = {...record, idOffer: true};
      if (from === 'search') next.idOfferFrom = 'search';
      else delete next.idOfferFrom;
      await AsyncStorage.setItem(keyFor(accountHash), JSON.stringify(next));
      cache.set(accountHash, lookOf(next, await readIdRecord(accountHash)));
      notify();
      return true;
    });
  } catch (e) {
    // Home shows no offer; the Profile tab and Add account still lead to a Valu ID later.
    return false;
  }
}

// The offer of a Valu ID in the look record: {idOffer, idOfferFrom} (lookOf form). Throws when the
// storage does not read (the chain search must not start on a guess); a record that does not parse
// counts as no offer.
export async function readValuIdOfferStrict(accountHash) {
  const raw = await AsyncStorage.getItem(keyFor(accountHash));
  let record = null;
  try {
    record = raw ? JSON.parse(raw) : null;
  } catch (e) {
    record = null;
  }
  const look = lookOf(record && typeof record === 'object' ? record : {}, null);
  return {idOffer: look.idOffer, idOfferFrom: look.idOfferFrom};
}

// The ID of the profile is on the chain now (linked: also linked to the profile). Never throws
// (the next check asks again).
// cleanup: the link's cleanup is still to do (true) or done (false).
export async function markValuIdRegistered(accountHash, identityAddress, {linked = false, cleanup = false} = {}) {
  try {
    await writeValuId(accountHash, id =>
      id && id.identityAddress === identityAddress && (VALU_ID_PENDING.includes(id.status) || (id.status === 'registered' && (!id.linked || id.cleanup)))
        ? {
            ...id,
            status: 'registered',
            linked: linked || id.linked === true,
            cleanup: (linked || id.linked === true) && cleanup,
            // Set once, when the ID turns registered; a later link or cleanup keeps it (an ID
            // registered by an earlier build keeps none: Activity then uses the claim time).
            readyAt: id.status === 'registered' ? (Number.isFinite(id.readyAt) ? id.readyAt : null) : Date.now(),
          }
        : undefined,
    );
  } catch (e) {
    // Shown as registering until the next check.
  }
}

// Called with the account hash when its records are cleared (state/valuIdSearch.js forgets the
// profile's chain answer). Returns the undo.
const clearedListeners = new Set();
export const onProfileLookCleared = fn => {
  clearedListeners.add(fn);
  return () => clearedListeners.delete(fn);
};

// Account removed, or its name used for a new profile. Throws on a failed delete of the record (the
// caller's cleanup stops before a wallet is made); the photo files go with no error.
export async function clearProfileLook(accountHash) {
  if (!accountHash) return;
  await queued(() => clearLookNow(accountHash));
}

async function clearLookNow(accountHash) {
  cache.delete(accountHash);
  if ((await AsyncStorage.getItem(keyFor(accountHash))) != null) await AsyncStorage.removeItem(keyFor(accountHash));
  if ((await AsyncStorage.getItem(idKeyFor(accountHash))) != null) await AsyncStorage.removeItem(idKeyFor(accountHash));
  // The one-per-app marks of the restore search (state/oneIdMarks.js).
  if ((await AsyncStorage.getItem(oneIdMarksKey(accountHash))) != null) await AsyncStorage.removeItem(oneIdMarksKey(accountHash));
  clearedListeners.forEach(fn => {
    try {
      fn(accountHash);
    } catch (e) {
      // A listener never stops the removal.
    }
  });
  notify();
  await removeOtherPhotos(accountHash, null);
  // The iOS Profile tab images may hold this profile's photo (Astra review). Never throws.
  await clearProfileTabImages();
}

// The looks of these profiles: {[accountHash]: look}. Reads each one once, then follows saves.
export function useProfileLooks(accountHashes = []) {
  const key = (accountHashes ?? []).filter(Boolean).join(',');
  const [looks, setLooks] = useState(() => {
    const out = {};
    (accountHashes ?? []).forEach(h => cache.get(h) && (out[h] = cache.get(h)));
    return out;
  });
  useEffect(() => {
    let alive = true;
    const hashes = key ? key.split(',') : [];
    const fromCache = () => {
      const out = {};
      hashes.forEach(h => cache.get(h) && (out[h] = cache.get(h)));
      return out;
    };
    const load = () => {
      Promise.all(hashes.filter(h => !cache.has(h)).map(readProfileLook)).then(() => alive && setLooks(fromCache()));
    };
    const onChange = () => alive && setLooks(fromCache());
    listeners.add(onChange);
    load();
    return () => {
      alive = false;
      listeners.delete(onChange);
    };
  }, [key]);
  return looks;
}

export const useProfileLook = accountHash => useProfileLooks(accountHash ? [accountHash] : [])[accountHash] ?? null;

// Tests: a new app start.
export const resetProfileLookCache = () => cache.clear();
