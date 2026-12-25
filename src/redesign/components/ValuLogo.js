// The Valu logo of the start, lock and step screens: white in the dark set, the real logo in its
// brand colours (the artwork of the app icon) in the light set (Max, 2026-12-25). The Android launch
// screen draws the same two (res/drawable and res/drawable-night, splash_icon.xml).
import React from 'react';
import {Image} from 'react-native';
import {useScheme} from '../theme/theme';
import Icon from './Icon';

export default function ValuLogo() {
  if (useScheme() === 'dark') return <Icon name="valuLogo" />;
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
