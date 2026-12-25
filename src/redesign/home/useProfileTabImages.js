// iOS Profile tab icon (Option B, Max 2026-12-16): the look of the open profile, drawn into two PNG
// files (profileTabDraw.js): the look, and the look with the ring for the selected tab. The system
// tab bar takes image files, not views. tabs.js chooses what to draw and names the files.
// Until the files exist, or when they cannot be made, the tab keeps the letter symbol: a failure is
// cosmetic (no funds, keys or records involved) and the next look change tries again.
// The files live in the app's Caches folder; iOS may clear it, so each look checks that its files
// are still there before it uses them. Only the files of the shown look stay.
import {useEffect, useState} from 'react';
import {PixelRatio} from 'react-native';
import RNFS from 'react-native-fs';
import {POINTS, drawProfileTab} from './profileTabDraw';
import {profileTabFiles, profileTabKey, profileTabSpec} from './tabs';

const dirOf = () => `${RNFS.CachesDirectoryPath}/profileTab`;

// key -> {key, plain, selected}: the images made in this app run.
const made = new Map();
// key -> the look it shows. A look has one key per ring colour (dark, light); both stay while the look
// is shown, so a quick change of the phone setting and back (iOS also does one for the app switcher)
// never leaves the tab without its images.
const lookOf = new Map();
const lookKey = (spec, scale) => profileTabKey(spec, {ring: null, scale});
// clearProfileTabImages removed the files: the shown tab makes its images again.
let generation = 0;
const listeners = new Set();

// The pixel scale of the images: the screen's, 2 or 3 (every iOS phone the app runs on).
export const tabScale = () => Math.min(3, Math.max(2, Math.round(PixelRatio.get())));

const sourceOf = (file, scale) => ({uri: `file://${dirOf()}/${file}`, width: POINTS, height: POINTS, scale});

// Makes run one after the other: a make that ends late never removes the files of a newer one.
let queue = Promise.resolve();
const queued = fn => {
  const run = queue.then(fn, fn);
  queue = run.catch(() => {});
  return run;
};

// The Skia of the app. Loaded here, not at the top: tests of the tab bar run without it.
const appSkia = () => require('@shopify/react-native-skia').Skia;

// spec: profileTabSpec. Resolves to {key, plain, selected} (image sources), rejects when the images
// cannot be made. skia: for tests.
export function makeProfileTabImages(spec, {ring, scale}, skia = null) {
  const key = profileTabKey(spec, {ring, scale});
  return queued(async () => {
    const files = profileTabFiles(key);
    const dir = dirOf();
    const images = {key, plain: sourceOf(files.plain, scale), selected: sourceOf(files.selected, scale)};
    if (!((await RNFS.exists(`${dir}/${files.plain}`)) && (await RNFS.exists(`${dir}/${files.selected}`)))) {
      const Skia = skia ?? appSkia();
      let photo = null;
      if (spec.kind === 'photo') {
        photo = Skia.Image.MakeImageFromEncoded(await Skia.Data.fromURI(spec.photo));
        if (!photo) throw new Error('photo');
      }
      const plain = drawProfileTab(Skia, spec, {scale, photo});
      const selected = drawProfileTab(Skia, spec, {scale, photo, ring});
      if (!plain || !selected) throw new Error('draw');
      if (!(await RNFS.exists(dir))) await RNFS.mkdir(dir);
      // Both files before the tab uses either.
      await RNFS.writeFile(`${dir}/${files.selected}`, selected, 'base64');
      await RNFS.writeFile(`${dir}/${files.plain}`, plain, 'base64');
    }
    made.set(key, images);
    lookOf.set(key, lookKey(spec, scale));
    await removeOthers(dir, lookOf.get(key));
    return images;
  });
}

// The files of other looks (an earlier look, another profile). Never throws: only disk space is lost.
async function removeOthers(dir, look) {
  try {
    const items = await RNFS.readDir(dir);
    const kept = new Set([...lookOf].filter(([, of]) => of === look).flatMap(([key]) => Object.values(profileTabFiles(key))));
    await Promise.all(items.filter(item => !kept.has(item.name)).map(item => RNFS.unlink(item.path).catch(() => {})));
    for (const key of [...made.keys()]) {
      const files = profileTabFiles(key);
      if (kept.has(files.plain)) continue;
      made.delete(key);
      lookOf.delete(key);
    }
  } catch (e) {
    // Left for the next make.
  }
}

// A profile was removed (state/profileLook.js clearProfileLook): its photo may be in a tab image.
// Removes every tab image (only the shown look's are kept anyway); the shown tab draws its look
// again. Never throws.
export function clearProfileTabImages() {
  return queued(async () => {
    made.clear();
    lookOf.clear();
    try {
      const dir = dirOf();
      if (await RNFS.exists(dir)) {
        const items = await RNFS.readDir(dir);
        await Promise.all(items.map(item => RNFS.unlink(item.path).catch(() => {})));
      }
    } catch (e) {
      // Left on disk until the next make or until iOS clears Caches.
    }
    generation += 1;
    listeners.forEach(fn => fn(generation));
  }).catch(() => {});
}

// The images of the shown profile's look, or null (the tab shows the letter). shown: the profile
// (useShownProfile), or null for none (Android draws its tab live). ring: the colour of the selected
// tab's label.
export function useProfileTabImages(shown, ring) {
  const spec = shown ? profileTabSpec(shown) : null;
  const scale = tabScale();
  const key = spec ? profileTabKey(spec, {ring, scale}) : null;
  // The look alone. The phone changed between light and dark: only the ring colour is new, and the
  // images of the old ring stay until the new ones are made. With the letter in between, the tab bar
  // would be built again (HomeShell.js) and the open tab lost.
  const look = spec ? lookKey(spec, scale) : null;
  const [images, setImages] = useState(() => (made.has(key) ? {...made.get(key), look} : null));
  const [gen, setGen] = useState(generation);
  useEffect(() => {
    listeners.add(setGen);
    return () => {
      listeners.delete(setGen);
    };
  }, []);
  useEffect(() => {
    if (!key) return undefined;
    // Files removed (a profile removed): the letter until they are made again.
    setImages(current => (current && made.has(current.key) ? current : null));
    let alive = true;
    makeProfileTabImages(spec, {ring, scale}).then(
      next => alive && setImages({...next, look}),
      () => {},
    );
    return () => {
      alive = false;
    };
    // The key covers the look, the ring and the scale.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, gen]);
  return images && (images.key === key || images.look === look) ? images : null;
}

// Tests: a new app start.
export const resetProfileTabImages = () => {
  made.clear();
  lookOf.clear();
  queue = Promise.resolve();
};
