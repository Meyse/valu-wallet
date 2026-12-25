/**
 * @jest-environment node
 */
// The parts of the accessibility gate that guard rule 6 (system text size) and the contrast table
// (rules 1, 2). Expected results come from .claude/skills/accessibility/SKILL.md.
const fs = require('fs');
const path = require('path');
const {checkFile, iconSizes, tableColours} = require('../staticCheck');

const SRC = path.resolve(__dirname, '../../../src/redesign');
const SCREEN = path.join(SRC, 'money/Example.js');
const icons = iconSizes();
const table = tableColours();
const check = (code, file = SCREEN) => checkFile(file, icons, table, code);
const fails = (code, file) => check(code, file).filter((f) => f.level === 'fail');

const head = `import React from 'react';\nimport {View} from 'react-native';\nimport {Text} from '../components/Text';\nimport {themedStyles, useColors} from '../theme/theme';\n`;

describe('rule 6: redesign text follows the system text size', () => {
  it('fails on Text or TextInput imported from react-native', () => {
    const found = fails(`import {Text, TextInput, View} from 'react-native';\n`);
    expect(found.map((f) => [f.rule, f.value])).toEqual([
      [6, 'Text'],
      [6, 'TextInput'],
    ]);
  });

  it('fails on allowFontScaling={false}', () => {
    expect(fails(`${head}const A = () => <Text allowFontScaling={false}>a</Text>;\n`).map((f) => f.rule)).toEqual([6]);
  });

  it('lists a cap below 200 % with its reason, and fails a cap without one', () => {
    const withReason = check(`${head}const A = () => (\n  // a11y-reason: a chip of fixed height\n  <Text maxFontSizeMultiplier={1.5}>a</Text>\n);\n`);
    expect(withReason.filter((f) => f.rule === 6)).toEqual([expect.objectContaining({level: 'warn', value: '1.5', message: expect.stringContaining('a chip of fixed height')})]);
    expect(fails(`${head}const A = () => <Text maxFontSizeMultiplier={1.5}>a</Text>;\n`).map((f) => f.rule)).toEqual([6]);
  });

  it('lists a shrink-to-fit text with its reason, and fails one without', () => {
    const withReason = check(`${head}const A = () => (\n  // a11y-reason: a balance on one line\n  <Text numberOfLines={1} adjustsFontSizeToFit>a</Text>\n);\n`);
    expect(withReason.filter((f) => f.rule === 6)).toEqual([expect.objectContaining({level: 'warn', message: expect.stringContaining('a balance on one line')})]);
    expect(fails(`${head}const A = () => <Text numberOfLines={1} adjustsFontSizeToFit>a</Text>;\n`).map((f) => f.rule)).toEqual([6]);
    expect(fails(`${head}const A = () => <Text adjustsFontSizeToFit={false}>a</Text>;\n`)).toEqual([]);
  });

  it('fails a sheet that brings its own scroll in a file with no scroll', () => {
    const frame = `import {SheetFrame} from '../components/Sheet';\n`;
    expect(fails(`${head}${frame}const A = () => <SheetFrame fit><Text>a</Text></SheetFrame>;\n`).map((f) => f.rule)).toEqual([6]);
    expect(fails(`${head}${frame}import {ScrollView} from 'react-native';\nconst A = () => <SheetFrame fit><ScrollView><Text>a</Text></ScrollView></SheetFrame>;\n`)).toEqual([]);
    expect(fails(`${head}${frame}const A = () => <SheetFrame><Text>a</Text></SheetFrame>;\n`)).toEqual([]);
    expect(fails(`${head}${frame}// no <ScrollView here\nconst A = () => <SheetFrame ownScroll><Text>a</Text></SheetFrame>;\n`).map((f) => f.rule)).toEqual([6]);
  });

  it('fails when components/Text.js no longer turns font scaling on', () => {
    const file = path.join(SRC, 'components/Text.js');
    const real = fs.readFileSync(file, 'utf8');
    expect(fails(real, file)).toEqual([]);
    // Text and TextInput each turn it on with a prop on its own line. Take one out at a time.
    const lines = real.split('\n');
    const on = lines.flatMap((line, i) => (line.trim() === 'allowFontScaling' ? [i] : []));
    expect(on).toHaveLength(2);
    for (const i of on) {
      const broken = lines.filter((_, j) => j !== i).join('\n');
      expect(fails(broken, file).map((f) => f.rule)).toEqual([6]);
    }
  });
});

