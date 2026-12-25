// Parts of Customize your profile and Welcome to Valu Wallet (mockup v2).
import React, {useEffect} from 'react';
import {BackHandler, Platform, View} from 'react-native';
import {breakableId} from '../credentials/breakableId';
import {Text} from '../components/Text';
import {type} from '../theme/tokens';
import {themedStyles} from '../theme/theme';

// The Valu ID on Welcome to Valu Wallet, in the place of the profile name (Max 2026-12-17): the full ID
// as Home's Valu ID row shows it (no "Registering" in onboarding). Nothing when the profile has no
// ID (Skip, refused, failed): the screen shows the name then. textStyle: the text style (default
// caption); lines: its line limit (default 3 on iOS, 2 on Android; null: all lines, never cut).
export function ValuIdLine({valuId, style, textStyle = type.caption, lines, testID = 'profile-valu-id'}) {
  const styles = useStyles();
  if (!valuId?.fqn || !['claiming', 'registering', 'registered'].includes(valuId.status)) return null;
  return (
    <View style={[styles.idLine, style]} accessible accessibilityLabel={`Valu ID ${valuId.fqn}`} testID={testID}>
      <Text style={[textStyle, styles.idText]} numberOfLines={lines === undefined ? (Platform.OS === 'ios' ? 3 : 2) : lines ?? undefined}>
        {breakableId(valuId.fqn)}
      </Text>
    </View>
  );
}

// The centred screen title of these screens (Figma: 28 semibold, centred at the top).
export function CenteredTitle({children}) {
  const styles = useStyles();
  return (
    <Text style={[type.title, styles.title]} accessibilityRole="header">
      {children}
    </Text>
  );
}

// No way back after the wallet is made (as on the identity check step): the stack does not go back,
// and Android Back does nothing (this screen can be the first route of the stack). Back on a screen
// pushed over it still goes back to it.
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

const useStyles = themedStyles(colors => ({
  title: {color: colors.text, textAlign: 'center'},
  idLine: {alignItems: 'center', gap: 2},
  idText: {color: colors.text, textAlign: 'center'},
}));
