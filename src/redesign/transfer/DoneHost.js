// After a send the sheet is gone: a short message over Home, then the transaction (money/TxSheet.js). In
// home/HomeShell.js, above the pages. Nothing here can send.
import React, {useEffect, useMemo, useState, useSyncExternalStore} from 'react';
import {AccessibilityInfo, StyleSheet, View} from 'react-native';
import Animated, {FadeIn, FadeOut} from 'react-native-reanimated';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {useSelector, useStore} from 'react-redux';
import {useObjectSelector} from '../../hooks/useObjectSelector';
import {Text} from '../components/Text';
import TxSheet from '../money/TxSheet';
import {explorerSystemId, useCurrency} from '../money/useMoneyData';
import {assetPresentation} from '../logic/assetPresentation';
import {type} from '../theme/tokens';
import {themedStyles} from '../theme/theme';
import {getDone, publishDone, subscribeDone} from './done';
import {completeConvertedCoins, useMoney} from './engine';
import LineIcon from './icons';
import {sentTransaction} from './sentTransaction';

// The message, then the sheet: the closing sheet of iOS is gone by then.
const MESSAGE_MS = 1800;
export {sentTransaction};

// hidden: balances are hidden. A payment of everything would tell the balance.
export const doneText = (review, hidden = false) =>
  hidden && review.mode !== 'convert' ? (review.kind === 'burn' ? 'Burn sent' : 'Payment sent') : review.kind === 'burn' ? `Burned ${review.pay.amountText} ${review.pay.ticker}` : review.mode === 'convert' ? 'Conversion sent' : `Sent ${review.pay.amountText} ${review.pay.ticker}`;

export default function DoneHost({navigation}) {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const done = useSyncExternalStore(subscribeDone, getDone);
  const accountHash = useSelector(state => state.authentication.activeAccount?.accountHash);
  const hidden = useSelector(state => state.coins?.showBalance === false);
  const store = useStore();
  // A coin of a conversion from before the app was closed.
  useEffect(() => {
    if (accountHash) completeConvertedCoins({getState: store.getState, dispatch: store.dispatch});
  }, [accountHash, store]);
  const [message, setMessage] = useState(null);
  const [shown, setShown] = useState(null);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!done) return undefined;
    if (done.kind === 'history') {
      publishDone(null);
      if (done.coinId) navigation.navigate('RedesignCoin', {coinId: done.coinId});
      return undefined;
    }
    // Another profile is open now: it does not see this payment.
    if (done.review.session.accountHash !== accountHash) {
      publishDone(null);
      return undefined;
    }
    const text = doneText(done.review, hidden);
    setMessage(text);
    setOpen(false);
    AccessibilityInfo.announceForAccessibility?.(text);
    const timer = setTimeout(() => {
      setMessage(null);
      setShown(done);
      setOpen(true);
      publishDone(null);
    }, MESSAGE_MS);
    return () => clearTimeout(timer);
  }, [done, accountHash, navigation]); // eslint-disable-line react-hooks/exhaustive-deps -- hidden: as it is when the message comes
  const mine = shown?.review.session.accountHash === accountHash ? shown : null;
  return (
    <>
      {message ? (
        <View style={[StyleSheet.absoluteFill, styles.layer, {paddingTop: insets.top + 8}]} pointerEvents="none">
          <Animated.View entering={FadeIn.duration(180)} exiting={FadeOut.duration(180)} style={styles.message} testID="transfer-sent-message">
            <LineIcon name="check" size={20} color="textOnAccent" />
            <Text style={[type.bodyStrong, styles.text]}>{message}</Text>
          </Animated.View>
        </View>
      ) : null}
      {mine ? <SentSheet done={mine} open={open} onClose={() => setOpen(false)} /> : null}
    </>
  );
}

function SentSheet({done, open, onClose}) {
  const {pay} = done.review;
  const coin = useObjectSelector(state => (state.coins.activeCoinsForUser ?? []).find(c => c.id === pay.coinId) ?? null);
  const showBalance = useSelector(state => state.coins.showBalance);
  const {symbol} = useCurrency();
  const money = useMoney();
  const tx = useMemo(() => sentTransaction({...done, hidden: !showBalance}), [done, showBalance]);
  if (!coin) return null;
  const detail = {coin, ...assetPresentation(coin), rate: money.rate(coin.id), symbol, showBalance, explorerSystemId: explorerSystemId(coin)};
  return <TxSheet visible={open} onClose={onClose} tx={tx} detail={detail} />;
}

const useStyles = themedStyles(colors => ({
  layer: {alignItems: 'center', paddingHorizontal: 20},
  // The same in both sets: a dark capsule, as a system message.
  message: {flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 40, borderRadius: 22, paddingVertical: 8, paddingLeft: 12, paddingRight: 18, backgroundColor: colors.cameraBackdrop},
  text: {color: colors.textOnAccent, flexShrink: 1},
}));
