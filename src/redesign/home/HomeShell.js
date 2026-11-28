// New Home shell: five tabs plus Settings, Receive, and the old Transfer and Buy / Sell screens.
// iOS: the system tab bar (react-native-screens), which is Liquid Glass on iOS 26.
// Android: the Brand floating pill (A02), drawn in JS over the content.
import React, {useEffect, useMemo} from 'react';
import {Platform, StatusBar} from 'react-native';
import {useSelector} from 'react-redux';
import {TransitionPresets, createStackNavigator} from '@react-navigation/stack';
import {DefaultTheme, ThemeProvider, useTheme} from '@react-navigation/native';
import {createBottomTabNavigator} from '@react-navigation/bottom-tabs';
import {createNativeBottomTabNavigator} from '@react-navigation/bottom-tabs/unstable';
import {useDeeplinkForward} from '../state/useDeeplinkForward';
import {colors} from '../theme/tokens';
import BackupNavigator from '../backup/BackupNavigator';
import BrandTabBar from './BrandTabBar';
import SendWizardNavigator from '../../containers/SendWizard/SendWizardNavigator';
import Service from '../../containers/Services/Service/Service';
import AddressBook from '../../containers/AddressBook/AddressBook';
import {closeOffRamp} from '../../actions/actions/channels/valu/dispatchers/ValuWalletReduxManager';
import {VALU_SERVICE_ID} from '../../utils/constants/services';
import {defaultHeaderOptions} from '../../utils/navigation/header';
import {navigateByPath} from '../../utils/navigation/navigateByPath';
import YourIdScreen from '../id/YourIdScreen';
import MoneyScreen from '../money/MoneyScreen';
import ReceiveScreen from '../money/ReceiveScreen';
import HomeScreen from './HomeScreen';
import PlaceholderScreen from './PlaceholderScreen';
import SettingsScreen from './SettingsScreen';
import {TAB_ICONS, TAB_NAMES, TAB_TITLES} from './tabs';

const IS_IOS = Platform.OS === 'ios';
const Tab = IS_IOS ? createNativeBottomTabNavigator() : createBottomTabNavigator();
const Stack = createStackNavigator();

const SCREENS = {Home: HomeScreen, Money: MoneyScreen, YourId: YourIdScreen};
const titleOf = name => TAB_TITLES[name] ?? name;

const iosOptions = name => ({
  title: titleOf(name),
  tabBarIcon: () =>
    TAB_ICONS[name].sfSymbol
      ? {type: 'sfSymbol', name: TAB_ICONS[name].sfSymbol}
      : {type: 'image', source: TAB_ICONS[name].image},
});

// The old screens that Money opens (Transfer, Buy and Sell; Max, 2026-11-28: unchanged). They keep
// the light theme and status bar of the old UI; only the route into them is new.
function legacy(Screen) {
  return function LegacyScreen(props) {
    return (
      <ThemeProvider value={DefaultTheme}>
        <StatusBar barStyle="dark-content" />
        <Screen {...props} />
      </ThemeProvider>
    );
  };
}
const LegacySendWizard = legacy(SendWizardNavigator);
const LegacyService = legacy(Service);
const LegacyAddressBook = legacy(AddressBook);
const legacyCard = {cardStyle: {backgroundColor: DefaultTheme.colors.background}};

// After a Sell payment the old send result sets openOffRamp. The old signed-in shell
// (SignedInStackScreens.js) then opens the off-ramp review; this does the same for the new shell.
function useOffRampReview(navigation) {
  const offRampRequest = useSelector(state => state.channelStore_valu_service.offRampRequest);
  const openOffRamp = useSelector(state => state.channelStore_valu_service.openOffRamp);
  useEffect(() => {
    if (!offRampRequest || !openOffRamp) return;
    // closeOffRamp() changes openOffRamp, so the timer has no cleanup (as the old shell).
    closeOffRamp();
    setTimeout(() => {
      navigateByPath(navigation, ['SignedInStack', 'Service'], {service: VALU_SERVICE_ID, subScreen: 'ValuOffRampReview'});
    }, 3000);
  }, [offRampRequest, openOffRamp, navigation]);
}

function Tabs() {
  return (
    <Tab.Navigator
      screenOptions={
        IS_IOS
          ? {headerShown: false, tabBarActiveTintColor: colors.accent, tabBarInactiveTintColor: colors.textSecondary}
          : {headerShown: false, sceneStyle: {backgroundColor: colors.surface}}
      }
      tabBar={IS_IOS ? undefined : props => <BrandTabBar {...props} />}>
      {TAB_NAMES.map(name => (
        <Tab.Screen
          key={name}
          name={name}
          component={SCREENS[name] ?? PlaceholderScreen}
          options={IS_IOS ? iosOptions(name) : {title: titleOf(name)}}
        />
      ))}
    </Tab.Navigator>
  );
}

export default function HomeShell({navigation}) {
  useDeeplinkForward(navigation);
  useOffRampReview(navigation);
  const theme = useTheme();
  // Dark navigator theme for the new Home (the app theme is light).
  const darkTheme = useMemo(
    () => ({
      ...theme,
      dark: true,
      colors: {...theme.colors, background: colors.surface, card: colors.surface, text: colors.text, border: colors.borderSubtle, primary: colors.accent},
    }),
    [theme],
  );
  return (
    <ThemeProvider value={darkTheme}>
      <StatusBar barStyle="light-content" />
      <Stack.Navigator screenOptions={{headerShown: false, cardStyle: {backgroundColor: colors.surface}}}>
        {/* "Home": the old Send success screen resets its parent stack to a route of this name. */}
        <Stack.Screen name="Home" component={Tabs} />
        <Stack.Screen name="RedesignSettings" component={SettingsScreen} />
        <Stack.Screen name="RedesignBackup" component={BackupNavigator} />
        <Stack.Screen
          name="RedesignReceive"
          component={ReceiveScreen}
          options={{...TransitionPresets.ModalSlideFromBottomIOS, cardStyle: {backgroundColor: colors.surfaceSheet}}}
        />
        <Stack.Screen name="SendWizard" component={LegacySendWizard} options={legacyCard} />
        <Stack.Screen name="Service" component={LegacyService} options={props => ({...defaultHeaderOptions(props), ...legacyCard})} />
        {/* Transfer > "Manage addresses" (SendWizardRecipient) opens this route by name. */}
        <Stack.Screen
          name="AddressBook"
          component={LegacyAddressBook}
          options={props => ({...defaultHeaderOptions(props), ...legacyCard, headerShown: true, title: 'Address book', headerRight: () => null})}
        />
      </Stack.Navigator>
    </ThemeProvider>
  );
}
