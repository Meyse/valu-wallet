// Forced dark until light mode (DESIGN.md, Character): the system UI the redesign shows is dark.
// Every redesign text field is the shared TextInput (components/Text.js, keyboardAppearance dark),
// and every iOS action sheet or alert of the redesign asks for the dark style.
import fs from 'fs';
import path from 'path';

const ROOT = path.join(__dirname, '..');
const SHARED_INPUT = path.join(ROOT, 'components', 'Text.js');

const sourceFiles = dir =>
  fs.readdirSync(dir, {withFileTypes: true}).flatMap(entry => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === '__tests__' ? [] : sourceFiles(full);
    return /\.(js|jsx|ts|tsx)$/.test(entry.name) ? [full] : [];
  });

const FILES = sourceFiles(ROOT).map(file => ({file, src: fs.readFileSync(file, 'utf8')}));
const rel = file => path.relative(ROOT, file);

// `import {..., TextInput as X} from 'react-native'` (also over several lines), and require().
const importsNativeTextInput = (src, from) => {
  const imports = src.matchAll(/import\s*(?:[\w$]+\s*,\s*)?\{([^}]*)\}\s*from\s*['"]([^'"]+)['"]/g);
  for (const [, names, module] of imports) {
    if (module === from && /(^|[\s,])TextInput\b/.test(names)) return true;
  }
  const requires = src.matchAll(/\{([^}]*)\}\s*=\s*require\(\s*['"]([^'"]+)['"]\s*\)/g);
  for (const [, names, module] of requires) {
    if (module === from && /(^|[\s,])TextInput\b/.test(names)) return true;
  }
  return false;
};

describe('dark system UI of the redesign', () => {
  it('finds the redesign source', () => {
    expect(FILES.length).toBeGreaterThan(20);
    expect(FILES.some(({file}) => file === SHARED_INPUT)).toBe(true);
  });

  it('takes TextInput from react-native only in components/Text.js', () => {
    const offenders = FILES.filter(
      ({file, src}) => file !== SHARED_INPUT && importsNativeTextInput(src, 'react-native'),
    ).map(({file}) => rel(file));
    expect(offenders).toEqual([]);
  });

  it('takes no Paper TextInput (it would not be the shared field)', () => {
    const offenders = FILES.filter(({src}) => importsNativeTextInput(src, 'react-native-paper')).map(
      ({file}) => rel(file),
    );
    expect(offenders).toEqual([]);
  });

  it('keeps the dark keyboard on the shared TextInput', () => {
    const src = fs.readFileSync(SHARED_INPUT, 'utf8');
    expect(src).toMatch(/<NativeTextInput\s+keyboardAppearance="dark"/);
  });

  it('asks for the dark style in each iOS action sheet and alert', () => {
    const missing = [];
    for (const {file, src} of FILES) {
      const calls = (
        src.match(/ActionSheetIOS\.show\w+\(|\bAlert\.(alert|prompt)\(/g) || []
      ).length;
      const dark = (src.match(/userInterfaceStyle:\s*['"]dark['"]/g) || []).length;
      if (dark < calls) missing.push(`${rel(file)}: ${calls} calls, ${dark} dark`);
    }
    expect(missing).toEqual([]);
  });

  it('sees a call and its style (the check is not empty)', () => {
    const sheet = FILES.find(({src}) => /ActionSheetIOS\.showActionSheetWithOptions\(/.test(src));
    expect(sheet).toBeDefined();
    expect(sheet.src).toMatch(/userInterfaceStyle:\s*'dark'/);
  });
});
