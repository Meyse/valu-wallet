// Small parts shared by the Money overview, Receive and Your ID.
import React from 'react';
import {StyleSheet, Text, View} from 'react-native';
import Icon from '../components/Icon';
import Sheet from '../components/Sheet';
import {RenderPlainCoinLogo} from '../../utils/CoinData/Graphics';
import {colors, fonts} from '../theme/tokens';

export const isVerusCoin = coin => coin?.proto === 'vrsc' && /^VRSC/.test(coin?.id ?? '');

// Coin mark in a circle (Paper p-8-0): Verus = the Verus mark on #3165D4; other coins = the
// wallet's own coin logo; demo rows (demoMoney.js) = a letter on the Paper colour.
export function CoinAvatar({coin, demo, size = 40}) {
  const round = {width: size, height: size, borderRadius: size / 2};
  if (demo) {
    return (
      <View style={[styles.center, round, {backgroundColor: demo.color}]}>
        <Text style={styles.letter}>{demo.letter}</Text>
      </View>
    );
  }
  if (isVerusCoin(coin)) {
    return (
      <View style={[styles.center, round, {backgroundColor: colors.assetVrsc}]}>
        <Icon name="verusCoin" size={26} />
      </View>
    );
  }
  return <View style={[styles.center, round, styles.clip]}>{RenderPlainCoinLogo(coin.id, {}, size, size)}</View>;
}

// A row or button that has no screen yet: one sheet that says so (as Home's "Scan comes later").
export function ComingSheet({topic, onClose, testID = 'coming-sheet'}) {
  return (
    <Sheet
      visible={!!topic}
      onClose={onClose}
      title={topic?.title ?? ''}
      body={topic?.body}
      testID={testID}
      buttons={[{label: 'Close', onPress: onClose, testID: `${testID}-close`}]}
    />
  );
}

const styles = StyleSheet.create({
  center: {alignItems: 'center', justifyContent: 'center'},
  clip: {overflow: 'hidden'},
  // Paper O04: 18 / 22 Inter SemiBold, white.
  letter: {fontFamily: fonts.semibold, fontSize: 18, lineHeight: 22, color: colors.text},
});
