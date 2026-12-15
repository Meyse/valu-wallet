// Parts of Customize your profile, the icon picker and Welcome to ValuMe (Figma B1 to B5, C).
import React, {useEffect} from 'react';
import {BackHandler, Platform, StyleSheet, View} from 'react-native';
import {breakableId} from '../credentials/breakableId';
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

// The status word of a free Valu ID that is not on chain yet (a word, not only a colour: rule 3).
export const idStatusWord = status => (status === 'claiming' || status === 'registering' ? 'Registering' : status === 'registered' ? 'Registered' : null);

// The Valu ID under the profile name (Figma B: "randomname.valu@" 14/18): read-only, with
// "Registering" until the chain has it. Nothing when the profile has no ID (Skip, refused, failed).
export function ValuIdLine({valuId, style, testID = 'profile-valu-id'}) {
  if (!valuId?.fqn || !['claiming', 'registering', 'registered'].includes(valuId.status)) return null;
  const word = idStatusWord(valuId.status);
  const pending = valuId.status !== 'registered';
  return (
    <View style={[styles.idLine, style]} accessible accessibilityLabel={`Valu ID ${valuId.fqn}${pending ? ', registering' : ''}`} testID={testID}>
      <Text style={[type.body, styles.idText]} numberOfLines={Platform.OS === 'ios' ? 3 : 2}>
        {breakableId(valuId.fqn)}
      </Text>
      {pending ? (
        <Text style={[type.caption, styles.idPending]} accessibilityLiveRegion="polite" testID={`${testID}-status`}>
          {word}
        </Text>
      ) : null}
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
  idLine: {alignItems: 'center', gap: 2},
  idText: {color: colors.text, textAlign: 'center'},
  idPending: {color: colors.highlight, textAlign: 'center'},
});
