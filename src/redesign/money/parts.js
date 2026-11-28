// Small parts shared by the Money overview, Receive and Your ID.
import React from 'react';
import {StyleSheet, Text, View} from 'react-native';
import Sheet from '../components/Sheet';
import {getSimpleLogo} from '../../utils/CoinData/Graphics';
import {assetPresentation} from '../logic/assetPresentation';
import {colors, fonts} from '../theme/tokens';

export const isVerusCoin = coin => coin?.proto === 'vrsc' && /^VRSC/.test(coin?.id ?? '');

// Coin logo as Verus Mobile (branch redesign) AssetCoinLogo: the wallet's own logo, a hairline
// ring, and the network logo at the bottom right (assetPresentation.js). Demo rows (demoMoney.js)
// keep a letter on the Paper colour. ringColor is the colour behind the badge.
export function CoinAvatar({coin, demo, size = 40, ringColor = colors.surface}) {
  const round = {width: size, height: size, borderRadius: size / 2};
  if (demo) {
    return (
      <View style={[styles.center, round, {backgroundColor: demo.color}]}>
        <Text style={styles.letter}>{demo.letter}</Text>
      </View>
    );
  }
  const {logoId, badgeTicker} = assetPresentation(coin);
  const Logo = logoFor(logoId);
  const Badge = badgeTicker ? logoFor(badgeTicker) : null;
  const ring = size >= 32 ? 2 : 1;
  const inner = Math.max(Math.round(size * 0.44), 8);
  const badge = inner + 2 * ring;
  const offset = badge * 0.3;
  return (
    <View style={[styles.center, {width: size, height: size}]}>
      {Logo ? (
        <Logo width={size} height={size} />
      ) : (
        <View style={[styles.center, round, {backgroundColor: colors.surfaceRaised}]}>
          <Text style={styles.letter}>?</Text>
        </View>
      )}
      <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.ring, {borderRadius: size / 2}]} />
      {Badge ? (
        <View
          style={[
            styles.center,
            styles.badge,
            {width: badge, height: badge, borderRadius: badge / 2, right: -offset, bottom: -offset, backgroundColor: ringColor},
          ]}>
          <Badge width={inner} height={inner} />
        </View>
      ) : null}
    </View>
  );
}

const logoFor = id => {
  try {
    return getSimpleLogo(id, 'dark').Logo ?? null;
  } catch (_) {
    return null;
  }
};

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
  ring: {borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border},
  badge: {position: 'absolute'},
  // Paper O04: 18 / 22 Inter SemiBold, white.
  letter: {fontFamily: fonts.semibold, fontSize: 18, lineHeight: 22, color: colors.text},
});
