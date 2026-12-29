// Text from a requester, shown so that nothing in it is hidden or moved. No React.
// A sender can put characters in a text that show nothing or change the order of what is around them
// (control characters, direction marks, zero-width characters, tags), or push the end of a text out of
// sight with empty lines. Each such character is shown as a mark, for example "[U+202E]", and the
// character itself is not drawn, so it has no effect on the text on the screen.

// Shows nothing, or moves text. The joiner, the emoji style mark and the tag letters are part of a picture
// inside a well-formed emoji (emojiEnd below), and only there they are no hidden characters.
// Not here: a tab and a line feed (drawn as they are).
const HIDDEN = [
  [0x00, 0x08], [0x0b, 0x1f], [0x7f, 0x9f], [0xad, 0xad], [0x34f, 0x34f], [0x61c, 0x61c], [0x115f, 0x1160],
  [0x17b4, 0x17b5], [0x180b, 0x180f], [0x200b, 0x200f], [0x2028, 0x202e], [0x2060, 0x206f], [0x2800, 0x2800], [0x3164, 0x3164],
  [0xd800, 0xf8ff], [0xfdd0, 0xfdef], [0xfe00, 0xfe0f], [0xfeff, 0xfeff], [0xffa0, 0xffa0], [0xfff0, 0xffff], [0x13430, 0x1345f], [0x1bca0, 0x1bca3], [0x1d173, 0x1d17a], [0xe0000, 0x10ffff],
];
const within = (list, c) => list.some(([from, to]) => c >= from && c <= to);
const markOf = c => `[U+${c.toString(16).toUpperCase().padStart(4, '0')}]`;

// ---- Emoji ------------------------------------------------------------------------------------------
// The emoji characters of Unicode 17, without the digits, "#", "*" and the flag letters. A list, because
// not every JavaScript engine of the app knows \p{Emoji}. A newer emoji with a joiner is opened first.
const EMOJI = (
  'a9 ae 203c 2049 2122 2139 2194-2199 21a9-21aa 231a-231b 2328 23cf 23e9-23f3 23f8-23fa 24c2 25aa-25ab 25b6 25c0 25fb-25fe 2600-2604 260e 2611 2614-2615 ' +
  '2618 261d 2620 2622-2623 2626 262a 262e-262f 2638-263a 2640 2642 2648-2653 265f-2660 2663 2665-2666 2668 267b 267e-267f 2692-2697 2699 269b-269c ' +
  '26a0-26a1 26a7 26aa-26ab 26b0-26b1 26bd-26be 26c4-26c5 26c8 26ce-26cf 26d1 26d3-26d4 26e9-26ea 26f0-26f5 26f7-26fa 26fd 2702 2705 2708-270d 270f 2712 ' +
  '2714 2716 271d 2721 2728 2733-2734 2744 2747 274c 274e 2753-2755 2757 2763-2764 2795-2797 27a1 27b0 27bf 2934-2935 2b05-2b07 2b1b-2b1c 2b50 2b55 3030 ' +
  '303d 3297 3299 1f004 1f0cf 1f170-1f171 1f17e-1f17f 1f18e 1f191-1f19a 1f201-1f202 1f21a 1f22f 1f232-1f23a 1f250-1f251 1f300-1f321 1f324-1f393 ' +
  '1f396-1f397 1f399-1f39b 1f39e-1f3f0 1f3f3-1f3f5 1f3f7-1f4fd 1f4ff-1f53d 1f549-1f54e 1f550-1f567 1f56f-1f570 1f573-1f57a 1f587 1f58a-1f58d 1f590 ' +
  '1f595-1f596 1f5a4-1f5a5 1f5a8 1f5b1-1f5b2 1f5bc 1f5c2-1f5c4 1f5d1-1f5d3 1f5dc-1f5de 1f5e1 1f5e3 1f5e8 1f5ef 1f5f3 1f5fa-1f64f 1f680-1f6c5 1f6cb-1f6d2 ' +
  '1f6d5-1f6d8 1f6dc-1f6e5 1f6e9 1f6eb-1f6ec 1f6f0 1f6f3-1f6fc 1f7e0-1f7eb 1f7f0 1f90c-1f93a 1f93c-1f945 1f947-1f9ff 1fa70-1fa7c 1fa80-1fa8a 1fa8e-1fac6 ' +
  '1fac8 1facd-1fadc 1fadf-1faea 1faef-1faf8 '
).trim().split(' ').map(r => r.split('-').map(h => parseInt(h, 16))).map(([from, to = from]) => [from, to]);
const JOINER = 0x200d;
const EMOJI_STYLE = 0xfe0f;
const KEYCAP = 0x20e3;
const isSkinTone = c => c >= 0x1f3fb && c <= 0x1f3ff;
// What stands behind a joiner in the emoji of Unicode: people, their work, hair and direction, hearts, ...
const JOINED = new Set([
  0x2194, 0x2195, 0x2640, 0x2642, 0x2695, 0x2696, 0x26a7, 0x2708, 0x2620, 0x2744, 0x2764, 0x27a1, 0x2b1b,
  0x1f308, 0x1f32b, 0x1f33e, 0x1f373, 0x1f37c, 0x1f384, 0x1f393, 0x1f3a4, 0x1f3a8, 0x1f3eb, 0x1f3ed, 0x1f466, 0x1f467, 0x1f468, 0x1f469,
  0x1f48b, 0x1f4a5, 0x1f4a8, 0x1f4ab, 0x1f4bb, 0x1f4bc, 0x1f525, 0x1f527, 0x1f52c, 0x1f5e8, 0x1f680, 0x1f692, 0x1f7e9, 0x1f7eb,
  0x1f91d, 0x1f9af, 0x1f9b0, 0x1f9b1, 0x1f9b2, 0x1f9b3, 0x1f9ba, 0x1f9bc, 0x1f9bd, 0x1f9d1, 0x1f9d2, 0x1fa79,
]);
// No emoji of Unicode has more.
const MAX_JOINERS = 3;
// The three flags that are spelled with tag letters: England, Scotland, Wales. Tags can hold any text, so no other.
const BLACK_FLAG = 0x1f3f4;
const TAG_FLAGS = ['gbeng', 'gbsct', 'gbwls'].map(name => [...Array.from(name, l => 0xe0000 + l.charCodeAt(0)), 0xe007f]);

