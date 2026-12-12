#!/usr/bin/env node
// `corepack pnpm a11y`: every automatic accessibility check of src/redesign, one short report.
//   1. Contrast (rules 1, 2): the Jest test theme/__tests__/contrast.test.js, data in
//      theme/contrastPairs.js. The AA minimum fails; the AAA target is a warning.
//   2. Screen reader name, role, state (rule 8): eslint-plugin-react-native-a11y, scripts/a11y/eslintrc.json.
//   3. Static checks (rules 4, 5, 6, 7, 8): scripts/a11y/staticCheck.js.
// Prints failures, then target warnings. Exit 1 when anything fails.
// `--md` prints the same report as a Markdown table (docs/accessibility/baseline.md).
const fs = require('fs');
const os = require('os');
const path = require('path');
const {spawnSync} = require('child_process');
const babel = require('@babel/core');
const staticCheck = require('./staticCheck');

const ROOT = path.resolve(__dirname, '../..');
const THEME = path.join(ROOT, 'src/redesign/theme');
const MD = process.argv.includes('--md');
const rel = (f) => path.relative(ROOT, f);

// Load an ES module of src/redesign/theme in plain Node (React Native stubbed: tokens.js only reads
// Platform.OS).
const cache = {};
function load(file) {
  if (cache[file]) return cache[file].exports;
  const {code} = babel.transformFileSync(file, {babelrc: false, configFile: false, plugins: ['@babel/plugin-transform-modules-commonjs']});
  const mod = {exports: {}};
  cache[file] = mod;
  const req = (id) => {
    if (id === 'react-native') return {Platform: {OS: 'ios', select: (o) => o.ios ?? o.default}};
    if (id.startsWith('.')) return load(path.resolve(path.dirname(file), id.endsWith('.js') ? id : `${id}.js`));
    return require(id);
  };
  new Function('exports', 'require', 'module', code)(mod.exports, req, mod);
  return mod.exports;
}

function contrast() {
  const {colors} = load(path.join(THEME, 'tokens.js'));
  const {pairRatio} = load(path.join(THEME, 'contrast.js'));
  const pairsFile = path.join(THEME, 'contrastPairs.js');
  const {PAIRS, MINIMUM, TARGET} = load(pairsFile);
  const lines = fs.readFileSync(pairsFile, 'utf8').split('\n');
  const out = [];
  for (const p of PAIRS) {
    const r = Math.floor(pairRatio(p.fg, p.bg, colors) * 100) / 100;
    const fg = typeof p.fg === 'string' ? p.fg : `${p.fg.color} at ${p.fg.opacity * 100} %`;
    const line = lines.findIndex((l) => l.includes(p.where)) + 1;
    const base = {rule: p.kind === 'graphic' ? 2 : 1, file: rel(pairsFile), line, value: `${r.toFixed(2)}:1`};
    const what = `${fg} on ${p.bg.join(' + ')} (${p.kind}): ${p.where}`;
    if (r < MINIMUM[p.kind]) out.push({...base, level: 'fail', message: `needs ${MINIMUM[p.kind]}:1. ${what}`});
    else if (TARGET[p.kind] && r < TARGET[p.kind]) out.push({...base, level: 'warn', message: `target ${TARGET[p.kind]}:1. ${what}`});
  }
  return out;
}

// The Jest test is the gate for contrast: it must pass, whatever the report above computes.
function contrastTest() {
  const outFile = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'a11y-')), 'jest.json');
  const res = spawnSync('npx', ['jest', '--silent', '--json', `--outputFile=${outFile}`, 'src/redesign/theme/__tests__/contrast.test.js'], {
    cwd: ROOT,
    encoding: 'utf8',
    timeout: 300000,
  });
  if (!fs.existsSync(outFile)) return [{level: 'fail', rule: 1, file: 'jest', line: 0, value: '', message: `contrast test did not run: ${res.stderr?.slice(-500)}`}];
  const json = JSON.parse(fs.readFileSync(outFile, 'utf8'));
  // Passing means: Jest exited 0 and ran every test of the suite (none skipped, none failed).
  const ran = res.status === 0 && json.numTotalTests > 0 && json.numPassedTests === json.numTotalTests;
  return ran ? [] : [{level: 'fail', rule: 1, file: 'src/redesign/theme/__tests__/contrast.test.js', line: 0, value: `${json.numPassedTests}/${json.numTotalTests} passed`, message: 'contrast test failed or did not run every test'}];
}

function lint() {
  const res = spawnSync(
    'npx',
    ['eslint', '--no-eslintrc', '-c', 'scripts/a11y/eslintrc.json', '--ext', '.js', '--ignore-pattern', '**/__tests__/**', '-f', 'json', 'src/redesign'],
    {cwd: ROOT, encoding: 'utf8', timeout: 300000, maxBuffer: 64 * 1024 * 1024},
  );
  let files;
  try {
    files = JSON.parse(res.stdout);
  } catch (e) {
    return [{level: 'fail', rule: 8, file: 'eslint', line: 0, value: '', message: `eslint did not run: ${(res.stderr || res.stdout || '').slice(-500)}`}];
  }
  return files.flatMap((f) =>
    f.messages.map((m) => ({
      level: m.severity === 2 ? 'fail' : 'warn',
      rule: 8,
      file: rel(f.filePath),
      line: m.line,
      value: m.ruleId ?? '',
      message: m.message,
    })),
  );
}

function main() {
  const all = [...contrast(), ...lint(), ...staticCheck.run()];
  const fromReport = all.filter((f) => f.level === 'fail').length;
  // The Jest test adds a line only when it disagrees with the report (it should not).
  const gate = contrastTest();
  if (gate.length && !all.some((f) => f.level === 'fail' && f.rule <= 2)) all.push(...gate);
  const sort = (a, b) => a.rule - b.rule || a.file.localeCompare(b.file) || a.line - b.line;
  const fails = all.filter((f) => f.level === 'fail').sort(sort);
  const warns = all.filter((f) => f.level === 'warn').sort(sort);

  if (MD) {
    const table = (rows) =>
      ['| Rule | File:line | Measured | What |', '| --- | --- | --- | --- |', ...rows.map((f) => `| ${f.rule} | \`${f.file}:${f.line}\` | ${f.value} | ${f.message.replace(/\|/g, '\\|')} |`)].join('\n');
    console.log(`## Failures (${fails.length})\n\n${table(fails)}\n\n## Target warnings (${warns.length})\n\n${table(warns)}`);
  } else {
    const line = (f) => `  rule ${f.rule}  ${f.file}:${f.line}  ${f.value}  ${f.message}`;
    console.log(`Accessibility check (src/redesign)\n\nFailures: ${fails.length}`);
    fails.forEach((f) => console.log(line(f)));
    console.log(`\nTarget warnings (AAA and targets, not a failure): ${warns.length}`);
    warns.forEach((f) => console.log(line(f)));
    console.log(fails.length ? '\nFAIL: correct the failures above (see .claude/skills/accessibility/SKILL.md).' : '\nPASS');
  }
  process.exit(fails.length || fromReport ? 1 : 0);
}

main();
