// The rows of a transaction: a fact with its copy button, and the link to the block explorer. For the
// transaction sheet (TxSheet.js) and for the result of a request (requests/RequestSheet.js).
// Addresses and ids are sensitive: nothing here logs them.
import React from 'react';
import {Platform, Pressable, View} from 'react-native';
import {Text} from '../components/Text';
import {explorers} from '../../utils/CoinData/CoinData';
import {openUrl} from '../../utils/linking';
import CopyButton from '../components/CopyButton';
import {pressedStyle, rippleClip, useRipples} from '../components/press';
import {fonts, type} from '../theme/tokens';
import {themedStyles} from '../theme/theme';
import {MoneyIcon} from './parts';
import {explorerUrl, shortAddress} from './moneyLogic';

// Addresses and ids: the system's sans monospace, small enough for an R-address on one line.
const MONO = Platform.select({ios: 'Menlo', default: 'monospace'});

// One fact: the label above the value. copy: the full text that the copy button copies.
// copyLabel: what the button copies, for screen readers. mono: an address or an id.
export function TxRow({label, value, copy, copyLabel, mono, testID}) {
  const styles = useStyles();
  return (
    <View style={styles.row} testID={testID}>
      <View style={styles.rowText} accessible accessibilityLabel={`${label}, ${copy ?? value}`}>
        <Text style={styles.label}>{label}</Text>
        <Text style={mono ? styles.mono : styles.value}>{value}</Text>
      </View>
      {copy ? <CopyButton value={copy} label={copyLabel} testID={`${testID}-copy`} /> : null}
    </View>
  );
}

// What the row of a transaction ID shows and copies.
export const txidRow = (txid, label = 'Transaction ID') => ({label, value: shortAddress(txid, 8, 8), copy: txid, copyLabel: 'transaction ID', mono: true});

// The transaction in the block explorer of the chain (the phone's browser). Nothing without an address.
export function ExplorerRow({url, testID}) {
  const {RIPPLE} = useRipples();
  const styles = useStyles();
  if (!url) return null;
  return (
    <Pressable
      onPress={() => openUrl(url)}
      accessibilityRole="link"
      accessibilityLabel="View in explorer"
      accessibilityHint="Opens the browser"
      testID={testID}
      android_ripple={RIPPLE}
      style={({pressed}) => [rippleClip, styles.action, pressedStyle(pressed, styles.pressed)]}>
      <MoneyIcon name="external" />
      <Text style={[type.label, styles.actionLabel]}>View in explorer</Text>
      <MoneyIcon name="actionChevron" />
    </Pressable>
  );
}

// The transactions of a request that went out, or may have: [{txid, systemId}]. named: the network of one, too.
export function TxList({list, named = false, testID = 'request-tx'}) {
  const {CoinDirectory} = require('../../utils/CoinData/CoinDirectory');
  const coinOf = systemId => {
    try {
      return CoinDirectory.getBasicCoinObj(systemId);
    } catch (e) {
      return null; // A chain with no explorer here.
    }
  };
  const several = list.length > 1;
  return (
    <View testID={testID}>
      {list.map(({txid, systemId}, i) => {
        const coin = coinOf(systemId);
        const name = coin?.display_ticker || coin?.id;
        const id = several ? `${testID}-${i}` : `${testID}-id`;
        return (
          <View key={txid}>
            <TxRow {...txidRow(txid, (several || named) && name ? `Transaction ID on ${name}` : undefined)} testID={id} />
            <ExplorerRow url={explorerUrl(coin, txid, explorers)} testID={`${id}-explorer`} />
          </View>
        );
      })}
    </View>
  );
}

const useStyles = themedStyles(colors => ({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 68,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderSubtle,
  },
  rowText: {flex: 1, minWidth: 0, gap: 2},
  label: {fontFamily: fonts.semibold, fontSize: 12, lineHeight: 16, color: colors.textSecondary, opacity: 0.8},
  value: {fontFamily: fonts.regular, fontSize: 15, lineHeight: 20, color: colors.text},
  mono: {fontFamily: MONO, fontSize: 12, lineHeight: 20, color: colors.text},
  action: {flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56, borderRadius: 12},
  actionLabel: {flex: 1, color: colors.link},
  pressed: {opacity: 0.8},
}));
