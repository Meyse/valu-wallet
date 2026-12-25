// WCAG 2.2 contrast (success criteria 1.4.3, 1.4.6, 1.4.11). Plain functions, no React Native, so
// the contrast test and `corepack pnpm a11y` use the same math.

const channel = (v) => {
  const s = v / 255;
  return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
};

// '#RGB', '#RRGGBB' or '#RRGGBBAA' -> {r, g, b, a} with a in 0..1.
export function parseHex(hex) {
  let h = hex.replace('#', '');
  if (h.length === 3) h = h.split('').map((c) => c + c).join('');
  if (h.length !== 6 && h.length !== 8) throw new Error(`Not a hex colour: ${hex}`);
  const n = (i) => parseInt(h.slice(i, i + 2), 16);
  return {r: n(0), g: n(2), b: n(4), a: h.length === 8 ? n(6) / 255 : 1};
}

// Paint `top` (with alpha) over an opaque `under`.
export function over(top, under) {
  const mix = (t, u) => t * top.a + u * (1 - top.a);
  return {r: mix(top.r, under.r), g: mix(top.g, under.g), b: mix(top.b, under.b), a: 1};
}

export function luminance({r, g, b}) {
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

export function ratio(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

// A layer is a hex value or a token name, optionally with a node opacity: 'text', '#FFFFFF66',
// {color: 'textSecondary', opacity: 0.6}. Layers paint bottom first; the first must be opaque.
function layer(spec, palette) {
  const {color, opacity = 1} = typeof spec === 'string' ? {color: spec} : spec;
  const hex = color.startsWith('#') ? color : palette[color];
  if (!hex) throw new Error(`Unknown colour token: ${color}`);
  const c = parseHex(hex);
  return {...c, a: c.a * (typeof opacity === 'string' ? palette[opacity] : opacity)};
}

export function flatten(stack, palette) {
  const layers = (Array.isArray(stack) ? stack : [stack]).map((s) => layer(s, palette));
  if (layers[0].a < 1) throw new Error(`The bottom layer must be opaque: ${JSON.stringify(stack)}`);
  return layers.slice(1).reduce((under, top) => over(top, under), layers[0]);
}

// Contrast of a foreground (one layer) painted over a background stack.
export function pairRatio(fg, bg, palette) {
  const back = flatten(bg, palette);
  return ratio(over(layer(fg, palette), back), back);
}
