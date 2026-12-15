// Parts of Customize your profile, the icon picker and Welcome to ValuMe (Figma ap-18 to ap-23).
import React, {useEffect} from 'react';
import {BackHandler, StyleSheet, View} from 'react-native';
import Icon from '../components/Icon';
import {Text} from '../components/Text';
import {GradientOutline, ProfilePhoto} from '../accounts/AccountUi';
import {colors, type} from '../theme/tokens';

// The photo place (Figma ap-18, ap-20): the chosen photo, or an empty circle with the camera icon in
// the blue-to-green ring of the Profile tab. A picture: the buttons under it name the action.
export function ProfileAvatar({photo, size = 124}) {
  if (photo) return <ProfilePhoto size={size} uri={photo} />;
  return (
    <View
      style={[styles.empty, {width: size, height: size, borderRadius: size / 2}]}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      testID="profile-avatar-empty">
      <Icon name="camera" />
      <GradientOutline radius={size / 2} width={3} />
    </View>
  );
}

// The centred screen title of these screens (Figma: 28 semibold, centred at the top).
export function CenteredTitle({children}) {
  return (
    <Text style={[type.title, styles.title]} accessibilityRole="header">
      {children}
    </Text>
  );
}

// No way back after the wallet is made (as on the identity check step): the stack does not go back,
// and Android Back does nothing (this screen can be the first route of the stack). Back on a screen
// pushed over it (the icon picker) still goes back to it.
export function useNoWayBack(navigation, leaving) {
  useEffect(
    () =>
      navigation.addListener('beforeRemove', e => {
        if (!leaving.current) e.preventDefault();
      }),
    [navigation, leaving],
  );
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => navigation.isFocused());
    return () => sub.remove();
  }, [navigation]);
}

const styles = StyleSheet.create({
  empty: {alignItems: 'center', justifyContent: 'center', backgroundColor: colors.fillSubtle},
  title: {color: colors.text, textAlign: 'center'},
});
