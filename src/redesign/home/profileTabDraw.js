// Draws the Profile tab icon of iOS (Option B, Max 2026-12-16): the profile look in a circle, and
// for the selected tab the same circle with a ring in the tab label colour around it. The system
// tab bar takes images, not views, so the look is drawn into a PNG (useProfileTabImages.js writes
// it to a file).
// Skia comes in as an argument: the app passes the Skia of @shopify/react-native-skia, the tests
// a Skia made from CanvasKit. Nothing here loads a native module.
//
// Geometry in points (the image is POINTS x POINTS, drawn at `scale` pixels per point):
//   the look: a circle of LOOK, centred, in both states, so it does not move when selected;
//   selected: a GAP of clear space around it, then a RING of RING_WIDTH, out to the image edge.
// 22 + 2 x (1 + 2) = 28.
export const POINTS = 28;
export const LOOK = 22;
export const GAP = 1;
export const RING_WIDTH = 2;

// Enum values of @shopify/react-native-skia (skia/types): not imported, so this file loads in tests
// without the native module.
const TEXT_ALIGN_CENTER = 2; // TextAlign.Center
const CLIP_INTERSECT = 1; // ClipOp.Intersect
const PAINT_STROKE = 1; // PaintStyle.Stroke

// The emoji fills the circle as on the profile screen (accounts/AccountUi.js ProfileIcon: 0.6).
export const EMOJI_SIZE = 0.6;

// spec: profileTabSpec (tabs.js): {kind: 'emoji', emoji, color} or {kind: 'photo'}.
// opts: scale (pixels per point), ring (colour) or null, photo (an SkImage, for kind 'photo'),
// fontProvider (only off the device: a typeface provider with an emoji font; on the device the
// system fonts draw the emoji).
// Returns the PNG as base64, or null when Skia cannot draw it (the caller keeps the letter).
export function drawProfileTab(Skia, spec, {scale = 3, ring = null, photo = null, fontProvider} = {}) {
  const px = Math.round(POINTS * scale);
  const surface = Skia.Surface.Make(px, px);
  if (!surface) return null;
  const canvas = surface.getCanvas();
  canvas.clear(Skia.Color('transparent'));
  const centre = px / 2;
  const lookRadius = (LOOK / 2) * scale;
  const lookRect = Skia.XYWHRect(centre - lookRadius, centre - lookRadius, lookRadius * 2, lookRadius * 2);

  if (spec.kind === 'photo') {
    if (!photo) return null;
    // The centre square of the photo, cut to the circle (the system does not round tab icons).
    const w = photo.width();
    const h = photo.height();
    const side = Math.min(w, h);
    const src = Skia.XYWHRect((w - side) / 2, (h - side) / 2, side, side);
    const paint = Skia.Paint();
    paint.setAntiAlias(true);
    canvas.save();
    canvas.clipRRect(Skia.RRectXY(lookRect, lookRadius, lookRadius), CLIP_INTERSECT, true);
    canvas.drawImageRect(photo, src, lookRect, paint);
    canvas.restore();
  } else {
    const fill = Skia.Paint();
    fill.setAntiAlias(true);
    fill.setColor(Skia.Color(spec.color));
    canvas.drawCircle(centre, centre, lookRadius, fill);
    // A paragraph, not a plain font: the system font collection falls back to the colour emoji
    // font (Apple Color Emoji, Noto Color Emoji) and shapes the emoji.
    const builder = fontProvider
      ? Skia.ParagraphBuilder.Make({textAlign: TEXT_ALIGN_CENTER}, fontProvider)
      : Skia.ParagraphBuilder.Make({textAlign: TEXT_ALIGN_CENTER});
    builder.pushStyle({fontSize: Math.round(LOOK * EMOJI_SIZE * scale), color: Skia.Color('black')});
    builder.addText(spec.emoji);
    const paragraph = builder.build();
    paragraph.layout(lookRadius * 2);
    paragraph.paint(canvas, centre - lookRadius, centre - paragraph.getHeight() / 2);
  }

  if (ring) {
    const stroke = Skia.Paint();
    stroke.setAntiAlias(true);
    stroke.setStyle(PAINT_STROKE);
    stroke.setStrokeWidth(RING_WIDTH * scale);
    stroke.setColor(Skia.Color(ring));
    canvas.drawCircle(centre, centre, (LOOK / 2 + GAP + RING_WIDTH / 2) * scale, stroke);
  }
  surface.flush();
  const image = surface.makeImageSnapshot();
  return image ? image.encodeToBase64() : null;
}
