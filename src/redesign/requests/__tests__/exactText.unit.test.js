// A text of a requester cannot hide or move anything on the page of an item.
import {exactParts, markedText, piecesOf, prettyJson, previewOf, textOfBytes, textRisk} from '../exactText';

const chr = c => String.fromCodePoint(c);

it.each([
  ['a direction mark', 0x202e], ['an isolate', 0x2066], ['a left-to-right mark', 0x200e], ['an Arabic letter mark', 0x61c],
  ['a zero-width space', 0x200b], ['a joiner in a word', 0x200d], ['a soft hyphen', 0xad], ['a byte order mark', 0xfeff],
  ['a null', 0], ['a backspace', 8], ['a lone carriage return', 13], ['a delete', 0x7f], ['a tag letter', 0xe0061],
  ['a line separator', 0x2028], ['a blank letter', 0x3164], ['a private letter', 0xe000], ['a variation selector', 0xfe01],
])('shows %s as a mark and asks for a look', (name, c) => {
  const text = `pay 1${chr(c)}00`;
  const parts = exactParts(text);
  expect(parts.map(p => p.mark)).toEqual([false, true, false]);
  expect(markedText(text)).toMatch(/^pay 1\[U\+[0-9A-F]{4,6}\]00$/);
  expect(textRisk(text)).toBe('hidden');
});

it('leaves usual text alone, in any language and with emoji', () => {
  for (const text of ['I agree.\nLine two\twith a tab', 'Prix : 10\u00a0€, ça va', 'שלום עולם', '你好，世界', 'ok 👍🏽 🎉', 'two\r\nlines']) {
    expect(exactParts(text).some(p => p.mark)).toBe(false);
    expect(textRisk(text)).toBeNull();
  }
});

const VS16 = chr(0xfe0f);
const ZWJ = chr(0x200d);
const tags = letters => Array.from(letters, l => chr(0xe0000 + l.charCodeAt(0))).join('') + chr(0xe007f);

it('a well-formed emoji has no hidden character', () => {
  for (const emoji of [
    `❤${VS16}`, `☝🏽`, `1${VS16}${chr(0x20e3)}`, '🇳🇱', `©${VS16}`, `🏴${tags('gbsct')}`,
    `👨${ZWJ}👩${ZWJ}👧${ZWJ}👦`, `👩🏽${ZWJ}💻`, `👩${ZWJ}❤${VS16}${ZWJ}💋${ZWJ}👨`, `🏳${VS16}${ZWJ}🌈`, `🤷🏿${ZWJ}♀${VS16}`, `🐻${ZWJ}❄${VS16}`, `🧑${ZWJ}🦰`, `🧑🏽${ZWJ}🦯${ZWJ}➡${VS16}`, `🫱🏻${ZWJ}🫲🏼`, `🧑🏻${ZWJ}🤝${ZWJ}🧑🏿`, `👁${VS16}${ZWJ}🗨${VS16}`, `⭐${VS16}`, `🌍${VS16}`,
  ]) {
    const text = `I agree ${emoji} ${emoji}${emoji}.`;
    expect(exactParts(text)).toEqual([{text, mark: false}]);
    expect(textRisk(text)).toBeNull();
    // Also where a long text is cut into pieces.
    for (let n = 1990; n < 2002; n++) expect(piecesOf('x'.repeat(n) + emoji + 'y'.repeat(2000)).map(markedText).join('')).toBe('x'.repeat(n) + emoji + 'y'.repeat(2000));
  }
});

it('a joiner, a style mark or a tag outside a well-formed emoji is marked', () => {
  for (const [a, b] of [['か', 'き'], ['→', '→'], [chr(0x1f130), chr(0x1f131)], ['👨', ''], ['👨', 'x'], ['👨', '🍎'], ['🍎', '💻'], ['🍄🏽', '🟫'], ['💻', '👩'], ['👨', '🌈'], ['', '👧'], [`👨${ZWJ}👩${ZWJ}👧${ZWJ}👦`, '👦'], ['🇳🇱', '👧']]) {
    expect(markedText(`${a}${ZWJ}${b}`)).toBe(`${a}[U+200D]${b}`);
    expect(textRisk(`I agree ${a}${ZWJ}${b}`)).toBe('hidden');
  }
  expect(markedText(`👨${ZWJ}${ZWJ}👧`)).toBe('👨[U+200D][U+200D]👧');
  expect(markedText(`a${VS16} 1${VS16}0 ❤${VS16}${VS16}`)).toBe(`a[U+FE0F] 1[U+FE0F]0 ❤${VS16}[U+FE0F]`);
  expect(markedText(`😀${VS16} か${VS16}`)).toBe('😀[U+FE0F] か[U+FE0F]');
  expect(markedText(`❤${chr(0xfe0e)}`)).toBe('❤[U+FE0E]');
  // Tag letters can spell any text.
  expect(markedText(`🏴${tags('pay')}`)).toBe('🏴[U+E0070][U+E0061][U+E0079][U+E007F]');
  expect(textRisk(`🏴${tags('gbeng').slice(0, -2)}`)).toBe('hidden');
});

it('marks text that is pushed out of sight, long or empty', () => {
  expect(textRisk(`I agree${'\n'.repeat(40)}to pay`)).toBe('gaps');
  expect(textRisk(`I agree${'\n\u3000'.repeat(40)}to pay`)).toBe('gaps');
  expect(textRisk(`I agree${' '.repeat(200)}to pay`)).toBe('gaps');
  expect(textRisk('word '.repeat(400))).toBe('long');
  expect(textRisk(' \n ')).toBe('empty');
});

it('previews one line and says when there is more', () => {
  expect(previewOf('a\nb')).toBe('a b');
  expect(previewOf(`${'x'.repeat(90)}`)).toBe(`${'x'.repeat(80)}…`);
  expect(previewOf(`a${chr(0x202e)}b`)).toBe('a[U+202E]b');
});

it('reads bytes as text only when they are plain text', () => {
  expect(textOfBytes(Buffer.from('héllo'))).toBe('héllo');
  expect(textOfBytes(Buffer.from([0xff, 0x41]))).toBeNull();
  expect(textOfBytes(Buffer.from([0x41, 0x00]))).toBeNull();
  expect(textOfBytes(Buffer.alloc(0))).toBeNull();
});

it('breaks JSON into lines and changes nothing but the space between its parts', () => {
  const raw = '{"pay":1,"pay":12345678901234567890,"a":[],"s":"x \\u202e { , \\" y","l":[1.10,{"b":null}]}';
  const pretty = prettyJson(raw);
  expect(pretty.split('\n')).toHaveLength(12);
  for (const exact of ['"pay": 1,', '"pay": 12345678901234567890', '"x \\u202e { , \\" y"', '1.10', '"a": []']) expect(pretty).toContain(exact);
  // Without the added space it is the same text.
  expect(pretty.replace(/\n */g, '').replace(/": /g, '":')).toBe(raw);
  expect(prettyJson('12')).toBeNull();
  expect(prettyJson('{no')).toBeNull();
});

it('cuts a long text into pieces that join to the same text', () => {
  for (const text of ['👍'.repeat(5000), 'line of text\n'.repeat(900), 'ab'.repeat(6000), 'short', '']) expect(piecesOf(text).join('')).toBe(text);
});
