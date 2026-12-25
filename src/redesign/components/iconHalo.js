// The light set's start and lock screen background (Max, 2026-12-25, "Light behind the icon"): a
// blue light behind the logo tile, with one soft white ring leaving it every 3.5 s. Sizes are in the
// 402 wide artboard; cy is the centre of the tile. The light ends above the title.
import {BlendMode, Skia, TileMode} from '@shopify/react-native-skia';

const LOOP = 7;
const TAU = Math.PI * 2;
const SKY = [127, 221, 247];
const CYAN = [23, 201, 234];
const AZURE = [22, 169, 228];
const FADE_FROM = -42; // from cy
const FADE_TO = 103;

const rgba = (c, a) => {
  'worklet';
  return Float32Array.of(c[0] / 255, c[1] / 255, c[2] / 255, a);
};

// The two rings at time t: radius, half width and strength. Each starts and ends at strength 0.
export const ringsAt = t => {
  'worklet';
  return [0, 0.5].map(q => {
    const p = (t / LOOP + q) % 1;
    return {r: 60 + 330 * p, w: 46 + 40 * p, a: 0.55 * Math.sin(Math.PI * p)};
  });
};

export const drawIconHalo = (canvas, t, cy, alpha, width) => {
  'worklet';
  if (alpha <= 0.001) return;
  const cx = width / 2;
  const outer = Skia.Paint();
  outer.setAlphaf(alpha);
  canvas.saveLayer(outer);

  const light = (y, rx, ry, c, a) => {
    const p = Skia.Paint();
    p.setShader(Skia.Shader.MakeRadialGradient({x: 0, y: 0}, 1, [rgba(c, a), rgba(c, 0)], null, TileMode.Clamp));
    canvas.save();
    canvas.translate(cx, y);
    canvas.scale(rx, ry);
    canvas.drawCircle(0, 0, 1, p);
    canvas.restore();
  };
  light(cy - 40, 330, 400, SKY, 0.75);
  light(cy - 20, 250, 280, CYAN, 0.75);
  light(cy, 170, 170, AZURE, 0.675 + 0.125 * Math.sin((TAU * t) / LOOP - 1.2));

  for (const ring of ringsAt(t)) {
    const end = ring.r + ring.w;
    const p = Skia.Paint();
    p.setBlendMode(BlendMode.SrcATop);
    p.setShader(
      Skia.Shader.MakeRadialGradient(
        {x: cx, y: cy},
        end,
        [rgba([255, 255, 255], 0), rgba([255, 255, 255], ring.a), rgba([255, 255, 255], 0)],
        [Math.max(0, ring.r - ring.w) / end, ring.r / end, 1],
        TileMode.Clamp,
      ),
    );
    canvas.drawPaint(p);
  }

  const fade = Skia.Paint();
  fade.setBlendMode(BlendMode.DstIn);
  fade.setShader(
    Skia.Shader.MakeLinearGradient(
      {x: 0, y: cy + FADE_FROM},
      {x: 0, y: cy + FADE_TO},
      // Eased at both ends: no visible line above the title.
      [1, 0.85, 0.5, 0.15, 0].map(v => Float32Array.of(0, 0, 0, v)),
      null,
      TileMode.Clamp,
    ),
  );
  canvas.drawPaint(fade);
  canvas.restore();
};
