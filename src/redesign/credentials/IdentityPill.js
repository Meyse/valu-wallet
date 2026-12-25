// The ID a request is for or answered by (Figma "Screens V3" 2078:31544): a rounded pill with a
// light-green outline. No avatar: the wallet has no picture for an ID.
// `prefix`: a word before the name in the secondary colour ("Share as"). `start`: at the start of
// the line instead of centred (Share Request).
import React from 'react';
import {View} from 'react-native';
import {Text} from '../components/Text';
import {fonts} from '../theme/tokens';
import {themedStyles} from '../theme/theme';

export default function IdentityPill({name, prefix, start = false, testID}) {
  const styles = useStyles();
  return (
    <View style={[styles.pill, start && styles.start]} accessible={prefix ? true : undefined} accessibilityLabel={prefix ? `${prefix} ${name}` : `For ${name}`} testID={testID}>
      <Text style={styles.pillText} numberOfLines={1} ellipsizeMode="middle">
        {prefix ? <Text style={[styles.pillText, styles.prefix]}>{`${prefix} `}</Text> : null}
        {name}
      </Text>
    </View>
  );
}

const useStyles = themedStyles(colors => ({
  // Figma 2078:31544: dark fill, 2 px light-green border, radius 32, 13/16 text.
  pill: {
    alignSelf: 'center',
    maxWidth: '90%',
    paddingLeft: 12,
    paddingRight: 12,
    paddingVertical: 12,
    borderRadius: 32,
    borderWidth: 2,
    borderColor: colors.borderPill,
    backgroundColor: colors.fillSubtle,
  },
  start: {alignSelf: 'flex-start', maxWidth: '100%'},
  pillText: {fontFamily: fonts.regular, fontSize: 13, lineHeight: 16, color: colors.text},
  prefix: {color: colors.textSecondary},
}));