describe('rules 1, 2: every text colour is in the contrast table', () => {
  it('fails on a raw hex text colour that is not in the table', () => {
    expect(fails(`${head}const A = () => <Text style={{color: '#123456'}}>a</Text>;\n`).map((f) => [f.rule, f.value])).toEqual([[1, '#123456']]);
  });

  it('passes a token, and a token with an opacity that the table lists', () => {
    expect(fails(`${head}const A = () => <Text style={{color: colors.text}}>a</Text>;\n`)).toEqual([]);
    expect(fails(`${head}const A = () => <Text style={{color: colors.textSecondary, opacity: 0.8}}>a</Text>;\n`)).toEqual([]);
  });

  it('reads the styles of themedStyles, and an opacity token', () => {
    const themed = (style) => `${head}const useStyles = themedStyles(colors => ({a: ${style}}));\nconst A = () => {\n  const styles = useStyles();\n  return <Text style={styles.a}>a</Text>;\n};\n`;
    expect(fails(themed('{color: colors.textSecondary, opacity: colors.opacityQuiet}'))).toEqual([]);
    expect(fails(themed('{color: colors.text, opacity: colors.opacityQuiet}')).map((f) => f.value)).toEqual(['text at opacityQuiet']);
    expect(fails(themed("{color: '#123456'}")).map((f) => f.value)).toEqual(['#123456']);
  });

  it('fails on a hex that equals only the dark value of a token: it would not change in the light set', () => {
    expect(fails(`${head}const A = () => <Text style={{color: '#EBEBEB'}}>a</Text>;\n`).map((f) => f.value)).toEqual(['#EBEBEB']);
  });

  it('fails on an opacity that the table does not list', () => {
    expect(fails(`${head}const A = () => <Text style={{color: colors.textSecondary, opacity: 0.35}}>a</Text>;\n`).map((f) => [f.rule, f.value])).toEqual([[1, 'textSecondary at 35 %']]);
  });

  it('fails on a colour that the table measured only as a graphic (3:1), used for text (4.5:1)', () => {
    expect(fails(`${head}const A = () => <Text style={{color: colors.borderField}}>a</Text>;\n`).map((f) => [f.rule, f.value])).toEqual([[1, 'borderField']]);
  });

  it('reads a colour constant declared inside the component', () => {
    expect(fails(`${head}const A = () => {\n  const c = '#123456';\n  return <Text style={{color: c}}>a</Text>;\n};\n`).map((f) => f.value)).toEqual(['#123456']);
  });

  it('checks the Android opacity too, and pairs an opacity with the colour of its own style', () => {
    expect(fails(`${head}const A = () => <Text style={{color: colors.textSecondary, opacity: Platform.OS === 'android' ? 0.1 : 0.8}}>a</Text>;\n`).map((f) => f.value)).toEqual(['textSecondary at 10 %']);
    const either = `${head}const s = StyleSheet.create({a: {color: colors.text}, b: {color: colors.textSecondary, opacity: 0.8}});\nconst A = ({on}) => <Text style={on ? s.a : s.b}>a</Text>;\n`;
    expect(fails(either)).toEqual([]);
  });

  it('takes a reason only from the comment right above the colour', () => {
    const code = `${head}const s = StyleSheet.create({\n  // a11y-reason: a disabled label\n  off: {color: '#123456'},\n  on: {color: '#654321'},\n});\nconst A = ({x}) => <Text style={x ? s.off : s.on}>a</Text>;\n`;
    expect(fails(code).map((f) => f.value)).toEqual(['#654321']);
  });

  it('fails on Text through a namespace import of react-native', () => {
    expect(fails(`import * as RN from 'react-native';\nconst A = () => <RN.Text>a</RN.Text>;\n`).map((f) => [f.rule, f.value])).toEqual([[6, 'RN.Text']]);
  });
});
