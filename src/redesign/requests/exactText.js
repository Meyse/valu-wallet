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
// Unicode 17. Lists, because not every JavaScript engine of the app knows these properties. An emoji that is
// newer than the lists is opened first.
const rangesOf = text => text.trim().split(' ').map(r => r.split('-').map(h => parseInt(h, 16))).map(([from, to = from]) => [from, to]);
const JOINER = 0x200d;
const EMOJI_STYLE = 0xfe0f;
const KEYCAP = 0x20e3;
const isSkinTone = c => c >= 0x1f3fb && c <= 0x1f3ff;
// The characters that have a style mark in Unicode (emoji-variation-sequences.txt).
const STYLED = rangesOf(
  'a9 ae 203c 2049 2122 2139 2194-2199 21a9-21aa 231a-231b 2328 23cf 23e9-23f3 23f8-23fa 24c2 25aa-25ab 25b6 25c0 25fb-25fe 2600-2604 260e 2611 2614-2615 ' +
  '2618 261d 2620 2622-2623 2626 262a 262e-262f 2638-263a 2640 2642 2648-2653 265f-2660 2663 2665-2666 2668 267b 267e-267f 2692-2697 2699 269b-269c ' +
  '26a0-26a1 26a7 26aa-26ab 26b0-26b1 26bd-26be 26c4-26c5 26c8 26ce-26cf 26d1 26d3-26d4 26e9-26ea 26f0-26f5 26f7-26fa 26fd 2702 2705 2708-270d 270f 2712 ' +
  '2714 2716 271d 2721 2728 2733-2734 2744 2747 274c 274e 2753-2755 2757 2763-2764 2795-2797 27a1 27b0 27bf 2934-2935 2b05-2b07 2b1b-2b1c 2b50 2b55 3030 ' +
  '303d 3297 3299 1f004 1f170-1f171 1f17e-1f17f 1f202 1f21a 1f22f 1f237 1f30d-1f30f 1f315 1f31c 1f321 1f324-1f32c 1f336 1f378 1f37d 1f393 1f396-1f397 ' +
  '1f399-1f39b 1f39e-1f39f 1f3a7 1f3ac-1f3ae 1f3c2 1f3c4 1f3c6 1f3ca-1f3ce 1f3d4-1f3e0 1f3ed 1f3f3 1f3f5 1f3f7 1f408 1f415 1f41f 1f426 1f43f 1f441-1f442 ' +
  '1f446-1f449 1f44d-1f44e 1f453 1f46a 1f47d 1f4a3 1f4b0 1f4b3 1f4bb 1f4bf 1f4cb 1f4da 1f4df 1f4e4-1f4e6 1f4ea-1f4ed 1f4f7 1f4f9-1f4fb 1f4fd 1f508 1f50d ' +
  '1f512-1f513 1f549-1f54a 1f550-1f567 1f56f-1f570 1f573-1f579 1f587 1f58a-1f58d 1f590 1f5a5 1f5a8 1f5b1-1f5b2 1f5bc 1f5c2-1f5c4 1f5d1-1f5d3 1f5dc-1f5de ' +
  '1f5e1 1f5e3 1f5e8 1f5ef 1f5f3 1f5fa 1f610 1f687 1f68d 1f691 1f694 1f698 1f6ad 1f6b2 1f6b9-1f6ba 1f6bc 1f6cb 1f6cd-1f6cf 1f6e0-1f6e5 1f6e9 1f6f0 1f6f3 ',
);
// The ones that take a skin tone.
const TONED = rangesOf(
  '261d 26f9 270a-270d 1f385 1f3c2-1f3c4 1f3c7 1f3ca-1f3cc 1f442-1f443 1f446-1f450 1f466-1f478 1f47c 1f481-1f483 1f485-1f487 1f48f 1f491 1f4aa ' +
  '1f574-1f575 1f57a 1f590 1f595-1f596 1f645-1f647 1f64b-1f64f 1f6a3 1f6b4-1f6b6 1f6c0 1f6cc 1f90c 1f90f 1f918-1f91f 1f926 1f930-1f939 1f93c-1f93e 1f977 ' +
  '1f9b5-1f9b6 1f9b8-1f9b9 1f9bb 1f9cd-1f9cf 1f9d1-1f9dd 1fac3-1fac5 1faf0-1faf8 ',
);
// Every emoji of Unicode that is joined from others, without style marks and skin tones: what it starts with, then
// what follows ("+": one more joiner).
const JOINED = new Set(
  [
    '26d3 | 1f4a5',
    '26f9 1f3c3 1f3c4 1f3ca 1f3cb 1f3cc 1f46e 1f46f 1f470 1f471 1f473 1f477 1f481 1f482 1f486 1f487 1f575 1f645 1f646 1f647 1f64b 1f64d 1f64e | 2640 2642',
    '1f6a3 1f6b4 1f6b5 1f6b6 1f926 1f935 1f937 1f938 1f939 1f93c 1f93d 1f93e 1f9b8 1f9b9 1f9cd 1f9ce 1f9cf 1f9d4 1f9d6 1f9d7 1f9d8 1f9d9 1f9da | 2640 2642',
    '1f9db 1f9dc 1f9dd 1f9de 1f9df | 2640 2642',
    '2764 1f426 | 1f525',
    '2764 | 1fa79',
    '1f344 | 1f7eb',
    '1f34b | 1f7e9',
    '1f3c3 1f6b6 1f9ce | 27a1 2640+27a1 2642+27a1',
    '1f3f3 | 26a7 1f308',
    '1f3f4 | 2620',
    '1f408 1f426 | 2b1b',
    '1f415 | 1f9ba',
    '1f43b | 2744',
    '1f441 | 1f5e8',
    '1f468 1f469 1f9d1 | 2695 2696 2708 1f33e 1f373 1f37c 1f393 1f3a4 1f3a8 1f3eb 1f3ed 1f4bb 1f4bc 1f527 1f52c 1f680 1f692 1f9af 1f9b0 1f9b1 1f9b2 1f9b3 1f9bc 1f9bd',
    '1f468 1f469 1f9d1 | 1f9af+27a1 1f9bc+27a1 1f9bd+27a1',
    '1f468 1f469 | 1f466 1f467 1f466+1f466 1f467+1f466 1f467+1f467 1f469+1f466 1f469+1f467 2764+1f468 1f469+1f466+1f466 1f469+1f467+1f466 1f469+1f467+1f467',
    '1f468 1f469 | 2764+1f48b+1f468 1f91d+1f468',
    '1f62e | 1f4a8',
    '1f635 | 1f4ab',
    '1f636 | 1f32b',
    '1f642 | 2194 2195',
    '1f9d1 | 1f384 1f9d2 1fa70 1f9d2+1f9d2 1f9d1+1f9d2 2764+1f9d1 1f9d1+1f9d2+1f9d2 2764+1f48b+1f9d1 1f430+1f9d1 1f91d+1f9d1 1faef+1f9d1',
    '1faf1 | 1faf2',
    '1f468 | 1f468+1f466 1f468+1f467 1f468+1f466+1f466 1f468+1f467+1f466 1f468+1f467+1f467 1f430+1f468 1faef+1f468',
    '1f469 | 2764+1f469 2764+1f48b+1f469 1f430+1f469 1f91d+1f469 1faef+1f469',
  ].flatMap(line => {
    const [heads, tails] = line.split(' | ').map(side => side.split(' '));
    return heads.flatMap(head => tails.map(tail => `${head}+${tail}`));
  }),
);
// No emoji of Unicode has more parts.
const MAX_PARTS = 4;
// The three flags that are spelled with tag letters: England, Scotland, Wales. Tags can hold any text, so no other.
const BLACK_FLAG = 0x1f3f4;
const TAG_FLAGS = ['gbeng', 'gbsct', 'gbwls'].map(name => [...Array.from(name, l => 0xe0000 + l.charCodeAt(0)), 0xe007f]);

