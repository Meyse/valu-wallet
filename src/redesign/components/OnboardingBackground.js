// The ONE shared onboarding background (DESIGN.md, Onboarding background).
// Mounted once behind the onboarding navigator, so it never slides, cuts or restarts with a screen.
// Colour and the slow drift are a function of wall-clock time (180 s cycle through the 02, 06, 09,
// 04 colour sets). Each screen has a scene from Paper (where the glow sits and how strong it is).
// On a screen change the glow morphs from scene A to scene B on the UI thread:
// - every colour field has its own critically damped spring; the fields on the leading side are
//   stiffer, so the glow flows to its new place instead of moving as one block;
// - the hex overlay follows more slowly (parallax);
// - the soft edge stretches with the speed and is back to the Paper shape at rest;
// - a new target during a move keeps the current speed (Back, two fast taps: no jump).
// Reduce Motion: no drift, and a screen change dissolves from the old place to the new one.
// The colours are the blues of the Valu icon in both sets (Max, 2026-12-25). On the start and lock
// screens (scene.halo) a light behind the logo tile takes the place of the glow; the two cross-fade
// on a screen change.
// Drawn with Skia: one SkPicture per frame, built on the UI thread.
import React, {useEffect, useState} from 'react';
import {StyleSheet, useWindowDimensions} from 'react-native';
import {
  BlendMode,
  BlurStyle,
  Canvas,
  Picture,
  Skia,
  TileMode,
  createPicture,
} from '@shopify/react-native-skia';
import {
  Easing,
  useDerivedValue,
  useFrameCallback,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import {SCENES, nextMotion, initialMotion} from './gradientMorph';
import {ARTBOARD} from '../theme/tokens';
import {useScheme} from '../theme/theme';
import {CYCLE, FIELDS, SETS, frameAt} from './gradientMotion';
import {HALO_DARK, HALO_LIGHT, drawIconHalo} from './iconHalo';
import {HEX_PATH} from './gradientData';
import {useReduceMotion} from './stackMotion';

const BOX_W = 614;
const BOX_H = 699;
const ROTATE_DEG = -21.57;
const GLOW_OPACITY = 0.91;
// Mask from the mockup: ellipse 263 x 305, flat to 60 %, fading to 0 at 110 %.
const MASK_STOPS = [0, 0.6, 0.66, 0.73, 0.81, 0.88, 0.95, 1.03, 1.1].map(v => v / 1.1);
const MASK_ALPHA = [1, 1, 0.97, 0.87, 0.68, 0.44, 0.22, 0.08, 0];

// Turns a screen-space vertical offset into the rotated glow box.
const SIN_R = Math.sin((ROTATE_DEG * Math.PI) / 180);
const COS_R = Math.cos((ROTATE_DEG * Math.PI) / 180);

const col = (rgb, a) => {
  'worklet';
  return Float32Array.of(rgb[0] / 255, rgb[1] / 255, rgb[2] / 255, a);
};

// hexInGlow (the "Get your HumanPass" sheet): the hexagon is drawn inside the glow layer, under the
// soft edge, so it can only lighten where the glow is. The default draws it after the glow, over
// whatever the canvas holds. The canvas is transparent, and Overlay over a transparent pixel is the
// plain source (white at 50 %), so where the blurred hexagon (sigma 50) reaches past the glow's soft
// edge it left a grey cloud (#6F8582 on the sheet's #292929). The dark set always draws it inside;
// on the light page the cloud is white and does not show.
export default function OnboardingBackground({scene, opacity, iconY, debugSpeed = 1, hexInGlow = false}) {
  const {width, height} = useWindowDimensions();
  const light = useScheme() === 'light';
  const haloSet = light ? HALO_LIGHT : HALO_DARK;
  const sets = light ? SETS.light : SETS.dark;
  const hexInside = hexInGlow || !light;
  // The live system setting (also a change while the app runs), not Reanimated's useReducedMotion
  // (the value from app start). A shared value, so the frame callback and the picture, which run on
  // the UI thread, read the current value.
  const reduceOn = useReduceMotion();
  const reduceShared = useSharedValue(reduceOn);
  useEffect(() => {
    reduceShared.value = reduceOn;
  }, [reduceOn, reduceShared]);
  const scale = width / ARTBOARD.width;

  // Wall-clock seconds, so a remount never restarts the colour cycle.
  const time = useSharedValue((Date.now() / 1000) % CYCLE);
  // The start scene is read once, in the first render (a lazy state): a shared value read in a later
  // render warns ("Reading from `value` during component render", Reanimated 4).
  const [firstMotion] = useState(() => initialMotion(scene ? scene.value : SCENES.hero));
  const motion = useSharedValue(firstMotion);

  useFrameCallback(frame => {
    'worklet';
    const dt = Math.min(0.05, Math.max(0, (frame.timeSincePreviousFrame ?? 16) / 1000));
    const reduceMotion = reduceShared.value;
    if (!reduceMotion) time.value = time.value + dt * debugSpeed;
    motion.value = nextMotion(motion.value, scene ? scene.value : SCENES.hero, dt, reduceMotion);
  });

  const hexPath = Skia.Path.MakeFromSVGString(HEX_PATH);

  const picture = useDerivedValue(() => {
    const f = frameAt(time.value, reduceShared.value, sets);
    const m = motion.value;
    const alpha = opacity ? opacity.value : 1;

    const drawHex = (canvas, st) => {
      if (!hexPath) return;
      const hp = Skia.Paint();
      hp.setColor(Float32Array.of(0.98, 0.98, 0.98, 0.5));
      hp.setBlendMode(BlendMode.Overlay);
      hp.setMaskFilter(Skia.MaskFilter.MakeBlur(BlurStyle.Normal, 50, true));
      canvas.save();
      canvas.translate(f.hex[0] - 100, f.hex[1] - 100 + st.hex);
      canvas.drawPath(hexPath, hp);
      canvas.restore();
    };

    const drawGlow = (canvas, st, a) => {
      if (a <= 0.001) return;
      const outer = Skia.Paint();
      outer.setAlphaf(a);
      canvas.saveLayer(outer);

      // Glow box, centred on the glow centre and rotated as in Paper.
      canvas.save();
      canvas.translate(f.centre[0], f.centre[1] + st.box);
      canvas.rotate(ROTATE_DEG, 0, 0);
      canvas.translate(-BOX_W / 2, -BOX_H / 2);
      // The box clips its fields, as in the mockup. It grows with the edge stretch, so the
      // stretched edge never meets the clip. No anti-aliasing on the clip (no thin line).
      const grow = st.stretch;
      canvas.clipRect(
        Skia.XYWHRect(-(BOX_W * (grow - 1)) / 2, -(BOX_H * (grow - 1)) / 2, BOX_W * grow, BOX_H * grow),
        1,
        false,
      );

      const layer = Skia.Paint();
      layer.setAlphaf(GLOW_OPACITY);
      canvas.saveLayer(layer);

      const basePaint = Skia.Paint();
      basePaint.setColor(col(f.base, 1));
      canvas.drawPaint(basePaint);

      for (let k = 0; k < FIELDS.length; k++) {
        const fx = FIELDS[k];
        const c = f.cols[k];
        // The field's own lag behind the box, in screen space, turned into box space.
        const d = st.fields[k] - st.box;
        const p = Skia.Paint();
        p.setShader(
          Skia.Shader.MakeRadialGradient({x: 0, y: 0}, 1, [col(c, 1), col(c, 0)], null, TileMode.Clamp),
        );
        canvas.save();
        canvas.translate(fx[0] + f.offsets[k][0] + d * SIN_R, fx[1] + f.offsets[k][1] + d * COS_R);
        canvas.scale(fx[2], fx[3]);
        canvas.drawCircle(0, 0, 1, p);
        canvas.restore();
      }

      // Inside the glow: the hexagon is in screen space, so undo the box transform first.
      if (hexInside) {
        canvas.save();
        canvas.translate(BOX_W / 2, BOX_H / 2);
        canvas.rotate(-ROTATE_DEG, 0, 0);
        canvas.translate(-f.centre[0], -(f.centre[1] + st.box));
        drawHex(canvas, st);
        canvas.restore();
      }

      // Soft elliptical edge (alpha mask), stretched with the speed of the move.
      const mask = Skia.Paint();
      mask.setBlendMode(BlendMode.DstIn);
      const maskColors = MASK_ALPHA.map(v => Float32Array.of(0, 0, 0, v));
      mask.setShader(
        Skia.Shader.MakeRadialGradient(
          {x: 0, y: 0},
          1.1,
          maskColors,
          MASK_STOPS,
          TileMode.Clamp,
          Skia.Matrix()
            .translate(BOX_W / 2, BOX_H / 2)
            .scale(263 * (1 + (grow - 1) * 0.35), 305 * grow),
        ),
      );
      canvas.drawPaint(mask);
      canvas.restore(); // glow layer
      canvas.restore(); // glow transform

      // Hex overlay: blurred hexagon, overlay blend, part of the background.
      if (!hexInside) drawHex(canvas, st);
      canvas.restore(); // outer opacity layer
    };

    // The tile's centre in artboard units; before it is measured, its usual place (65 above the middle).
    const iconAt = ((iconY ? iconY.value : null) ?? height / 2 - 65) / scale;
    const drawScene = (canvas, st, a) => {
      drawGlow(canvas, st, a * (1 - st.halo));
      drawIconHalo(canvas, reduceShared.value ? 0 : time.value, iconAt, a * st.halo, ARTBOARD.width, haloSet);
    };

    return createPicture(canvas => {
      if (alpha <= 0.001) return;
      canvas.save();
      canvas.scale(scale, scale);
      // Reduce Motion: the old place fades out while the new place fades in.
      if (m.from) drawScene(canvas, m.from, alpha * m.from.strength * (1 - m.mix));
      drawScene(canvas, m, alpha * m.strength * (m.from ? m.mix : 1));
      canvas.restore();
    });
  });

  return (
    <Canvas style={StyleSheet.absoluteFill} pointerEvents="none">
      <Picture picture={picture} />
    </Canvas>
  );
}

// Hook for the navigator: the target scene (set on each screen change) and the reveal fade.
export const useBackgroundControls = (first = SCENES.hero) => {
  const scene = useSharedValue(first);
  const opacity = useSharedValue(0);
  const iconY = useSharedValue(null); // set by useIconAnchor.js
  const setScene = next => {
    scene.value = {...scene.value, ...next};
  };
  const fadeTo = (value, duration = 2200) => {
    opacity.value = withTiming(value, {duration, easing: Easing.out(Easing.quad)});
  };
  return {scene, opacity, iconY, setScene, fadeTo};
};
