// The icons are SVG markup in the colours of the dark design (components/Icon.js, StepIcons.js,
// money/parts.js). In the light set each design colour becomes the light value of its token. In the
// dark set the markup goes out unchanged.
import {palettes} from './tokens';

const TOKEN_OF = {
  WHITE: 'text',
  '#FFFFFF': 'text',
  '#EBEBEB': 'textSecondary',
  '#FAFAFA': 'primary',
  '#3D3D3D': 'textOnPrimary',
  '#FFFFFF26': 'progressTrack',
  '#FFD56F': 'warningIcon',
  '#42DF5E': 'success',
  '#90F993': 'successSoft',
  '#1F89FA': 'accentIcon',
  '#5AB0FF': 'accentIconSoft',
  '#6DB4FF': 'link',
};
const WHITES = new Set(['WHITE', '#FFFFFF']);
const DARK = new Set(Object.values(palettes.dark));

const made = new Map(); // palette -> xml -> themed xml

// onFill: the white parts sit on a coloured fill (a disc, the accent button) and stay white.
export function themedSvg(xml, colors, {onFill = false} = {}) {
  if (!xml || DARK.has(colors)) return xml;
  if (!made.has(colors)) made.set(colors, new Map());
  const cache = made.get(colors);
  const key = onFill ? `fill ${xml}` : xml;
  if (!cache.has(key)) {
    cache.set(
      key,
      xml.replace(/\b(fill|stroke)="(white|#[0-9A-Fa-f]{6}(?:[0-9A-Fa-f]{2})?)"/g, (all, attribute, value) => {
        const token = TOKEN_OF[value.toUpperCase()];
        if (!token || (onFill && WHITES.has(value.toUpperCase()))) return all;
        return `${attribute}="${colors[token]}"`;
      })
        // A quiet icon (the done check, the eye): the quiet opacity of the set.
        .replace(/\bopacity="0\.6"/g, `opacity="${colors.opacityQuiet}"`),
    );
  }
  return cache.get(key);
}