// The place after the well-formed emoji that starts at i, or i when nothing in it needs a pass.
function emojiEnd(code, i) {
  const c = code(i);
  // "1", "#" or "*" as a key.
  if ((c >= 0x30 && c <= 0x39) || c === 0x23 || c === 0x2a) return code(i + 1) === EMOJI_STYLE && code(i + 2) === KEYCAP ? i + 3 : i;
  if (c < 0xa9) return i;
  if (c === BLACK_FLAG) {
    const tags = TAG_FLAGS.find(letters => letters.every((l, n) => code(i + 1 + n) === l));
    if (tags) return i + 1 + tags.length;
  }
  const partEnd = at => at + ((code(at + 1) === EMOJI_STYLE && within(STYLED, code(at))) || (isSkinTone(code(at + 1)) && within(TONED, code(at))) ? 2 : 1);
  let at = partEnd(i);
  // Alone: only the style mark needs a pass.
  let end = at > i + 1 ? at : i;
  let name = c.toString(16);
  for (let n = 1; n < MAX_PARTS && code(at) === JOINER && code(at + 1) > 0; n++) {
    name += `+${code(at + 1).toString(16)}`;
    at = partEnd(at + 1);
    // The longest one that Unicode has.
    if (JOINED.has(name)) end = at;
  }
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
