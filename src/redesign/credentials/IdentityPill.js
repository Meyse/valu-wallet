// The ID a request is for or answered by (Figma "Screens V3" 2078:31544): a rounded pill with a
// light-green outline. No avatar: the wallet has no picture for an ID.
import React from 'react';
import {StyleSheet, Text, View} from 'react-native';
import {colors, fonts} from '../theme/tokens';

export default function IdentityPill({name, testID}) {
  return (
    <View style={styles.pill} accessibilityLabel={`For ${name}`} testID={testID}>
      <Text style={styles.pillText} numberOfLines={1} ellipsizeMode="middle">
        {name}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  // Figma 2078:31544: dark fill, 2 px light-green border, radius 32, 13/16 text.
  pill: {
    alignSelf: 'center',
    maxWidth: '90%',
    paddingLeft: 12,
    paddingRight: 12,
    paddingVertical: 12,
    borderRadius: 32,
    borderWidth: 2,
    borderColor: '#B1FFCAE6',
    backgroundColor: colors.fillSubtle,
  },
  pillText: {fontFamily: fonts.regular, fontSize: 13, lineHeight: 16, color: colors.text},
});
