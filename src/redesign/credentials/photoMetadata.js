// Location data in a JPEG photo: an EXIF block (APP1 "Exif") whose first image directory points to a
// GPS directory with at least one entry. The share sheet says so in the photo's row; the photo is
// signed, so the wallet cannot remove it. Small and bounded: any read past the end or any unexpected
// byte means "no location data found" (the sheet then shows no line).
const MAX_SEGMENTS = 64;
const MAX_ENTRIES = 512;
const GPS_POINTER_TAG = 0x8825;

const tiffHasGps = t => {
  const order = t.toString('latin1', 0, 2);
  if (order !== 'II' && order !== 'MM') return false;
  const u16 = o => (order === 'II' ? t.readUInt16LE(o) : t.readUInt16BE(o));
  const u32 = o => (order === 'II' ? t.readUInt32LE(o) : t.readUInt32BE(o));
  if (u16(2) !== 42) return false;
  const ifd0 = u32(4);
  const count = Math.min(u16(ifd0), MAX_ENTRIES);
  for (let i = 0; i < count; i++) {
    const entry = ifd0 + 2 + 12 * i;
    if (u16(entry) === GPS_POINTER_TAG) {
      // The GPS directory must hold its entries in full: a cut-off directory is not counted.
      const gps = u32(entry + 8);
      const entries = u16(gps);
      return entries > 0 && gps + 2 + 12 * entries <= t.length;
    }
  }
  return false;
};

export function jpegHasLocationData(bytes) {
  try {
    if (!bytes) return false;
    const b = Buffer.from(bytes);
    if (b.length < 4 || b[0] !== 0xff || b[1] !== 0xd8) return false;
    let at = 2;
    for (let n = 0; n < MAX_SEGMENTS && at + 4 <= b.length; n++) {
      if (b[at] !== 0xff) return false;
      const marker = b[at + 1];
      // Start of the image data or its end: no more metadata segments.
      if (marker === 0xda || marker === 0xd9) return false;
      const length = b.readUInt16BE(at + 2);
      if (length < 2 || at + 2 + length > b.length) return false;
      if (marker === 0xe1 && length >= 8 && b.toString('latin1', at + 4, at + 10) === 'Exif\0\0') {
        if (tiffHasGps(b.subarray(at + 10, at + 2 + length))) return true;
      }
      at += 2 + length;
    }
    return false;
  } catch (e) {
    return false;
  }
}