// The place after the well-formed emoji that starts at i, or i when there is none.
function emojiEnd(code, i) {
  const c = code(i);
  // "1", "#" or "*" as a key.
  if ((c >= 0x30 && c <= 0x39) || c === 0x23 || c === 0x2a) return code(i + 1) === EMOJI_STYLE && code(i + 2) === KEYCAP ? i + 3 : i;
  if (c < 0xa9 || !within(EMOJI, c)) return i;
  if (c === BLACK_FLAG) {
    const tags = TAG_FLAGS.find(letters => letters.every((l, n) => code(i + 1 + n) === l));
    if (tags) return i + 1 + tags.length;
  }
  const one = at => at + (code(at + 1) === EMOJI_STYLE || isSkinTone(code(at + 1)) ? 2 : 1);
  let end = one(i);
  for (let n = 0; n < MAX_JOINERS && code(end) === JOINER && JOINED.has(code(end + 1)); n++) end = one(end + 1);
  return end;
}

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
    const end = emojiEnd(code, i);
    if (end > i) {
      add(chars.slice(i, end).join(''), false);
      i = end - 1;
      continue;
    }
    // A line end of Windows is a line end.
    if (c === 0x0d && code(i + 1) === 0x0a) continue;
    if (within(HIDDEN, c)) add(markOf(c), true);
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

// Continues an emoji: a joiner, the style mark, a key, a skin tone, a tag letter.
const IN_EMOJI = /^(?:[\u200d\ufe0f\u20e3]|\ud83c[\udffb-\udfff]|\udb40[\udc00-\udc7f])/;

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
      // Not inside an emoji either: its joiner would stand alone. (A row of joiners is no emoji: cut there.)
      for (let n = 0; n < 12 && (rest[cut - 1] === '\u200d' || IN_EMOJI.test(rest.slice(cut, cut + 2))); n++) cut += rest.codePointAt(cut) > 0xffff ? 2 : 1;
    }
    pieces.push(rest.slice(0, cut));
    rest = rest.slice(cut);
  }
  if (rest) pieces.push(rest);
  return pieces;
}
