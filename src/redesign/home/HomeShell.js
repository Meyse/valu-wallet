// New Home shell: five tabs (Home, Credentials, Money, Agents, Account) and the screens they open.
// The account switcher (accounts/AccountsContext.js) wraps the stack: its sheets open from the tab
// bar, the Account tab and Manage accounts.
// iOS: the system tab bar (react-native-screens), which is Liquid Glass on iOS 26.
// Android: the Brand floating pill (A02), drawn in JS over the content.
import React, {useEffect, useMemo} from 'react';
import {Platform, StatusBar} from 'react-native';
import {TransitionPresets, createStackNavigator} from '@react-navigation/stack';
import {ThemeProvider, useTheme} from '@react-navigation/native';
import {createBottomTabNavigator} from '@react-navigation/bottom-tabs';
import {createNativeBottomTabNavigator} from '@react-navigation/bottom-tabs/unstable';
import {useDeeplinkForward} from '../state/useDeeplinkForward';
import {colors} from '../theme/tokens';
import BackupNavigator from '../backup/BackupNavigator';
import BrandTabBar from './BrandTabBar';
import HomeScreen from './HomeScreen';
import PlaceholderScreen from './PlaceholderScreen';
import SettingsScreen from './SettingsScreen';
import MoneyScreen from '../money/MoneyScreen';
import MoneyDetailsScreen from '../money/MoneyDetailsScreen';
import CoinDetailScreen from '../money/CoinDetailScreen';
import {useSelector} from 'react-redux';
import {TAB_ICONS, iosAccountSymbol} from './tabs';
import {AccountsProvider} from '../accounts/AccountsContext';
import AccountTab from '../accounts/AccountTab';
import ManageAccounts from '../accounts/ManageAccounts';
import SecurityScreen from '../accounts/SecurityScreen';
import ChangePassword from '../accounts/ChangePassword';
import {accountInitial} from '../accounts/accountList';
import {useShownAccountName} from '../accounts/AccountUi';
import OnboardingNavigator from '../onboarding/OnboardingNavigator';
import CredentialsTab from '../credentials/CredentialsTab';
import CredentialDetail from '../credentials/CredentialDetail';
import ReceiveCredential from '../credentials/ReceiveCredential';
import ShareRequest from '../credentials/ShareRequest';
import ScanRequest from '../credentials/ScanRequest';
import {clearRequests} from '../credentials/credentialRequests';

const IS_IOS = Platform.OS === 'ios';
const Tab = IS_IOS ? createNativeBottomTabNavigator() : createBottomTabNavigator();
const Stack = createStackNavigator();
const requestIdOf = ({params}) => params?.requestHex;

const TAB_NAMES = ['Home', 'Credentials', 'Money', 'Agents', 'Account'];

const iosOptions = (name, initial) => ({
  title: name,
  tabBarIcon: () =>
    name === 'Account'
      ? {type: 'sfSymbol', name: iosAccountSymbol(initial)}
      : {type: 'image', source: TAB_ICONS[name].image},
});

// Home starts again for each account: nothing of one account (backup card, welcome card) shows
// while the next one loads.
function HomeOfOpenAccount(props) {
  const accountHash = useSelector(state => state.authentication.activeAccount?.accountHash);
  return <HomeScreen key={accountHash ?? 'none'} {...props} />;
}

const TAB_SCREENS = {Home: HomeOfOpenAccount, Credentials: CredentialsTab, Money: MoneyScreen, Account: AccountTab};

const AddAccount = props => <OnboardingNavigator {...props} mode="add" />;

// Backup over the open tab (Paper Backup 04): a transparent card, so the "Choose a way" sheet opens
// over the Account tab or Home with no screen first. BackupNavigator draws its own surface when a
// screen of the flow shows. The card opens at once: it is clear when it opens, and the first sheet
// waits for its transitionEnd (useCardEntered). The iOS slide spring took about 1.5 s to settle
// (measured 2026-12-09), so the sheet came that late. The close keeps the platform motion (a
// slide on iOS), for a lane screen that closes the flow. The card itself never fades (Liquid
// Glass, Layout.js).
const OPEN_AT_ONCE = {animation: 'timing', config: {duration: 0}};
const BACKUP_OPTIONS = {
  ...TransitionPresets.DefaultTransition,
  transitionSpec: {...TransitionPresets.DefaultTransition.transitionSpec, open: OPEN_AT_ONCE},
  presentation: 'transparentModal',
  cardStyle: {backgroundColor: 'transparent'},
};

// Credential sheets slide up from the bottom (Figma: sheets over Home).
const SHEET_OPTIONS = {...TransitionPresets.ModalSlideFromBottomIOS, gestureEnabled: false};

function Tabs() {
  const initial = accountInitial(useShownAccountName());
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
          component={TAB_SCREENS[name] ?? PlaceholderScreen}
          options={IS_IOS ? iosOptions(name, initial) : {title: name}}
        />
      ))}
    </Tab.Navigator>
  );
}

export default function HomeShell({navigation}) {
  // Credential offers and share requests open the redesigned sheets (credentials/).
  useDeeplinkForward(navigation, {redesignRequests: true});
  // Open requests are of this session only: a lock or a sign-out ends them.
  useEffect(() => clearRequests, []);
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
      <Stack.Navigator
        screenOptions={{headerShown: false, cardStyle: {backgroundColor: colors.surface}}}
        layout={({children, navigation: stack}) => <AccountsProvider navigation={stack}>{children}</AccountsProvider>}>
        <Stack.Screen name="RedesignTabs" component={Tabs} />
        <Stack.Screen name="RedesignSettings" component={SettingsScreen} />
        <Stack.Screen name="RedesignMoneyDetails" component={MoneyDetailsScreen} />
        <Stack.Screen name="RedesignCoin" component={CoinDetailScreen} />
        <Stack.Screen name="RedesignBackup" component={BackupNavigator} options={BACKUP_OPTIONS} />
        <Stack.Screen name="RedesignManageAccounts" component={ManageAccounts} />
        <Stack.Screen name="RedesignSecurity" component={SecurityScreen} />
        <Stack.Screen name="RedesignChangePassword" component={ChangePassword} />
        <Stack.Screen name="RedesignAddAccount" component={AddAccount} options={{gestureEnabled: false}} />
        <Stack.Screen name="RedesignScanRequest" component={ScanRequest} options={SHEET_OPTIONS} />
        {/* One screen per request: a new request opens its own sheet and never changes an open one. */}
        <Stack.Screen name="RedesignReceiveCredential" component={ReceiveCredential} options={SHEET_OPTIONS} getId={requestIdOf} />
        <Stack.Screen name="RedesignShareRequest" component={ShareRequest} options={SHEET_OPTIONS} getId={requestIdOf} />
        <Stack.Screen name="RedesignCredentialDetail" component={CredentialDetail} />
      </Stack.Navigator>
    </ThemeProvider>
  );
}
