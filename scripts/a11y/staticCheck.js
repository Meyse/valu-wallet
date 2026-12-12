// Static accessibility checks for src/redesign (rules 4, 5, 6, 7 and the name part of rule 8 of
// .claude/skills/accessibility/SKILL.md). It reads the source; it does not run the app, so it only
// sees literal values (numbers in styles and props, StyleSheet.create in the same file).
//
//   rule 4  touch area below 44 pt (iOS) or 48 dp (Android), size + hitSlop       fail
//   rule 5  font size below 11                                                     fail
//   rule 5  body text token below 16 (target)                                      warn
//   rule 6  allowFontScaling={false}; maxFontSizeMultiplier below 2 without
//           a comment "a11y-reason: ..." just above the element                    fail
//   rule 7  line height below 1.5 x font size on text of 17 or less (AAA target)   warn
//   rule 8  a touchable with no screen reader name (no label, no text inside)      fail
const fs = require('fs');
const path = require('path');
const parser = require('@babel/parser');
const traverse = require('@babel/traverse').default;

const ROOT = path.resolve(__dirname, '../..');
const SRC = path.join(ROOT, 'src/redesign');
const MIN_FONT = 11;
const BODY_TARGET = 16;
const MIN_SCALE = 2; // 200 %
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

function checkFile(file, icons) {
  const rel = path.relative(ROOT, file);
  const code = fs.readFileSync(file, 'utf8');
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

  // Top-level constants and StyleSheet.create maps of this file.
  const consts = {};
  const sheets = {};
  for (const stmt of ast.program.body) {
    const decl = stmt.type === 'ExportNamedDeclaration' ? stmt.declaration : stmt;
    if (decl?.type !== 'VariableDeclaration') continue;
    for (const d of decl.declarations) {
      if (d.id.type !== 'Identifier' || !d.init) continue;
      consts[d.id.name] = d.init;
      const init = d.init;
      if (
        init.type === 'CallExpression' &&
        init.callee.type === 'MemberExpression' &&
        init.callee.object.name === 'StyleSheet' &&
        init.callee.property.name === 'create' &&
        init.arguments[0]?.type === 'ObjectExpression'
      ) {
        const map = {};
        for (const p of init.arguments[0].properties) {
          if (p.type === 'ObjectProperty' && p.value.type === 'ObjectExpression') map[p.key.name ?? p.key.value] = p.value;
        }
        sheets[d.id.name] = map;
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

  // A written reason: "a11y-reason:" in a comment from 3 lines above the element to the prop.
  function hasReason(from, to) {
    for (let l = Math.max(1, from - 3); l <= to; l++) if (/a11y-reason:/.test(lines[l - 1])) return true;
    return false;
  }

  traverse(ast, {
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
      const maxScale = attr(el, 'maxFontSizeMultiplier');
      const ms = maxScale && num(attrExpr(maxScale));
      if (ms && ms.ios !== 0 && ms.ios < MIN_SCALE && !hasReason(el.loc.start.line, maxScale.loc.start.line)) {
        add('fail', 6, maxScale, `${ms.ios}`, `maxFontSizeMultiplier below ${MIN_SCALE} with no "a11y-reason:" comment`);
      }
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
  return listFiles(SRC).flatMap((f) => checkFile(f, icons));
}

module.exports = {run};

if (require.main === module) {
  const found = run();
  for (const f of found) console.log(`${f.level}\trule ${f.rule}\t${f.file}:${f.line}\t${f.value}\t${f.message}`);
  process.exit(found.some((f) => f.level === 'fail') ? 1 : 0);
}
