// iOS: real Liquid Glass (UIGlassEffect, iOS 26+) through @callstack/liquid-glass.
// Below iOS 26 the view is plain, so it gets the team's round-button fill.
// on: false removes the effect. A change of `on` animates in UIKit over `duration` ms: the glass
// materializes and dematerializes in place and is glass in every frame (SharedBack in Layout.js).
// An opacity animation on the glass or on a parent stops the glass (iOS 26.5).
import React from 'react';
import {LiquidGlassView, isLiquidGlassSupported} from '@callstack/liquid-glass';
import {colors} from '../theme/tokens';

export const GLASS_SUPPORTED = isLiquidGlassSupported;

// tint: the colour of a prominent glass button (the confirm action in a bar).
export default function GlassSurface({style, children, interactive = true, on = true, duration, tint}) {
  return (
    <LiquidGlassView
      interactive={interactive}
      effect={on ? 'regular' : 'none'}
      animationDuration={duration}
      colorScheme="dark"
      tintColor={tint}
      style={[style, !isLiquidGlassSupported && {backgroundColor: tint ?? colors.fillIconButton}]}>
      {children}
    </LiquidGlassView>
  );
}
