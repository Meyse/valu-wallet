// Guard for the rule in DESIGN.md "Platform: iOS": a pushed screen of the redesign draws no back
// button of its own on iOS. It uses BackButton or TopBar, which hand the icon and the action to the
// one fixed glass button above the stack (SharedBack in Layout.js). Only the close button of an iOS
// system sheet keeps its own glass (BackButton systemSheet).
// It reads the source text of every .js, .jsx, .ts and .tsx file under src/redesign and fails on a
// file outside the allowed list that imports or uses GlassSurface, GlassIconButton, LiquidGlassView
// or @callstack/liquid-glass, with any quote style, by import (also a bare import) or require, and
// on a file outside the system sheets that passes the systemSheet prop (to BackButton under any
// name).
// What it cannot catch: a glass view that comes through another module (a new wrapper component
// that is itself on the allowed list, or a file outside src/redesign), a name built at run time,
// and a back button drawn without glass (a plain circle with an arrow). Review catches those.
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const SOURCE = /\.(js|jsx|ts|tsx)$/;
// The close button of these iOS system sheets keeps its own glass.
const SYSTEM_SHEETS = ['credentials/SheetScreen.js', 'credentials/ScanRequest.js', 'transfer/TransferPage.js'];
// Glass that is not a back button: the Home scan button (a tab root, no back button there).
const OWN_GLASS = ['components/Layout.js', 'components/GlassSurface.js', 'components/GlassSurface.ios.js', 'home/HomeScreen.js'];

function sources(dir) {
  return fs.readdirSync(dir, {withFileTypes: true}).flatMap(entry => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === '__tests__' ? [] : sources(full);
    return SOURCE.test(entry.name) ? [full] : [];
  });
}

const files = sources(ROOT).map(full => ({
  file: path.relative(ROOT, full).split(path.sep).join('/'),
  text: fs.readFileSync(full, 'utf8'),
}));

// A module path in any quotes that ends in GlassSurface (any extension) or is the glass library.
const GLASS_MODULE = /(?:\bfrom\s*|\bimport\s*|\brequire\s*\(\s*|\bimport\s*\(\s*)(['"`])(?:[^'"`]*\/)?(?:GlassSurface(?:\.[a-z.]+)?|@callstack\/liquid-glass)\1/;
// A direct use of a glass component by name.
const GLASS_NAME = /\b(?:GlassIconButton|GlassSurface|LiquidGlassView)\b/;
// The systemSheet prop, not the module components/systemSheet.
const SYSTEM_SHEET_PROP = /(?<![\w$./-])systemSheet\b(?![\w$./'"`-])/;

function ownGlass(list) {
  return list
    .filter(({file, text}) => !OWN_GLASS.includes(file) && (GLASS_MODULE.test(text) || GLASS_NAME.test(text)))
    .map(({file}) => file);
}

// Files that give a button the glass of a system sheet; Layout.js defines the prop.
function sheetButtons(list) {
  return list.filter(({file, text}) => file !== 'components/Layout.js' && SYSTEM_SHEET_PROP.test(text)).map(({file}) => file);
}

describe('iOS back button rule', () => {
  it('only the system sheets give BackButton its own glass', () => {
    expect(sheetButtons(files).sort()).toEqual([...SYSTEM_SHEETS].sort());
  });

  it('no screen draws a glass button of its own', () => {
    expect(ownGlass(files)).toEqual([]);
  });

  it('the check finds a screen that draws its own glass back button', () => {
    // The review example: a Pressable with GlassSurface, imported with double quotes, in a .jsx file.
    const pressable = `import {Pressable} from "react-native";\nimport Glass from "../components/GlassSurface";\n` +
      'export default () => <Pressable onPress={back}><Glass /></Pressable>;';
    const examples = [
      {file: 'home/Pushed.jsx', text: pressable},
      {file: 'home/Pushed2.tsx', text: "const {LiquidGlassView: G} = require('@callstack/liquid-glass');"},
      {file: 'home/Pushed3.js', text: 'const G = require(`../components/GlassSurface.ios`);'},
      {file: 'home/Pushed4.ts', text: 'export const B = () => <GlassIconButton icon="back" />;'},
      {file: 'home/Pushed5.js', text: "import '@callstack/liquid-glass';"},
    ];
    expect(ownGlass(examples)).toEqual(examples.map(({file}) => file));
    expect(examples.every(({file}) => SOURCE.test(file))).toBe(true);
    // The allowed files and a screen that uses BackButton pass.
    expect(ownGlass([{file: 'home/HomeScreen.js', text: pressable}, {file: 'home/Ok.js', text: '<BackButton onPress={back} />'}])).toEqual([]);
    // A pushed screen that gives BackButton, under another name, the glass of a system sheet.
    const renamed = "import {BackButton as Back} from '../components/Layout';\nexport default () => <Back systemSheet onPress={back} />;";
    const sheetHost = "import {SheetHost} from '../components/systemSheet'; // components/systemSheet.js";
    expect(sheetButtons([{file: 'home/Pushed6.js', text: renamed}, {file: 'home/Shell.js', text: sheetHost}])).toEqual(['home/Pushed6.js']);
  });

  it('the removed ownGlass prop is gone', () => {
    expect(files.filter(({text}) => /\bownGlass\b/.test(text)).map(({file}) => file)).toEqual([]);
  });
});
