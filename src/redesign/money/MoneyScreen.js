// Money tab (Figma "Screens V3" > Money details, frame 1; approved Money mockup, screen 1):
// Total Balance, "See details", and the four cards Receive, Transfer, Buy, Sell. The cards keep the
// Figma texts. Receive opens the Receive sheet (asset first); Transfer does nothing yet (Max).
// MoonPay spike (2026-12-21): Buy and Sell open MoonPay full screen (MoonPayPage) on a VRSCTEST
// profile; on a mainnet profile they show "Testnet only" and do nothing (a VRSC profile reaches
// MoonPay production).
import React, {useRef, useState} from 'react';
import {Alert, Pressable, ScrollView, StyleSheet, View, useWindowDimensions} from 'react-native';
import {Text} from '../components/Text';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {MOONPAY_ROUTE, isTestProfile} from './moonPaySpike';
import {colors, type} from '../theme/tokens';
import {TAB_BAR_CLEARANCE, TAB_BAR_IN_LAYOUT} from '../home/tabBarMetrics';
import {BackdropSourceContext} from '../components/Sheet';
import {ActionGrid, BalanceBlock, GradientStroke, MoneyIcon} from './parts';
import ReceiveSheet from './ReceiveSheet';
import {fiatText} from './moneyLogic';
import {useMoneyOverview} from './useMoneyData';
import {RIPPLE, pressedStyle, rippleClip} from '../components/press';

// Mockup heights at 393 x 852: balance block 180, gap 26, two card rows 151 + 16 + 151.
const CONTENT = 180 + 26 + 318;
// Mockup: the balance block starts 92 below the status bar.
const TOP_MAX = 92;
const TOP_MIN = 16;

export default function MoneyScreen({navigation}) {
  const insets = useSafeAreaInsets();
  const {height} = useWindowDimensions();
  const {assets, total, symbol, showBalance} = useMoneyOverview();
  const [receiveOpen, setReceiveOpen] = useState(false);
  const root = useRef(null);
  // A small phone (iPhone SE, 360 x 640) moves the balance up; what still does not fit scrolls.
  const room = height - insets.top - insets.bottom - TAB_BAR_IN_LAYOUT - TAB_BAR_CLEARANCE - CONTENT;
  const top = Math.max(TOP_MIN, Math.min(TOP_MAX, room));
  const amount = showBalance ? fiatText(symbol, total) : '***';
  const openDetails = () => navigation.navigate('RedesignMoneyDetails');
  const openMoonPay = kind => {
    // Read at the tap (the store is not part of this screen's tests).
    const store = require('../../store').default;
    if (!isTestProfile(store.getState().authentication.activeAccount)) {
      Alert.alert('Testnet only', 'The MoonPay spike opens only on a VRSCTEST profile.', [{text: 'OK'}], {userInterfaceStyle: 'dark'});
      return;
    }
    navigation.navigate(MOONPAY_ROUTE, {kind});
  };

  return (
    <BackdropSourceContext.Provider value={root}>
      <View ref={root} collapsable={false} style={styles.root} testID="money-tab">
        <ScrollView
          style={{marginTop: insets.top}}
          contentContainerStyle={{paddingTop: top, paddingBottom: TAB_BAR_CLEARANCE + insets.bottom, paddingHorizontal: 20}}
          showsVerticalScrollIndicator={false}>
          <Pressable
            onPress={openDetails}
            accessibilityRole="button"
            accessibilityLabel={`Total Balance ${amount}. See details`}
            testID="money-see-details"
            android_ripple={RIPPLE}
            style={({pressed}) => [rippleClip, styles.totalButton, pressedStyle(pressed, {opacity: 0.8})]}>
            <BalanceBlock label="Total Balance" amount={amount} testID="money-total">
              <View style={styles.pill}>
                <Text style={[type.caption, styles.pillText]}>See details</Text>
                <MoneyIcon name="pillChevron" />
                <GradientStroke radius={16} />
              </View>
            </BalanceBlock>
          </Pressable>
          <ActionGrid
            kinds={['receive', 'transfer', 'buy', 'sell']}
            handlers={{receive: () => setReceiveOpen(true), buy: () => openMoonPay('buy'), sell: () => openMoonPay('sell')}}
            testID="money-action"
          />
        </ScrollView>
        <ReceiveSheet visible={receiveOpen} onClose={() => setReceiveOpen(false)} assets={assets} showBalance={showBalance} />
      </View>
    </BackdropSourceContext.Provider>
  );
}

const styles = StyleSheet.create({
  root: {flex: 1, backgroundColor: colors.surface},
  totalButton: {alignSelf: 'center', maxWidth: '100%', marginBottom: 26, borderRadius: 24},
  // Mockup .pill: 32 high, #FAFAFA, 12 / 16 SemiBold #3D3D3D, padding 0 4 0 12.
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 32,
    paddingLeft: 12,
    paddingRight: 4,
    borderRadius: 16,
    backgroundColor: colors.primary,
    gap: 4,
  },
  pillText: {fontFamily: type.labelSmall.fontFamily, fontSize: 12, lineHeight: 16, color: colors.textOnPrimary},
});
