// The look of a profile, set on Customize your profile ("I'm new to Valu", Max 2026-12-15): the
// shown name, the icon (emoji and colour), the photo and the free ValuID claimed there
// (credentials/freeValuId.js: {fqn, identityAddress, network, status 'registering' | 'registered'}). One record per account hash. It holds no
// key material. The stored profile name (account.id) stays the key of the wallet records; the look
// changes only what the app shows (accounts/accountList.js profileShown).
// The photo is a copy of the picked image in the app's Documents folder. The record keeps only the
// file name: on iOS the path of the app folder changes with an app update.
// Account hashes come from profile names: clearProfileLook (account removal, name reuse) drops the
// record and the photo, so a new profile with an old name starts clean.
import {useEffect, useState} from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import RNFS from 'react-native-fs';

const keyFor = accountHash => `valu.redesign.profile.${accountHash}`;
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

const valuIdOf = id =>
  id && typeof id === 'object' && typeof id.fqn === 'string' && typeof id.identityAddress === 'string'
    ? {
        fqn: id.fqn,
        label: typeof id.label === 'string' ? id.label : null,
        identityAddress: id.identityAddress,
        network: id.network === 'VRSCTEST' ? 'VRSCTEST' : 'VRSC',
        status: id.status === 'registered' ? 'registered' : 'registering',
      }
    : null;

const lookOf = record =>
  record && typeof record === 'object'
    ? {
        name: typeof record.name === 'string' ? record.name : null,
        icon: record.icon && typeof record.icon === 'object' ? record.icon : null,
        photo: photoUriOf(record.photo),
        valuId: valuIdOf(record.valuId),
      }
    : null;

// null when there is no record or it does not read (the app then shows the stored name and the
// placeholders).
export async function readProfileLook(accountHash) {
  if (!accountHash) return null;
  try {
    const raw = await AsyncStorage.getItem(keyFor(accountHash));
    const look = lookOf(raw ? JSON.parse(raw) : null);
    cache.set(accountHash, look);
    return look;
  } catch (e) {
    return null;
  }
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

// look: {name, icon, photo (URI or null), valuId (or null)}. Throws on a failed write: the caller
// says it and keeps the screen, so the user's choice is not lost without a word.
export async function saveProfileLook(accountHash, look) {
  const photo = look?.photo ? fileOfUri(look.photo) : null;
  const record = {
    name: typeof look?.name === 'string' ? look.name : null,
    icon: look?.icon ? {emoji: look.icon.emoji, color: look.icon.color} : null,
    photo,
    valuId: valuIdOf(look?.valuId),
  };
  await AsyncStorage.setItem(keyFor(accountHash), JSON.stringify(record));
  cache.set(accountHash, lookOf(record));
  notify();
  await removeOtherPhotos(accountHash, photo);
}

// The ID of the look is on the chain now. Never throws (the next check asks again).
export async function markValuIdRegistered(accountHash, identityAddress) {
  try {
    const raw = await AsyncStorage.getItem(keyFor(accountHash));
    const record = raw ? JSON.parse(raw) : null;
    if (!record?.valuId || record.valuId.identityAddress !== identityAddress) return;
    const next = {...record, valuId: {...record.valuId, status: 'registered'}};
    await AsyncStorage.setItem(keyFor(accountHash), JSON.stringify(next));
    cache.set(accountHash, lookOf(next));
    notify();
  } catch (e) {
    // Shown as registering until the next check.
  }
}

// Account removed, or its name used for a new profile. Throws on a failed delete of the record (the
// caller's cleanup stops before a wallet is made); the photo files go with no error.
export async function clearProfileLook(accountHash) {
  if (!accountHash) return;
  cache.delete(accountHash);
  if ((await AsyncStorage.getItem(keyFor(accountHash))) != null) await AsyncStorage.removeItem(keyFor(accountHash));
  notify();
  await removeOtherPhotos(accountHash, null);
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
