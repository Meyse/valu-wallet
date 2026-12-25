// iOS Profile tab images (Option B, Max 2026-12-16). The drawing runs on real Skia (CanvasKit, the
// web build of the same Skia): the look's circle, the photo's centre square, the ring of the
// selected image and the gap. The make: which drawing for which look, files reused, failures.
import RNFS from 'react-native-fs';
import {GAP, LOOK, POINTS, RING_WIDTH, drawProfileTab} from '../profileTabDraw';
import React from 'react';
import {act, create} from 'react-test-renderer';
import {clearProfileTabImages, makeProfileTabImages, resetProfileTabImages, useProfileTabImages} from '../useProfileTabImages';
import {profileTabFiles, profileTabKey} from '../tabs';

const CanvasKitInit = require('canvaskit-wasm/bin/full/canvaskit.js');
const {JsiSkApi} = require('@shopify/react-native-skia/lib/commonjs/skia/web/JsiSkia.js');

let Skia;
let fonts;
beforeAll(async () => {
  const CanvasKit = await CanvasKitInit({locateFile: file => require.resolve(`canvaskit-wasm/bin/full/${file}`)});
  Skia = JsiSkApi(CanvasKit);
  // No emoji font here (the device draws the emoji with its system font): an empty provider.
  fonts = Skia.TypefaceFontProvider.Make();
});

const SCALE = 3;
const PX = POINTS * SCALE;
// RGBA of the pixel at (x, y) of a PNG in base64.
const pixelsOf = b64 => {
  const image = Skia.Image.MakeImageFromEncoded(Skia.Data.fromBytes(Uint8Array.from(Buffer.from(b64, 'base64'))));
  expect(image.width()).toBe(PX);
  const data = image.readPixels(0, 0, {width: PX, height: PX, colorType: 4, alphaType: 3});
  return (x, y) => Array.from(data.slice((y * PX + x) * 4, (y * PX + x) * 4 + 4));
};
const near = (a, b) => a.every((v, i) => Math.abs(v - b[i]) <= 3);
const c = PX / 2;
// Points out from the centre, along the row through the centre.
const at = (px, pt) => px(Math.floor(c + pt * SCALE), c);

describe('drawProfileTab', () => {
  const coffee = {kind: 'emoji', emoji: '☕', color: '#5DB9BA'};
  it('emoji: the colour circle of the look; plain has no ring', () => {
    const px = pixelsOf(drawProfileTab(Skia, coffee, {scale: SCALE, fontProvider: fonts}));
    expect(near(at(px, -LOOK / 2 + 1), [0x5d, 0xb9, 0xba, 255])).toBe(true);
    // Outside the look: clear, also where the ring would be.
    expect(at(px, LOOK / 2 + GAP + RING_WIDTH / 2)[3]).toBe(0);
    expect(px(0, 0)[3]).toBe(0);
  });
  it('selected: the ring in the given colour, a clear gap between the look and the ring', () => {
    const px = pixelsOf(drawProfileTab(Skia, coffee, {scale: SCALE, ring: '#2E91FA', fontProvider: fonts}));
    expect(near(at(px, LOOK / 2 + GAP + RING_WIDTH / 2), [0x2e, 0x91, 0xfa, 255])).toBe(true);
    expect(at(px, LOOK / 2 + GAP / 2)[3]).toBe(0);
    expect(near(at(px, -LOOK / 2 + 1), [0x5d, 0xb9, 0xba, 255])).toBe(true);
    // The corner stays clear: a circle, not a square.
    expect(px(1, 1)[3]).toBe(0);
  });
  it('photo: the centre square, cut to the circle', () => {
    // 300 x 200: red bands left and right, green centre square (50..250).
    const surface = Skia.Surface.Make(300, 200);
    const canvas = surface.getCanvas();
    const paint = Skia.Paint();
    paint.setColor(Skia.Color('#FF0000'));
    canvas.drawRect(Skia.XYWHRect(0, 0, 300, 200), paint);
    paint.setColor(Skia.Color('#00FF00'));
    canvas.drawRect(Skia.XYWHRect(50, 0, 200, 200), paint);
    const photo = surface.makeImageSnapshot();
    const px = pixelsOf(drawProfileTab(Skia, {kind: 'photo'}, {scale: SCALE, photo}));
    expect(near(at(px, -LOOK / 2 + 1), [0, 255, 0, 255])).toBe(true);
    expect(near(at(px, LOOK / 2 - 1), [0, 255, 0, 255])).toBe(true);
    expect(px(1, 1)[3]).toBe(0);
  });
  it('photo spec without a photo: null (the letter stays)', () => {
    expect(drawProfileTab(Skia, {kind: 'photo'}, {scale: SCALE})).toBeNull();
  });
});

