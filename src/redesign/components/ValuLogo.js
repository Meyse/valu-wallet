// The Valu logo of the start, lock, step and loading screens, in its brand colours (the artwork of
// the app icon), in both sets (Max, 2026-12-25). The Android launch screen draws the same logo
// (res/values/splash.xml).
import React from 'react';
import {Image} from 'react-native';

export default function ValuLogo() {
  return (
    <Image
      source={require('../assets/logo/valuLogoColor.png')}
      style={SIZE}
      fadeDuration={0}
      accessible={false}
      importantForAccessibility="no"
      accessibilityElementsHidden
      accessibilityIgnoresInvertColors
    />
  );
}

const SIZE = {width: 52, height: 46};
