// The app follows the phone's appearance setting (DESIGN.md, Character), and so does the system UI
// the redesign shows: nothing forces dark or light. Every redesign text field is the shared TextInput
// (components/Text.js), which asks for the keyboard of the scheme.
import fs from 'fs';
import path from 'path';
import React from 'react';
import {TextInput as NativeTextInput} from 'react-native';
import {act, create} from 'react-test-renderer';
import {TextInput} from '../components/Text';
import {palettes} from '../theme/tokens';
import {setColorScheme} from '../../../__mocks__/colorScheme';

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

describe('system UI of the redesign', () => {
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

  it.each(['dark', 'light'])('asks for a %s keyboard when the phone is in that setting', scheme => {
    setColorScheme(scheme);
    let tree;
    act(() => {
      tree = create(<TextInput />);
    });
    expect(tree.root.findByType(NativeTextInput).props.keyboardAppearance).toBe(scheme);
    act(() => tree.unmount());
    setColorScheme('dark');
  });

  it('forces no style on an action sheet, an alert, a glass, a keyboard or a status bar', () => {
    // The scanner has light status bar icons in both settings: the camera lies under a dark scrim.
    const FIXED_BAR = 'onboarding/screens/ScanQr.js';
    const forced = /userInterfaceStyle|setColorScheme|colorScheme="|keyboardAppearance="|barStyle="/;
    const offenders = FILES.filter(({src}) => forced.test(src)).map(({file}) => rel(file));
    expect(offenders).toEqual([FIXED_BAR]);
  });
});

describe('the native projects follow the phone', () => {
  const read = file => fs.readFileSync(path.join(ROOT, '../..', file), 'utf8');

  it('iOS: Info.plist forces no interface style', () => {
    expect(read('ios/verusMobile/Info.plist')).not.toMatch(/UIUserInterfaceStyle/);
  });

  it('Android: no forced night mode, a DayNight theme, and the activity stays when the setting changes', () => {
    expect(read('android/app/src/main/java/com/valumobile/MainApplication.java')).not.toMatch(/setDefaultNightMode/);
    expect(read('android/app/src/main/res/values/styles.xml').match(/parent="Theme\.AppCompat\.DayNight\.NoActionBar"/g)).toHaveLength(2);
    expect(read('android/app/src/main/AndroidManifest.xml')).toMatch(/configChanges="[^"]*\buiMode\b/);
  });

  it('the launch screens open on the page colour of each set', () => {
    const colour = file => /name="splash_background">(#\w+)</.exec(read(file))[1];
    expect(colour('android/app/src/main/res/values/colors.xml')).toBe(palettes.light.page.surface);
    expect(colour('android/app/src/main/res/values-night/colors.xml')).toBe(palettes.dark.page.surface);
    const ios = JSON.parse(read('ios/verusMobile/Images.xcassets/SplashBackground.colorset/Contents.json')).colors;
    const hex = ({color: {components: c}}) => `#${[c.red, c.green, c.blue].map(v => v.slice(2)).join('')}`;
    expect(hex(ios.find(c => !c.appearances))).toBe(palettes.light.page.surface);
    expect(hex(ios.find(c => c.appearances?.[0].value === 'dark'))).toBe(palettes.dark.page.surface);
  });
});