describe('makeProfileTabImages', () => {
  const ring = '#2E91FA';
  const opts = {ring, scale: SCALE};
  const coffee = {kind: 'emoji', emoji: '☕', color: '#5DB9BA'};
  let files;
  let skia;
  beforeEach(() => {
    resetProfileTabImages();
    files = new Map();
    RNFS.CachesDirectoryPath = '/caches';
    RNFS.exists.mockImplementation(async path => path === '/caches/profileTab' || files.has(path));
    RNFS.mkdir.mockResolvedValue();
    RNFS.writeFile.mockImplementation(async (path, data) => {
      files.set(path, data);
    });
    RNFS.readDir.mockImplementation(async () => [...files.keys()].map(path => ({path, name: path.split('/').pop()})));
    RNFS.unlink.mockImplementation(async path => {
      files.delete(path);
    });
    skia = {
      ...Skia,
      Data: {...Skia.Data, fromURI: jest.fn(async () => Skia.Data.fromBytes(new Uint8Array([1, 2, 3])))},
      ParagraphBuilder: {Make: style => Skia.ParagraphBuilder.Make(style, fonts)},
    };
  });

  it('emoji: draws two files (plain, selected with the ring) and gives them at 28 pt', async () => {
    const images = await makeProfileTabImages(coffee, opts, skia);
    const key = profileTabKey(coffee, opts);
    const names = profileTabFiles(key);
    expect(images.key).toBe(key);
    expect(images.plain).toEqual({uri: `file:///caches/profileTab/${names.plain}`, width: 28, height: 28, scale: 3});
    expect(images.selected.uri).toBe(`file:///caches/profileTab/${names.selected}`);
    expect([...files.keys()].sort()).toEqual([`/caches/profileTab/${names.plain}`, `/caches/profileTab/${names.selected}`].sort());
    expect(files.get(`/caches/profileTab/${names.plain}`)).not.toBe(files.get(`/caches/profileTab/${names.selected}`));
    expect(skia.Data.fromURI).not.toHaveBeenCalled();
  });

  it('photo: reads the photo file; a photo that does not decode fails (the letter stays)', async () => {
    const spec = {kind: 'photo', photo: 'file:///docs/profilePhotos/ab12cd34-1.jpg'};
    await expect(makeProfileTabImages(spec, opts, skia)).rejects.toThrow('photo');
    expect(skia.Data.fromURI).toHaveBeenCalledWith(spec.photo);
    expect(files.size).toBe(0);
  });

  it('a look whose files exist: no drawing again', async () => {
    await makeProfileTabImages(coffee, opts, skia);
    RNFS.writeFile.mockClear();
    const again = await makeProfileTabImages(coffee, opts, skia);
    expect(RNFS.writeFile).not.toHaveBeenCalled();
    expect(again.key).toBe(profileTabKey(coffee, opts));
  });

  it('a new look: new files, the old look files go', async () => {
    await makeProfileTabImages(coffee, opts, skia);
    const rocket = {...coffee, emoji: '🚀'};
    await makeProfileTabImages(rocket, opts, skia);
    const names = profileTabFiles(profileTabKey(rocket, opts));
    expect([...files.keys()].sort()).toEqual([`/caches/profileTab/${names.plain}`, `/caches/profileTab/${names.selected}`].sort());
  });

  it('two changes at once: the later one keeps its files', async () => {
    const rocket = {...coffee, emoji: '🚀'};
    await Promise.all([makeProfileTabImages(coffee, opts, skia), makeProfileTabImages(rocket, opts, skia)]);
    const names = profileTabFiles(profileTabKey(rocket, opts));
    expect(files.has(`/caches/profileTab/${names.plain}`)).toBe(true);
    expect(files.has(`/caches/profileTab/${names.selected}`)).toBe(true);
  });

  it('a failed write rejects (the letter stays) and the next make works', async () => {
    RNFS.writeFile.mockRejectedValueOnce(new Error('disk'));
    await expect(makeProfileTabImages(coffee, opts, skia)).rejects.toThrow('disk');
    await expect(makeProfileTabImages(coffee, opts, skia)).resolves.toMatchObject({key: profileTabKey(coffee, opts)});
  });

  it('a profile removed: every tab image goes (it may hold the photo), the next make draws again', async () => {
    await makeProfileTabImages(coffee, opts, skia);
    expect(files.size).toBe(2);
    await clearProfileTabImages();
    expect(files.size).toBe(0);
    RNFS.writeFile.mockClear();
    await makeProfileTabImages(coffee, opts, skia);
    expect(RNFS.writeFile).toHaveBeenCalledTimes(2);
  });

  // The phone changes between light and dark while the app runs. HomeShell builds the tab bar again
  // when the images go away, and the open tab would be lost.
  it('a new ring colour for the same look: the images never go away in between', async () => {
    await makeProfileTabImages(coffee, {ring: '#2E91FA', scale: 3}, skia);
    await makeProfileTabImages(coffee, opts, skia); // the shown one
    const seen = [];
    const Probe = ({ring}) => {
      seen.push(useProfileTabImages({icon: {emoji: coffee.emoji, color: coffee.color}}, ring));
      return null;
    };
    const {PixelRatio} = require('react-native');
    jest.spyOn(PixelRatio, 'get').mockReturnValue(opts.scale);
    let tree;
    await act(async () => {
      tree = create(<Probe ring={opts.ring} />);
    });
    const before = seen[seen.length - 1];
    expect(before?.selected).toBeTruthy();
    seen.length = 0;
    await act(async () => tree.update(<Probe ring="#0A5FC6" />));
    expect(seen.length).toBeGreaterThan(0);
    expect(seen.every(images => images?.plain && images?.selected)).toBe(true);
    await act(async () => tree.unmount());
  });

  // iOS draws the app in both settings for the app switcher: dark, light, dark, light, faster than the
  // files are written. A late write must not remove the images that are shown (Codex review).
  it('quick changes back and forth keep the images of both rings until the look changes', async () => {
    const other = {ring: '#0A5FC6', scale: opts.scale};
    await Promise.all([opts, other, opts, other].map(o => makeProfileTabImages(coffee, o, skia)));
    expect(files.size).toBe(4);
    RNFS.writeFile.mockClear();
    await makeProfileTabImages(coffee, opts, skia);
    expect(RNFS.writeFile).not.toHaveBeenCalled();
    await makeProfileTabImages({...coffee, color: '#F0803C'}, opts, skia);
    expect(files.size).toBe(2);
  });
});
