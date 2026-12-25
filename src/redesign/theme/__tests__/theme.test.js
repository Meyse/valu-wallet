// theme/theme.js: the colours follow the phone, also while a screen is open.
import fs from 'fs';
import path from 'path';
import React, {useState} from 'react';
import {Platform, StyleSheet, TextInput as NativeTextInput, View} from 'react-native';
import {act, create} from 'react-test-renderer';
import {Text, TextInput} from '../../components/Text';
import Icon, {ICONS} from '../../components/Icon';
import ValuButton, {TextLink} from '../../components/ValuButton';
import {setColorScheme} from '../../../../__mocks__/colorScheme';
import {SheetColors, themedStyles, useBarStyle, useColors} from '../theme';
import {themedSvg} from '../themedSvg';
import {palettes} from '../tokens';

const {dark, light} = palettes;
let tree;
const render = element => {
  act(() => {
    tree = create(element);
  });
  return tree;
};
const styleOf = node => StyleSheet.flatten(typeof node.props.style === 'function' ? node.props.style({pressed: false}) : node.props.style);
const button = id => styleOf(tree.root.findAll(n => n.props.testID === id && typeof n.props.style === 'function')[0]);
const labelColour = label => styleOf(tree.root.findAll(n => n.type === Text && n.props.children === label)[0]).color;

afterEach(() => {
  act(() => tree?.unmount());
  tree = null;
  setColorScheme('dark');
});

describe('a change of the phone setting while a screen is open', () => {
  const mounts = jest.fn();
  const useStyles = themedStyles(colors => ({page: {backgroundColor: colors.surface}}));
  function Screen() {
    const [text, setText] = useState('');
    const styles = useStyles();
    React.useEffect(() => mounts(), []);
    return (
      <>
        <Text style={styles.page} testID="page">
          {useBarStyle()}
        </Text>
        <TextInput value={text} onChangeText={setText} />
        <ValuButton label="Continue" testID="go" />
      </>
    );
  }

  it('draws the open screen in the new colours and keeps the typed text; nothing mounts again', () => {
    render(<Screen />);
    const page = () => tree.root.findAll(n => n.props.testID === 'page')[0];
    act(() => tree.root.findByType(NativeTextInput).props.onChangeText('abandon ability'));
    expect(styleOf(page()).backgroundColor).toBe('#292929');
    expect(page().props.children).toBe('light-content');

    act(() => setColorScheme('light'));
    expect(styleOf(page()).backgroundColor).toBe('#F2F2F7');
    expect(page().props.children).toBe('dark-content');
    expect(button('go').backgroundColor).toBe('#0A5FC6');
    expect(tree.root.findByType(NativeTextInput).props.value).toBe('abandon ability');

    act(() => setColorScheme('dark'));
    expect(styleOf(page()).backgroundColor).toBe('#292929');
    expect(tree.root.findByType(NativeTextInput).props.value).toBe('abandon ability');
    expect(mounts).toHaveBeenCalledTimes(1);
  });

  it('a phone with no setting ("unspecified", null) is light', () => {
    setColorScheme(null);
    render(<Screen />);
    expect(button('go').backgroundColor).toBe(light.page.primary);
  });
});

describe('buttons of the light set', () => {
  const Buttons = () => (
    <>
      {['primary', 'accent', 'subtle', 'danger'].map(variant => (
        <ValuButton key={variant} variant={variant} label={variant} testID={variant} />
      ))}
      <TextLink label="link" />
    </>
  );
  it('main buttons are blue with a white label, the second one grey, a destructive one red', () => {
    setColorScheme('light');
    render(<Buttons />);
    expect([button('primary').backgroundColor, labelColour('primary')]).toEqual(['#0A5FC6', '#FFFFFF']);
    expect([button('accent').backgroundColor, labelColour('accent')]).toEqual(['#0A5FC6', '#FFFFFF']);
    expect([button('subtle').backgroundColor, labelColour('subtle')]).toEqual([light.page.buttonSubtle, '#111113']);
    expect([button('danger').backgroundColor, labelColour('danger')]).toEqual([light.page.error, '#FFFFFF']);
    expect(labelColour('link')).toBe('#0A5FC6');
  });
});

