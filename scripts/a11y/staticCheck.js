// Static accessibility checks for src/redesign (rules 4, 5, 6, 7 and the name part of rule 8 of
// .claude/skills/accessibility/SKILL.md). It reads the source; it does not run the app, so it only
// sees literal values (numbers in styles and props, StyleSheet.create and themedStyles in the same file).
//
//   rule 4  touch area below 44 pt (iOS) or 48 dp (Android), size + hitSlop       fail
//   rule 5  font size below 11                                                     fail
//   rule 5  body text token below 16 (target)                                      warn
//   rule 6  allowFontScaling={false}; maxFontSizeMultiplier below 2 without
//           a comment "a11y-reason: ..." just above the element                    fail
//   rule 6  Text or TextInput imported from react-native (or Animated.Text) instead of
//           components/Text.js, which turns font scaling on; components/Text.js no
//           longer passes allowFontScaling last                                    fail
//   rule 6  every maxFontSizeMultiplier cap below 2 with its reason (the list)      warn
//   rule 6  fixedLines (a line limit kept at large text) without "a11y-reason:"     fail
//           with its reason (the list)                                            warn
//   rule 6  adjustsFontSizeToFit (text that shrinks instead of growing) without
//           "a11y-reason:"                                                         fail
//           with its reason (the list)                                            warn
//   rule 6  a sheet whose content brings its own scroll (SheetFrame `fit` or
//           `ownScroll`) in a file with no ScrollView, SheetScroll or list:
//           content taller than the sheet could not be reached                     fail
//           (numberOfLines is not checked: components/Text.js lifts it at large text)
//   rule 7  line height below 1.5 x font size on text of 17 or less (AAA target)   warn
//   rule 8  a touchable with no screen reader name (no label, no text inside)      fail
//   rule 1, 2  a text colour (Text, TextInput style `color`, `placeholderTextColor`) or an
//           icon colour (Icon `color`) that is not a foreground of the contrast table
//           (theme/contrastPairs.js), or a text style opacity whose colour + opacity is
//           not in the table                                                       fail
//           The check knows the foreground, not the background: it makes sure a new
//           colour or opacity reaches the table; the contrast test then measures it.
const fs = require('fs');
const path = require('path');
const parser = require('@babel/parser');
const traverse = require('@babel/traverse').default;
const {load} = require('./loadTheme');

const ROOT = path.resolve(__dirname, '../..');
const SRC = path.join(ROOT, 'src/redesign');
const MIN_FONT = 11;
const BODY_TARGET = 16;
const MIN_SCALE = 2; // 200 %
// The redesign's Text and TextInput (font scaling on); the app's default is off.
const TEXT_FILE = path.join(SRC, 'components/Text.js');
const TARGET = {ios: 44, android: 48};
const LINE_HEIGHT = 1.5;
const TOUCHABLES = new Set([
  'Pressable',
  'TouchableOpacity',
  'TouchableHighlight',
  'TouchableWithoutFeedback',
  'TouchableNativeFeedback',
]);
// Children that give a touchable no name of their own.
const NAMELESS = new Set(['Icon', 'Svg', 'SvgXml', 'Path', 'Image', 'ActivityIndicator', 'View', 'GlassSurface']);

function listFiles(dir) {
  return fs.readdirSync(dir, {withFileTypes: true}).flatMap((d) => {
    const p = path.join(dir, d.name);
    if (d.isDirectory()) return d.name === '__tests__' ? [] : listFiles(p);
    return /\.js$/.test(d.name) ? [p] : [];
  });
}

