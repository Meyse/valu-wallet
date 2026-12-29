// The app draws a name, an address, a key and an amount as they are. Inter has a contextual feature (calt) that
// is on by default: it draws the x of "n4x1" as a multiplication sign and "->" as an arrow. React Native cannot
// turn it off on iOS (Fabric drops fontVariant "no-contextual"), so the two font files come without it
// (fontTools: the feature record taken out of GSUB). A new Inter file needs the same.
import fs from 'fs';
import path from 'path';
import {fonts} from '../theme/tokens';

const ROOT = path.join(__dirname, '../../..');
const read = (folder, name) => fs.readFileSync(path.join(ROOT, folder, `${name}.ttf`));

// The tags of the GSUB feature list of a TrueType file.
const substitutions = file => {
  const count = file.readUInt16BE(4);
  const tables = Array.from({length: count}, (_, i) => 12 + 16 * i);
  const gsub = file.readUInt32BE(tables.find(at => file.toString('latin1', at, at + 4) === 'GSUB') + 8);
  const list = gsub + file.readUInt16BE(gsub + 6);
  return Array.from({length: file.readUInt16BE(list)}, (_, i) => file.toString('latin1', list + 2 + 6 * i, list + 6 + 6 * i));
};

it.each(Object.values(fonts))('%s draws each character as it is, on both platforms', name => {
  const ios = read('assets/fonts', name);
  // Turned on by default in a shaper; the others (tnum, zero, ss01) are on request only.
  const byDefault = ['calt', 'clig', 'liga', 'rlig', 'rclt'];
  expect(substitutions(ios).length).toBeGreaterThan(10);
  expect(substitutions(ios).filter(tag => byDefault.includes(tag))).toEqual([]);
  expect(read('android/app/src/main/assets/fonts', name).equals(ios)).toBe(true);
});
