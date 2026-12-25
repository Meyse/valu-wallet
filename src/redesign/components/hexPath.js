// The Figma "Hex" node (2185:39963), a pointy-top hexagon with rounded corners, in a 293 x 326 box:
// the Welcome to Valu Wallet card and the Valu ID picture on Home (credentials/ValuIdHex.js).
export const HEX_W = 293;
export const HEX_H = 326;
export const HEX_PATH =
  'M119.011 10.5005C129.025 4.7486 134.033 1.8727 139.356 0.747C144.066 -0.249 148.934 -0.249 153.644 0.747C158.967 1.8727 163.975 4.7486 173.989 10.5005L265.511 63.0672C275.525 68.8191 280.533 71.695 284.174 75.7185C287.396 79.2785 289.83 83.4725 291.318 88.028C293 93.178 293 98.93 293 110.433V215.567C293 227.07 293 232.822 291.318 237.972C289.83 242.527 287.396 246.721 284.174 250.281C280.533 254.305 275.525 257.181 265.511 262.933L173.989 315.5C163.975 321.251 158.967 324.127 153.644 325.253C148.934 326.249 144.066 326.249 139.356 325.253C134.033 324.127 129.025 321.251 119.011 315.5L27.4891 262.933C17.4747 257.181 12.4675 254.305 8.8259 250.281C5.6038 246.721 3.1698 242.527 1.6818 237.972C0 232.822 0 227.07 0 215.567V110.433C0 98.93 0 93.178 1.6818 88.028C3.1698 83.4725 5.6038 79.2785 8.8259 75.7185C12.4675 71.695 17.4747 68.8191 27.4891 63.0672L119.011 10.5005Z';

// The same hexagon in a taller box (large text: Welcome to Valu Wallet keeps its frame and the card
// grows taller than the Figma box). The slanted edges keep the Figma angle (the top and bottom parts
// are width x 0.2887 high, as 84.6 of 293); only the straight sides get longer. Corners rounded by
// `r` (Figma: about 18). Exactly the Figma proportions give HEX_PATH's shape.
export const HEX_SLANT = 0.2887;
export const hexPathSized = (w, h, r = 18) => {
  const slant = w * HEX_SLANT;
  const height = Math.max(h, slant * 2 + r * 2);
  const pts = [
    [w / 2, 0],
    [w, slant],
    [w, height - slant],
    [w / 2, height],
    [0, height - slant],
    [0, slant],
  ];
  const toward = (a, b, d) => {
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    return [a[0] + ((b[0] - a[0]) * d) / len, a[1] + ((b[1] - a[1]) * d) / len];
  };
  const f = n => Math.round(n * 100) / 100;
  let d = '';
  pts.forEach((p, i) => {
    const prev = pts[(i + pts.length - 1) % pts.length];
    const next = pts[(i + 1) % pts.length];
    const a = toward(p, prev, r);
    const b = toward(p, next, r);
    d += `${i === 0 ? 'M' : 'L'}${f(a[0])} ${f(a[1])}Q${f(p[0])} ${f(p[1])} ${f(b[0])} ${f(b[1])}`;
  });
  return `${d}Z`;
};

// Welcome to Valu Wallet with large text: the frame is as wide as the column allows (at most
// HEX_WIDE_MAX of the Figma width) and grows taller around the card.
const HEX_WIDE_MAX = 1.15;
// The room above and below the card inside the pointed ends, as a share of the slanted part.
const HEX_END_ROOM = 0.65;

// The frame of the large-text hexagon: as wide as the column allows, and tall enough that the card
// (cardHeight) sits inside, between the pointed ends. Never smaller than the Figma proportions.
// errorRoom: the card ends with its widest line (the error text, the card's maxWidth of width - 64).
// The lower slanted sides are width * r / slant apart at the distance r from the bottom point, so r
// is chosen for that line plus the 4 pt stroke and 12 of space on each side (r = slant * (width - 32)
// / width); the top keeps the normal room. padTop / padBottom are the rooms to put around the card
// (0 when not errorRoom: the card is then centred with the same room at both ends).
export const HEX_ERROR_SIDE = 16;
export const hexFrameFor = ({column, cardHeight, errorRoom = false}) => {
  const width = Math.max(HEX_W * 0.8, Math.min(column || HEX_W, HEX_W * HEX_WIDE_MAX));
  const base = (width * HEX_H) / HEX_W;
  const slant = width * HEX_SLANT;
  if (!errorRoom) {
    const height = Math.max(base, (cardHeight || 0) + slant * HEX_END_ROOM * 2);
    return {width: Math.round(width), height: Math.round(height), padTop: 0, padBottom: 0};
  }
  const padTop = Math.round(slant * HEX_END_ROOM);
  const padBottom = Math.max(padTop, Math.ceil(HEX_SLANT * (width - 2 * HEX_ERROR_SIDE)));
  const height = Math.max(Math.round(base), Math.ceil(cardHeight || 0) + padTop + padBottom);
  return {width: Math.round(width), height, padTop, padBottom};
};