// Icon.js: the drawn size of each named icon (width, height of its SVG).
function iconSizes() {
  const src = fs.readFileSync(path.join(SRC, 'components/Icon.js'), 'utf8');
  const sizes = {};
  const re = /^\s{2}([A-Za-z0-9]+):\s*['"`]<svg[^>]*?width=\\?"(\d+)\\?"[^>]*?height=\\?"(\d+)\\?"/gm;
  let m;
  while ((m = re.exec(src))) sizes[m[1]] = {w: Number(m[2]), h: Number(m[3])};
  return sizes;
}

const both = (v) => ({ios: v, android: v});

// The foregrounds of the contrast table: token names, hex values (upper case), and
// colour@opacity for a node opacity (a number, or the token name of an opacity). A token counts by its
// dark and its light value together, so a hex in the code never counts as the token whose dark value it
// has: it would not change in the light set.
function tableColours() {
  const {palettes} = load(path.join(SRC, 'theme/tokens.js'));
  const colors = palettes.dark.page;
  const {PAIRS} = load(path.join(SRC, 'theme/contrastPairs.js'));
  const hex = (c) => (c in colors ? `${colors[c]}|${palettes.light.page[c]}` : c).toUpperCase();
  // A text colour must be measured as text (4.5:1); an icon colour as text or as a graphic.
  const plain = {text: new Set(), icon: new Set()};
  const withOpacity = new Set();
  for (const {fg, kind} of PAIRS) {
    if (typeof fg !== 'string') {
      if (kind !== 'graphic') withOpacity.add(`${hex(fg.color)}@${fg.opacity}`);
      continue;
    }
    plain.icon.add(hex(fg));
    if (kind !== 'graphic') plain.text.add(hex(fg));
  }
  return {colors, plain, withOpacity, hex};
}

// code: the source (read from file when not given; the unit test passes its own).
function checkFile(file, icons, table, code = fs.readFileSync(file, 'utf8')) {
  const rel = path.relative(ROOT, file);
  const lines = code.split('\n');
  const out = [];
  const add = (level, rule, node, value, message) =>
    out.push({level, rule, file: rel, line: node.loc.start.line, value, message});

  let ast;
  try {
    ast = parser.parse(code, {sourceType: 'module', plugins: ['jsx']});
  } catch (e) {
    return [{level: 'fail', rule: 0, file: rel, line: e.loc?.line ?? 1, value: '', message: `Cannot parse: ${e.message}`}];
  }

  // The style object of StyleSheet.create({...}) or of themedStyles(colors => ({...})) (theme/theme.js).
  const sheetObject = (init) => {
    if (init.type !== 'CallExpression') return null;
    const arg = init.arguments[0];
    if (init.callee.type === 'MemberExpression' && init.callee.object.name === 'StyleSheet' && init.callee.property.name === 'create') return arg?.type === 'ObjectExpression' ? arg : null;
    if (init.callee.name === 'themedStyles' && arg?.type === 'ArrowFunctionExpression' && arg.body.type === 'ObjectExpression') return arg.body;
    return null;
  };

  // Top-level constants and style sheets of this file.
  const consts = {};
  const sheets = {};
  for (const stmt of ast.program.body) {
    const decl = stmt.type === 'ExportNamedDeclaration' ? stmt.declaration : stmt;
    if (decl?.type !== 'VariableDeclaration') continue;
    for (const d of decl.declarations) {
      if (d.id.type !== 'Identifier' || !d.init) continue;
      consts[d.id.name] = d.init;
      const sheet = sheetObject(d.init);
      if (sheet) {
        const map = {};
        for (const p of sheet.properties) {
          if (p.type === 'ObjectProperty' && p.value.type === 'ObjectExpression') map[p.key.name ?? p.key.value] = p.value;
        }
        // `const useStyles = themedStyles(...)`: the components read it as `const styles = useStyles()`.
        const name = d.id.name.replace(/^use([A-Z])/, (all, c) => c.toLowerCase());
        sheets[name] = map;
      }
    }
  }
  const src = (node) => code.slice(node.start, node.end);

  // A number, per platform, or null when the source does not say.
  function num(node, depth = 0) {
    if (!node || depth > 5) return null;
    if (node.type === 'NumericLiteral') return both(node.value);
    if (node.type === 'Identifier' && consts[node.name]) return num(consts[node.name], depth + 1);
    if (node.type === 'ConditionalExpression') {
      const a = num(node.consequent, depth + 1);
      const b = num(node.alternate, depth + 1);
      if (!a || !b) return null;
      const test = src(node.test);
      if (/android/i.test(test) && !/!/.test(test)) return {android: a.android, ios: b.ios};
      if (/ios/i.test(test) && !/!/.test(test)) return {ios: a.ios, android: b.android};
      return {ios: Math.min(a.ios, b.ios), android: Math.min(a.android, b.android)};
    }
    if (node.type === 'BinaryExpression' && ['+', '-', '*', '/'].includes(node.operator)) {
      const a = num(node.left, depth + 1);
      const b = num(node.right, depth + 1);
      if (!a || !b) return null;
      const f = {'+': (x, y) => x + y, '-': (x, y) => x - y, '*': (x, y) => x * y, '/': (x, y) => x / y}[node.operator];
      return {ios: f(a.ios, b.ios), android: f(a.android, b.android)};
    }
    return null;
  }

  // The style objects a style prop resolves to; `unknown` when a part cannot be read.
  function styleObjects(node, acc = {objs: [], unknown: false}) {
    if (!node) return acc;
    switch (node.type) {
      case 'ObjectExpression':
        acc.objs.push(node);
        break;
      case 'MemberExpression':
        if (sheets[node.object.name] && sheets[node.object.name][node.property.name]) acc.objs.push(sheets[node.object.name][node.property.name]);
        else if (node.object.name !== 'StyleSheet') acc.unknown = true;
        break;
      case 'ArrayExpression':
        node.elements.forEach((e) => styleObjects(e, acc));
        break;
      case 'LogicalExpression':
        styleObjects(node.right, acc);
        if (node.operator !== '&&') styleObjects(node.left, acc);
        break;
      case 'ConditionalExpression':
        styleObjects(node.consequent, acc);
        styleObjects(node.alternate, acc);
        break;
      case 'ArrowFunctionExpression': {
        const ret = node.body.type === 'BlockStatement' ? node.body.body.find((s) => s.type === 'ReturnStatement')?.argument : node.body;
        styleObjects(ret, acc);
        break;
      }
      case 'Identifier':
        if (consts[node.name]?.type === 'ObjectExpression') acc.objs.push(consts[node.name]);
        else if (!['rippleClip', 'undefined'].includes(node.name)) acc.unknown = true;
        break;
      case 'CallExpression': // pressedStyle(pressed, ...) and similar: a press look, not a size
      case 'NullLiteral':
      case 'BooleanLiteral':
        break;
      default:
        acc.unknown = true;
    }
    return acc;
  }

  const prop = (obj, name) => obj.properties.find((p) => p.type === 'ObjectProperty' && (p.key.name ?? p.key.value) === name);
  const attr = (el, name) => el.attributes.find((a) => a.type === 'JSXAttribute' && a.name.name === name);
  const attrExpr = (a) => (a?.value?.type === 'JSXExpressionContainer' ? a.value.expression : a?.value);

  function size(objs) {
    const s = {w: null, h: null, stretch: false};
    for (const o of objs) {
      for (const [key, axis] of [['width', 'w'], ['minWidth', 'w'], ['height', 'h'], ['minHeight', 'h']]) {
        const p = prop(o, key);
        if (!p) continue;
        const v = num(p.value);
        if (!v) {
          if (key === 'width' || key === 'height') s[axis] = 'unknown';
          continue;
        }
        const cur = s[axis] && s[axis] !== 'unknown' ? s[axis] : null;
        s[axis] = cur && key.startsWith('min') ? {ios: Math.max(cur.ios, v.ios), android: Math.max(cur.android, v.android)} : v;
      }
      if (prop(o, 'flex') || prop(o, 'flexGrow') || prop(o, 'alignSelf') || prop(o, 'position')) s.stretch = true;
    }
    return s;
  }

  function hitSlop(el) {
    const a = attr(el, 'hitSlop');
    if (!a) return {x: both(0), y: both(0)};
    const e = attrExpr(a);
    const n = num(e);
    if (n) return {x: {ios: 2 * n.ios, android: 2 * n.android}, y: {ios: 2 * n.ios, android: 2 * n.android}};
    const obj = e?.type === 'Identifier' ? consts[e.name] : e;
    if (obj?.type !== 'ObjectExpression') return null;
    const side = (k) => (prop(obj, k) ? num(prop(obj, k).value) : both(0));
    const [t, b, l, r] = ['top', 'bottom', 'left', 'right'].map(side);
    if (!t || !b || !l || !r) return null;
    return {x: {ios: l.ios + r.ios, android: l.android + r.android}, y: {ios: t.ios + b.ios, android: t.android + b.android}};
  }

  const elName = (n) => (n.type === 'JSXIdentifier' ? n.name : n.type === 'JSXMemberExpression' ? `${elName(n.object)}.${n.property.name}` : '');
  const meaningfulChildren = (node) =>
    node.children.filter((c) => !(c.type === 'JSXText' && !c.value.trim()) && !(c.type === 'JSXExpressionContainer' && c.expression.type === 'JSXEmptyExpression'));

  // Does a JSX subtree give a name (text or a component that can carry text)?
  function hasText(children) {
    return children.some((c) => {
      if (c.type === 'JSXText') return c.value.trim() !== '';
      if (c.type === 'JSXExpressionContainer') {
        const e = c.expression;
        if (e.type === 'JSXElement' || e.type === 'JSXFragment') return hasText([e]);
        if (e.type === 'LogicalExpression' || e.type === 'ConditionalExpression') {
          const parts = e.type === 'LogicalExpression' ? [e.right] : [e.consequent, e.alternate];
          return parts.some((p) => (p.type === 'JSXElement' ? hasText([p]) : p.type !== 'NullLiteral'));
        }
        return e.type !== 'NullLiteral';
      }
      if (c.type === 'JSXFragment') return hasText(c.children);
      if (c.type === 'JSXElement') {
        const n = elName(c.openingElement.name);
        if (n === 'Text' || n.endsWith('.Text')) return true;
        const base = n.split('.').pop();
        if (!NAMELESS.has(base) && !NAMELESS.has(n)) return true; // a component: it may hold text
        return hasText(c.children);
      }
      return false;
    });
  }

  // A written reason: "a11y-reason:" in the comment block right above line `from` (nothing but
  // comments between), or on the lines from `from` to `to` (the element up to the prop).
  function reasonText(from, to) {
    let k = from - 1;
    while (k >= 1) {
      const t = lines[k - 1].trim();
      if (/^\/\//.test(t)) k--;
      else if (/\*\/\}?$/.test(t)) {
        while (k >= 1 && !/\/\*/.test(lines[k - 1])) k--;
        k--;
      } else break;
    }
    for (let l = k + 1; l <= to; l++) {
      const m = /a11y-reason:\s*(.*?)\s*(\*\/\}?)?\s*$/.exec(lines[l - 1]);
      if (!m) continue;
      // The reason goes on over the next comment lines.
      let text = m[1];
      if (/\/\*/.test(lines[l - 1]) && !/\*\//.test(lines[l - 1])) {
        for (let k = l; k < lines.length; k++) {
          text += ` ${lines[k].replace(/\*\/\}?\s*$/, '').trim()}`;
          if (/\*\//.test(lines[k])) break;
        }
      }
      for (let k = l; k < lines.length && /^\s*\/\/(?!.*a11y-reason)/.test(lines[k]); k++) text += ` ${lines[k].replace(/^\s*\/\/\s*/, '')}`;
      return text.trim() || 'see the comment';
    }
    return null;
  }
  const hasReason = (from, to) => reasonText(from, to) !== null;


  // Rules 1, 2: the colours a style or colour expression can take ('?' when the source does not say).
  // scope: the Babel scope of the element, to read a constant declared inside a component.
  function colourValues(node, scope, depth = 0) {
    if (!node || depth > 5) return ['?'];
    const next = (n) => colourValues(n, scope, depth + 1);
    if (node.type === 'StringLiteral') return [node.value];
    if (node.type === 'MemberExpression' && node.object.name === 'colors' && !node.computed) return [`token:${node.property.name}`];
    if (node.type === 'Identifier') {
      const b = scope?.getBinding(node.name);
      if (b?.constant && b.path.isVariableDeclarator() && b.path.node.init) return next(b.path.node.init);
      if (consts[node.name]) return next(consts[node.name]);
    }
    if (node.type === 'ConditionalExpression') return [...next(node.consequent), ...next(node.alternate)];
    if (node.type === 'LogicalExpression') return node.operator === '&&' ? next(node.right) : [...next(node.left), ...next(node.right)];
    return ['?'];
  }
  const NO_PAINT = new Set(['transparent', 'none']);
  const colourHex = (v) => (v.startsWith('token:') ? table.hex(v.slice(6)) : v.toUpperCase());
  const opacityName = (o) => (typeof o === 'string' ? o : `${o * 100} %`);
  const colourName = (v) => (v.startsWith('token:') ? v.slice(6) : v);
  function checkColour(node, valueNode, kind, opacities = [], scope = null) {
    const reason = reasonText(node.loc.start.line, node.loc.end.line);
    const plain = table.plain[kind];
    for (const v of colourValues(valueNode, scope)) {
      if (v === '?' || NO_PAINT.has(v)) continue;
      if (v.startsWith('token:') && !(v.slice(6) in table.colors)) continue; // not a colour token
      const h = colourHex(v);
      const listed = opacities.length ? opacities.every((o) => table.withOpacity.has(`${h}@${o}`)) : plain.has(h);
      if (!listed && reason) {
        add('warn', kind === 'icon' ? 2 : 1, node, colourName(v) + (opacities.length ? ` at ${opacities.map(opacityName).join(', ')}` : ''), `colour not measured (a11y-reason: ${reason})`);
        continue;
      }
      if (!plain.has(h) && !opacities.length) {
        add('fail', kind === 'icon' ? 2 : 1, node, colourName(v), `${kind} colour not in the contrast table (theme/contrastPairs.js): add its pair`);
      }
      for (const o of opacities) {
        if (!table.withOpacity.has(`${h}@${o}`)) {
          add('fail', 1, node, `${colourName(v)} at ${opacityName(o)}`, 'text colour + opacity not in the contrast table (theme/contrastPairs.js): add its pair');
        }
      }
    }
  }
  const TEXTS = new Set(['Text', 'TextInput']);
  // Rule 6: a sheet that brings its own scroll needs one in its file (a sheet without `fit` gets the
  // scroll of SheetFrame).
  // A scroll element in the code (comments do not count). The check stays per file: a sheet's content
  // is often a component of the same file; a scroll in another sheet of the file is not caught.
  let uncommented = code;
  for (const c of [...(ast.comments ?? [])].sort((x, y) => y.start - x.start)) uncommented = uncommented.slice(0, c.start) + uncommented.slice(c.end);
  const hasScroll = /<(ScrollView|SheetScroll|FlatList|SectionList)\b/.test(uncommented);

  // `import * as RN from 'react-native'` or a default import: <RN.Text> skips components/Text.js.
  const nativeNamespaces = new Set();
  traverse(ast, {
    ImportDeclaration(p) {
      if (p.node.source.value !== 'react-native' || file === TEXT_FILE) return;
      for (const sp of p.node.specifiers) {
        if (sp.type !== 'ImportSpecifier') nativeNamespaces.add(sp.local.name);
        const n = sp.imported?.name;
        if (n === 'Text' || n === 'TextInput') {
          add('fail', 6, sp, n, `${n} from react-native does not follow the system text size: import it from components/Text.js`);
        }
      }
    },
    ObjectProperty(p) {
      const key = p.node.key.name ?? p.node.key.value;
      if (key === 'fontSize') {
        const v = num(p.node.value);
        if (v && Math.min(v.ios, v.android) < MIN_FONT) add('fail', 5, p.node, `${Math.min(v.ios, v.android)}`, `font size below ${MIN_FONT}`);
        const lh = p.parent.properties && prop(p.parent, 'lineHeight');
        const lv = lh && num(lh.value);
        if (v && lv && v.ios <= 17 && lv.ios < LINE_HEIGHT * v.ios) {
          add('warn', 7, p.node, `${v.ios}/${lv.ios}`, `line height ${(lv.ios / v.ios).toFixed(2)} x, target ${LINE_HEIGHT} x`);
        }
      }
      if (key === 'allowFontScaling' && p.node.value.type === 'BooleanLiteral' && !p.node.value.value) {
        add('fail', 6, p.node, 'false', 'allowFontScaling: false stops large system text');
      }
    },
    CallExpression(p) {
      // tokens.js: t(family, size, lineHeight) builds the type scale.
      if (!file.endsWith(path.join('theme', 'tokens.js')) || p.node.callee.name !== 't' || p.node.arguments.length < 3) return;
      const [, s, lh] = p.node.arguments.map((a) => num(a));
      if (!s) return;
      const owner = p.parent.type === 'ObjectProperty' ? p.parent.key.name : '';
      if (s.ios < MIN_FONT) add('fail', 5, p.node, `${s.ios}`, `type.${owner}: font size below ${MIN_FONT}`);
      else if (/^body/.test(owner) && s.ios < BODY_TARGET) add('warn', 5, p.node, `${s.ios}`, `type.${owner}: body text target is ${BODY_TARGET} or 17`);
      if (lh && s.ios <= 17 && lh.ios < LINE_HEIGHT * s.ios) {
        add('warn', 7, p.node, `${s.ios}/${lh.ios}`, `type.${owner}: line height ${(lh.ios / s.ios).toFixed(2)} x, target ${LINE_HEIGHT} x`);
      }
    },
    JSXOpeningElement(p) {
      const el = p.node;
      const name = elName(el.name);
      const scaling = attr(el, 'allowFontScaling');
      if (scaling && attrExpr(scaling)?.type === 'BooleanLiteral' && !attrExpr(scaling).value) {
        add('fail', 6, scaling, 'false', 'allowFontScaling={false} stops large system text');
      }
      if (/^Animated\.(Text|TextInput)$/.test(name)) {
        add('fail', 6, el, name, `${name} does not follow the system text size: animate the Text of components/Text.js`);
      }
      if (file === TEXT_FILE && /^Native(Text|TextInput)$/.test(name)) {
        const last = el.attributes[el.attributes.length - 1];
        const on = last?.type === 'JSXAttribute' && last.name.name === 'allowFontScaling' && (last.value === null || attrExpr(last)?.value === true);
        if (!on) add('fail', 6, el, name, 'components/Text.js must pass allowFontScaling (true) as its last prop');
      }
      const fixed = attr(el, 'fixedLines');
      if (fixed && !(attrExpr(fixed)?.type === 'BooleanLiteral' && !attrExpr(fixed).value)) {
        const reason = reasonText(el.loc.start.line, fixed.loc.start.line);
        if (reason) add('warn', 6, fixed, fixed.value ? src(attrExpr(fixed)) : 'true', `line limit kept at large text (a11y-reason: ${reason})`);
        else add('fail', 6, fixed, 'fixedLines', 'fixedLines (a line limit kept at large text) with no "a11y-reason:" comment');
      }
      const shrink = attr(el, 'adjustsFontSizeToFit');
      if (TEXTS.has(name) && shrink && !(attrExpr(shrink)?.type === 'BooleanLiteral' && !attrExpr(shrink).value)) {
        const reason = reasonText(el.loc.start.line, shrink.loc.start.line);
        if (reason) add('warn', 6, shrink, shrink.value ? src(attrExpr(shrink)) : 'true', `shrinks to fit instead of growing (a11y-reason: ${reason})`);
        else add('fail', 6, shrink, 'adjustsFontSizeToFit', 'adjustsFontSizeToFit (text that shrinks at large text) with no "a11y-reason:" comment');
      }
      if (name === 'SheetFrame' && !hasScroll) {
        const own = ['fit', 'ownScroll'].map((n) => attr(el, n)).find((a) => a && !(attrExpr(a)?.type === 'BooleanLiteral' && !attrExpr(a).value));
        if (own) add('fail', 6, own, own.name.name, `SheetFrame ${own.name.name}: the content brings its own scroll, but this file has no ScrollView or SheetScroll`);
      }
      const maxScale = attr(el, 'maxFontSizeMultiplier');
      const ms = maxScale && num(attrExpr(maxScale));
      if (ms && ms.ios !== 0 && ms.ios < MIN_SCALE) {
        const reason = reasonText(el.loc.start.line, maxScale.loc.start.line);
        if (reason) add('warn', 6, maxScale, `${ms.ios}`, `text size cap ${ms.ios * 100} % (a11y-reason: ${reason})`);
        else add('fail', 6, maxScale, `${ms.ios}`, `maxFontSizeMultiplier below ${MIN_SCALE} with no "a11y-reason:" comment`);
      } else if (maxScale && !ms) {
        const reason = reasonText(el.loc.start.line, maxScale.loc.start.line);
        if (reason) add('warn', 6, maxScale, src(attrExpr(maxScale)), `text size cap (a11y-reason: ${reason})`);
        else add('fail', 6, maxScale, src(attrExpr(maxScale)), 'maxFontSizeMultiplier the check cannot read, with no "a11y-reason:" comment');
      }
      const [ns, member] = name.split('.');
      if (nativeNamespaces.has(ns) && (member === 'Text' || member === 'TextInput')) {
        add('fail', 6, el, name, `${name} does not follow the system text size: use the ${member} of components/Text.js`);
      }
      if (TEXTS.has(name)) {
        // A colour pairs with the opacity of its own style object, and with an opacity from a style
        // object that sets no colour (a dim style); both platform values count.
        const st = styleObjects(attrExpr(attr(el, 'style')));
        const opacitiesOf = (o) => {
          const node = prop(o, 'opacity')?.value;
          if (node?.type === 'MemberExpression' && node.object.name === 'colors') return [node.property.name];
          const v = node && num(node);
          return v ? [...new Set([v.ios, v.android])].filter((x) => x < 1) : [];
        };
        const shared = st.objs.filter((o) => !prop(o, 'color')).flatMap(opacitiesOf);
        for (const o of st.objs) {
          const c = prop(o, 'color');
          if (c) checkColour(c, c.value, 'text', [...new Set([...opacitiesOf(o), ...shared])], p.scope);
        }
        const ph = attr(el, 'placeholderTextColor');
        if (ph) checkColour(ph, attrExpr(ph), 'text', [], p.scope);
      }
      if (name === 'Icon' && attr(el, 'color')) checkColour(attr(el, 'color'), attrExpr(attr(el, 'color')), 'icon', [], p.scope);
      if (!TOUCHABLES.has(name)) return;
      const hidden = attrExpr(attr(el, 'accessible'));
      if (hidden?.type === 'BooleanLiteral' && !hidden.value) return; // not a screen reader element
      const spread = el.attributes.some((a) => a.type === 'JSXSpreadAttribute');
      const children = meaningfulChildren(p.parent);

      // Rule 8: a name.
      const named = ['accessibilityLabel', 'aria-label', 'accessibilityLabelledBy', 'aria-labelledby'].some((n) => attr(el, n));
      if (!named && !spread && !hasText(children)) add('fail', 8, el, name, 'touchable with no screen reader name (no accessibilityLabel, no text)');

      // Rule 4: the touch area.
      const st = styleObjects(attrExpr(attr(el, 'style')));
      let s = size(st.objs);
      if (!s.w && !s.h && !st.unknown && children.length === 1 && children[0].type === 'JSXElement') {
        // A touchable around one icon and nothing else is the size of the icon.
        const c = children[0].openingElement;
        const iconName = attrExpr(attr(c, 'name'));
        if (elName(c.name) === 'Icon' && iconName?.type === 'StringLiteral' && icons[iconName.value]) {
          const sz = num(attrExpr(attr(c, 'size')));
          const ic = icons[iconName.value];
          const w = sz ? sz.ios : ic.w;
          s = {w: both(w), h: both(sz ? (sz.ios * ic.h) / ic.w : ic.h), stretch: false};
        }
      }
      const slop = hitSlop(el);
      if (!slop) return;
      const short = [];
      for (const os of ['ios', 'android']) {
        const w = s.w && s.w !== 'unknown' && !s.stretch ? s.w[os] + slop.x[os] : null;
        const h = s.h && s.h !== 'unknown' ? s.h[os] + slop.y[os] : null;
        if ((w !== null && w < TARGET[os]) || (h !== null && h < TARGET[os])) {
          short.push(`${os} ${w ?? 'auto'} x ${h ?? 'auto'} (needs ${TARGET[os]})`);
        }
      }
      if (short.length) add('fail', 4, el, short.join('; '), `touch area too small (size + hitSlop)`);
    },
  });
  return out;
}

function run() {
  const icons = iconSizes();
  const table = tableColours();
  return listFiles(SRC).flatMap((f) => checkFile(f, icons, table));
}

module.exports = {run, checkFile, iconSizes, tableColours};

if (require.main === module) {
  const found = run();
  for (const f of found) console.log(`${f.level}\trule ${f.rule}\t${f.file}:${f.line}\t${f.value}\t${f.message}`);
  process.exit(found.some((f) => f.level === 'fail') ? 1 : 0);
}