describe('selected text on Android', () => {
  const os = Platform.OS;
  afterEach(() => {
    Platform.OS = os;
  });
  const field = () => {
    render(<TextInput selectionColor={palettes[global.mockColorScheme.value].page.accent} />);
    return tree.root.findByType(NativeTextInput).props;
  };
  it('light: a pale highlight and blue handles; dark: as before', () => {
    Platform.OS = 'android';
    setColorScheme('light');
    expect(field()).toMatchObject({selectionColor: light.page.selection, selectionHandleColor: '#0A5FC6'});
    act(() => tree.unmount());
    setColorScheme('dark');
    const inDark = field();
    expect(inDark.selectionColor).toBe('#2E91FA');
    expect(inDark.selectionHandleColor).toBeUndefined();
  });
});

it('the content of a sheet has the sheet level; a component can ask for a level', () => {
  const seen = [];
  const Probe = ({level}) => {
    seen.push(useColors(level));
    return null;
  };
  setColorScheme('light');
  render(
    <>
      <Probe />
      <Probe level="sheet" />
      <SheetColors>
        <Probe />
      </SheetColors>
    </>,
  );
  expect(seen).toEqual([light.page, light.sheet, light.sheet]);
});

describe('icons', () => {
  it('the dark set draws the markup of the design, unchanged', () => {
    Object.values(ICONS).forEach(xml => expect(themedSvg(xml, dark.page)).toBe(xml));
  });

  it('the light set leaves no white or pale part, except on a coloured fill and in a mask', () => {
    const PALE = /(fill|stroke)="(white|#FFFFFF|#EBEBEB|#FAFAFA|#FFD56F|#90F993|#42DF5E|#5AB0FF)"/i;
    const pale = Object.keys(ICONS).filter(name => PALE.test(themedSvg(ICONS[name], light.page)) && light.page.text !== '#FFFFFF');
    // textOnPrimary is white: these sit on the blue tile or on the primary button.
    expect(pale.sort()).toEqual(['chevronDark', 'cloudDark', 'plus', 'wayCreate', 'wayPhrase']);
    setColorScheme('light');
    render(<Icon name="checkDisc" />);
    expect(JSON.stringify(tree.toJSON())).toMatch(/4294967295|#FFFFFF/); // the white check on the blue disc
  });
});

// A colour written in a screen does not follow the phone. Files with fixed colours on purpose:
it('no screen has a colour of its own, except the ones that are fixed on purpose', () => {
  const FIXED = {
    'accounts/AccountUi.js': 'the letter picture of a profile with no photo',
    'accounts/accountList.js': 'the profile colours the user picks from, and their check mark',
    'components/CopyButton.js': 'icon markup, themed by theme/themedSvg.js',
    'components/Icon.js': 'icon markup, themed by theme/themedSvg.js',
    'components/StepIcons.js': 'icon markup, themed by theme/themedSvg.js',
    'credentials/CredentialCard.js': 'credential card art, QR on white',
    'credentials/CredentialsTab.js': 'icon markup, themed by theme/themedSvg.js',
    'credentials/PassFan.js': 'the picture of the ready HumanPass',
    'credentials/ScanRequest.js': 'camera scrim and corner marks',
    'credentials/credentialFormat.js': 'issuer card colours',
    'home/ActivityList.js': 'the Valu gradient; icon markup, themed by theme/themedSvg.js',
    'home/IdentityRow.js': 'the light band that crosses a ready row once',
    'home/demoHome.js': 'demo tiles in the issuer colours',
    'home/homeArt.js': 'icon markup, themed by theme/themedSvg.js',
    'home/profileTabDraw.js': 'the emoji ink of the tab image',
    'money/ReceiveSheet.js': 'QR on white',
    'money/parts.js': 'icon markup, themed by theme/themedSvg.js',
    'onboarding/screens/ScanQr.js': 'camera scrim and corner marks',
  };
  const ROOT = path.join(__dirname, '../..');
  const walk = dir =>
    fs.readdirSync(dir, {withFileTypes: true}).flatMap(d => {
      const p = path.join(dir, d.name);
      if (d.isDirectory()) return ['__tests__', 'theme'].includes(d.name) ? [] : walk(p);
      return p.endsWith('.js') ? [p] : [];
    });
  const own = walk(ROOT)
    .filter(file => /['"`=](#[0-9A-Fa-f]{3,8}|rgba?\([\d., ]+\)|white|black)\\?['"`]/.test(fs.readFileSync(file, 'utf8').replace(/^\s*(\/\/|\*|\{\/\*).*$/gm, '')))
    .map(file => path.relative(ROOT, file));
  expect(own.sort()).toEqual(Object.keys(FIXED).sort());
});

// The four faults that Android device QA found in the light set (2026-12-25).
describe('light set: Android QA', () => {
  const draw = () =>
    render(
      <View>
        {['primary', 'accent', 'danger', 'subtle'].map(variant => (
          <ValuButton key={variant} variant={variant} label={variant} testID={variant} disabled />
        ))}
        <ValuButton variant="accent" label="busy" testID="busy" disabled loading />
      </View>,
    );

  it('draws a disabled filled button grey with a grey label, and keeps the fill of a loading one', () => {
    setColorScheme('light');
    draw();
    for (const id of ['primary', 'accent', 'danger']) {
      expect(button(id)).toMatchObject({backgroundColor: '#E4E4EA', opacity: 1});
      expect(labelColour(id)).toBe('#5C5C64');
    }
    expect(button('subtle').opacity).toBe(0.4);
    expect(button('busy')).toMatchObject({backgroundColor: '#0A5FC6', opacity: 1});
  });

  it('keeps the dark set: the own colours at 40 %', () => {
    setColorScheme('dark');
    draw();
    expect(button('primary')).toMatchObject({backgroundColor: '#FAFAFA', opacity: 0.4});
    expect(button('accent')).toMatchObject({backgroundColor: '#0573E9', opacity: 0.4});
    expect(button('danger')).toMatchObject({backgroundColor: '#FF6B6B', opacity: 0.4});
    expect(button('busy').opacity).toBe(0.4);
    expect(labelColour('primary')).toBe('#3D3D3D');
  });

  it('fills the close circle and the account row on a white sheet', () => {
    expect(light.sheet.fillBackButton).toBe('#EDEDF2');
    expect(light.page.fillItemRow).toBe('#F2F2F7');
    const source = file => fs.readFileSync(path.join(__dirname, '../..', file), 'utf8');
    expect(source('accounts/AccountsContext.js')).toContain('itemRow: {backgroundColor: colors.fillItemRow}');
    expect(source('credentials/ScanRequest.js')).toMatch(/<SheetColors>\s*<BackButton/);
  });

  it('sets the Android system bar icons by resource, from the first frame', () => {
    const res = file => fs.readFileSync(path.join(__dirname, '../../../../android/app/src/main/res', file), 'utf8');
    const styles = res('values/styles.xml');
    for (const name of ['windowLightStatusBar">@bool/light_status_bar', 'windowLightNavigationBar" tools:targetApi="27">@bool/light_navigation_bar']) {
      expect(styles.split(`android:${name}<`)).toHaveLength(3);
    }
    const bool = (file, name) => res(file).match(new RegExp(`<bool name="${name}">(\\w+)</bool>`))?.[1];
    expect([bool('values/bools.xml', 'light_status_bar'), bool('values/bools.xml', 'light_navigation_bar')]).toEqual(['true', 'false']);
    expect(bool('values-v35/bools.xml', 'light_navigation_bar')).toBe('true');
    expect([bool('values-night/bools.xml', 'light_status_bar'), bool('values-night/bools.xml', 'light_navigation_bar')]).toEqual(['false', 'false']);
  });
});
