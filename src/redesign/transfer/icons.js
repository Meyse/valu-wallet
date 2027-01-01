// The line icons of Send and Convert (the approved mockups): 24 x 24, stroke 1.5, one colour.
import React from 'react';
import {SvgXml} from 'react-native-svg';
import {useColors} from '../theme/theme';

const PATHS = {
  x: '<path d="M6 6l12 12M18 6L6 18"/>',
  back: '<path d="M14.5 6l-6 6 6 6"/>',
  down: '<path d="M12 5v14M5.5 12.5L12 19l6.5-6.5"/>',
  chev: '<path d="M9.5 6l6 6-6 6"/>',
  cd: '<path d="M7 10l5 5 5-5"/>',
  more: '<circle cx="6" cy="12" r="1" fill="currentColor"/><circle cx="12" cy="12" r="1" fill="currentColor"/><circle cx="18" cy="12" r="1" fill="currentColor"/>',
  scan: '<path d="M8 4H5.5A1.5 1.5 0 0 0 4 5.5V8M16 4h2.5A1.5 1.5 0 0 1 20 5.5V8M8 20H5.5A1.5 1.5 0 0 1 4 18.5V16M16 20h2.5a1.5 1.5 0 0 0 1.5-1.5V16M4 12h16"/>',
  info: '<circle cx="12" cy="12" r="8"/><path d="M12 11.5v4M12 8.5v.01"/>',
  warn: '<path d="M12 4.5l8.5 14.5h-17z"/><path d="M12 10v4M12 16.5v.01"/>',
  check: '<path d="M5.5 12.5l4.5 4.5 9-10"/>',
  clock: '<circle cx="12" cy="12" r="8"/><path d="M12 7.2V12h4"/>',
  wallet: '<path d="M4 8.5A2 2 0 0 1 6 6.5h11.5V9M4 8.5V17a1.5 1.5 0 0 0 1.5 1.5h13A1.5 1.5 0 0 0 20 17v-6.5A1.5 1.5 0 0 0 18.5 9H4.5M16 13.75h.01"/>',
  lock: '<rect x="6" y="11" width="12" height="8.5" rx="2"/><path d="M8.5 11V8.5a3.5 3.5 0 0 1 7 0V11"/>',
  person: '<circle cx="12" cy="8.5" r="3.5"/><path d="M5 19.5c.6-3.5 3.5-5.5 7-5.5s6.4 2 7 5.5"/>',
  copy: '<rect x="9" y="9" width="10.5" height="10.5" rx="2.5"/><path d="M15 9V7a2.5 2.5 0 0 0-2.5-2.5H7A2.5 2.5 0 0 0 4.5 7v5.5A2.5 2.5 0 0 0 7 15h2"/>',
  conv: '<path d="M6 8.5h12l-3-3M18 15.5H6l3 3"/>',
  up: '<path d="M12 19V5M6 11l6-6 6 6"/>',
  search: '<circle cx="11" cy="11" r="6"/><path d="M15.5 15.5L20 20"/>',
  del: '<path d="M9 5.5h10A1.5 1.5 0 0 1 20.5 7v10a1.5 1.5 0 0 1-1.5 1.5H9L3.5 12zM11.5 9.5l5 5M16.5 9.5l-5 5"/>',
  note: '<path d="M5 6.5h14M5 11h14M5 15.5h8"/>',
  net: '<circle cx="12" cy="12" r="8"/><path d="M4 12h16M12 4c2.5 2.5 3.5 5 3.5 8s-1 5.5-3.5 8c-2.5-2.5-3.5-5-3.5-8S9.5 6.5 12 4z"/>',
  fee: '<circle cx="12" cy="12" r="8"/><path d="M14.4 9.2c-.5-.6-1.4-.95-2.4-.95-1.1 0-2 .45-2 1.75 0 2.4 4.4 1.2 4.4 3.6 0 1.35-1.15 1.95-2.4 1.9-1-.03-1.9-.4-2.4-1.1M12 6.8v1.4M12 15.5v1.7"/>',
  swapv: '<path d="M8.5 5v13l-3-3M15.5 19V6l3 3"/>',
  form: '<path d="M5 7h8M17 7h2M5 12h2M11 12h8M5 17h8M17 17h2"/><circle cx="15" cy="7" r="1.8"/><circle cx="9" cy="12" r="1.8"/><circle cx="15" cy="17" r="1.8"/>',
  book: '<path d="M6.5 4.5h11v15h-11zM4.5 8h3M4.5 12h3M4.5 16h3"/><circle cx="12.5" cy="10.5" r="1.8"/><path d="M9.8 15.5c.4-1.5 1.4-2.2 2.7-2.2s2.3.7 2.7 2.2"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  flash: '<path d="M13 4l-7 9.5h5L10.5 20 18 10.5h-5z"/>',
  finger: '<path d="M10.667 20.267v-4.948c0-.544.107-1.066.303-1.551M21.333 20.267V16.87M13.037 11.45A5.9 5.9 0 0 1 16 10.667c2.431 0 4.483 1.419 5.125 3.36M13.867 21.334v-2.322M18.133 21.334v-5.49c0-1.092-.955-1.977-2.133-1.977s-2.133.885-2.133 1.977v.847M9.6 6.4H6.4v3.2M22.4 6.4h3.2v3.2M9.6 25.6H6.4v-3.2M22.4 25.6h3.2v-3.2"/>',
  // The face of Face ID, as on the unlock screen (faceIdSmall in components/Icon.js).
  face: '<path d="M4 8V6C4 4.9 4.9 4 6 4H8M16 4H18C19.1 4 20 4.9 20 6V8M20 16V18C20 19.1 19.1 20 18 20H16M8 20H6C4.9 20 4 19.1 4 18V16M9 9.5V10.5M15 9.5V10.5M12 9.5V13H11M9.5 15.5C10.9 16.6 13.1 16.6 14.5 15.5"/>',
};
const BOX = {finger: '4 4 24 24', face: '2 2 20 20'};
// The line stays as thick on the screen in a smaller box.
const STROKE = {face: 1.25};

// color: a token name.
export default function LineIcon({name, size = 24, color = 'text'}) {
  const colors = useColors();
  const xml = `<svg width="24" height="24" viewBox="${BOX[name] ?? '0 0 24 24'}" fill="none" stroke="${colors[color]}" stroke-width="${STROKE[name] ?? 1.5}" stroke-linecap="round" stroke-linejoin="round" xmlns="http://www.w3.org/2000/svg">${PATHS[name].replace(/currentColor/g, colors[color])}</svg>`;
  return <SvgXml xml={xml} width={size} height={size} />;
}
