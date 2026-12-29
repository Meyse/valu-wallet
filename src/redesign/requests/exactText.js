// Text from a requester, shown so that nothing in it is hidden or moved. No React.
// A sender can put characters in a text that show nothing or change the order of what is around them
// (control characters, direction marks, zero-width characters, tags), or push the end of a text out of
// sight with empty lines. Each such character is shown as a mark, for example "[U+202E]", and the
// character itself is not drawn, so it has no effect on the text on the screen.

// Shows nothing, or moves text. Not here: a tab and a line feed (drawn as they are).
const HIDDEN = [
  [0x00, 0x08], [0x0b, 0x1f], [0x7f, 0x9f], [0xad, 0xad], [0x34f, 0x34f], [0x61c, 0x61c], [0x115f, 0x1160],
  [0x17b4, 0x17b5], [0x180b, 0x180f], [0x200b, 0x200f], [0x2028, 0x202e], [0x2060, 0x206f], [0x2800, 0x2800], [0x3164, 0x3164],
  [0xd800, 0xf8ff], [0xfdd0, 0xfdef], [0xfe00, 0xfe0f], [0xfeff, 0xfeff], [0xffa0, 0xffa0], [0xfff0, 0xffff], [0x13430, 0x1345f], [0x1bca0, 0x1bca3], [0x1d173, 0x1d17a], [0xe0000, 0x10ffff],
];
const within = (list, c) => list.some(([from, to]) => c >= from && c <= to);
// Pictures only: no letters of any language (Japanese is at 0x3040).
const EMOJI = [[0x203c, 0x203c], [0x2049, 0x2049], [0x2122, 0x2122], [0x2139, 0x2139], [0x2190, 0x21ff], [0x231a, 0x23ff], [0x24c2, 0x24c2], [0x25aa, 0x27bf], [0x2934, 0x2935], [0x2b00, 0x2bff], [0x3030, 0x3030], [0x303d, 0x303d], [0x3297, 0x3297], [0x3299, 0x3299], [0x1f000, 0x1faff]];
const isEmoji = c => within(EMOJI, c);
const EMOJI_STYLE = 0xfe0f;
const JOINER = 0x200d;
const KEYCAP = 0x20e3;

const markOf = c => `[U+${c.toString(16).toUpperCase().padStart(4, '0')}]`;

// More empty lines or spaces in a row than this can push text out of sight.
const MAX_EMPTY_LINES = 3;
const MAX_SPACES = 16;
export const LONG_TEXT = 1500;

// The text as parts [{text, mark}]: mark: true for a mark in the place of a hidden character.
// Joined, the parts with mark false are the text without its hidden characters.
export function exactParts(text) {
  const parts = [];
  const add = (piece, mark) => {
    const last = parts[parts.length - 1];
    if (last && last.mark === mark) last.text += piece;
    else parts.push({text: piece, mark});
  };
  const chars = Array.from(text);
  const code = i => (i >= 0 && i < chars.length ? chars[i].codePointAt(0) : -1);
  for (let i = 0; i < chars.length; i++) {
    const c = code(i);
    // A line end of Windows is a line end.
    if (c === 0x0d && code(i + 1) === 0x0a) continue;
    // The parts of one emoji.
    const inEmoji = (c === EMOJI_STYLE && (isEmoji(code(i - 1)) || code(i + 1) === KEYCAP)) || (c === JOINER && isEmoji(code(i + 1)) && (isEmoji(code(i - 1)) || (code(i - 1) === EMOJI_STYLE && isEmoji(code(i - 2)))));
    if (!inEmoji && within(HIDDEN, c)) add(markOf(c), true);
    else add(chars[i], false);
  }
  return parts;
}

// Every kind of space (also the wide ones) but a line end.
const SPACE = '[^\\S\\n]';
const EMPTY_LINES = new RegExp(`(?:\\n${SPACE}*){${MAX_EMPTY_LINES + 2},}`);
const WIDE_GAP = new RegExp(`${SPACE}{${MAX_SPACES + 1},}`);

// Why a person must open this text before it is signed: 'hidden' (characters that show nothing or move
// text), 'gaps' (large empty places), 'long', 'empty', or null.
export function textRisk(text) {
  if (exactParts(text).some(p => p.mark)) return 'hidden';
  if (!text.trim()) return 'empty';
  if (EMPTY_LINES.test(text) || WIDE_GAP.test(text)) return 'gaps';
  return Array.from(text).length > LONG_TEXT ? 'long' : null;
}

// The text with the marks in it, as one string.
export const markedText = text => exactParts(text).map(p => p.text).join('');

// One line of a text for a row, with the marks in it. The end of a longer text is "…".
export function previewOf(text, max = 80) {
  const line = markedText(text).replace(/\s+/g, ' ').trim();
  const chars = Array.from(line);
  return chars.length > max ? `${chars.slice(0, max).join('').trim()}…` : line;
}

// The bytes as text, or null when they are not plain text: not UTF-8, or with control characters.
export function textOfBytes(bytes) {
  if (!bytes?.length) return null;
  const text = bytes.toString('utf8');
  if (!Buffer.from(text, 'utf8').equals(bytes)) return null;
  // eslint-disable-next-line no-control-regex
  return /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\ufffd]/.test(text) ? null : text;
}

// JSON with line breaks, or null when the text is no JSON object or list. Only the space between the
// tokens changes: each name, string and number stays as it was written. (JSON.parse and stringify would
// drop a name that is there twice, round a large number and draw an escaped character.)
export function prettyJson(text) {
  try {
    const value = JSON.parse(text);
    if (value == null || typeof value !== 'object') return null;
  } catch (e) {
    return null;
  }
  const tokens = text.match(/"(?:\\[^]|[^"\\])*"|[{}[\],:]|[^\s"{}[\],:]+/g) ?? [];
  let out = '';
  let depth = 0;
  const line = () => `\n${'  '.repeat(Math.min(depth, 12))}`;
  tokens.forEach((token, i) => {
    if (token === '{' || token === '[') {
      depth += 1;
      out += token + (/^[}\]]$/.test(tokens[i + 1]) ? '' : line());
    } else if (token === '}' || token === ']') {
      depth -= 1;
      out += (/^[{[]$/.test(tokens[i - 1]) ? '' : line()) + token;
    } else if (token === ',') out += `,${line()}`;
    else if (token === ':') out += ': ';
    else out += token;
  });
  return out;
}

// A long text in pieces of about `size`, cut after a line end where there is one: one native text view
// per piece, so a large item does not stall the page. Joined, the pieces are the text.
export function piecesOf(text, size = 2000) {
  const pieces = [];
  let rest = text;
  while (rest.length > size * 1.5) {
    let cut = rest.lastIndexOf('\n', size) + 1;
    if (cut < size / 2) {
      cut = size;
      // Not inside a surrogate pair.
      if (/[\ud800-\udbff]/.test(rest[cut - 1])) cut += 1;
    }
    pieces.push(rest.slice(0, cut));
    rest = rest.slice(cut);
  }
  if (rest) pieces.push(rest);
  return pieces;
}
