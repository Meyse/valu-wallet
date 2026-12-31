// New Home shell: five tabs (Home, Credentials, Money, Agents, Account) and the screens they open.
// The account switcher (accounts/AccountsContext.js) wraps the stack: its sheets open from the tab
// bar, the Account tab and Manage profiles.
// iOS: the system tab bar (react-native-screens), which is Liquid Glass on iOS 26.
// Android: the Material 3 navigation bar (AndroidTabBar.js).
// The credential sheets (Receive Credential, Share Request) are system sheets from a native stack
// around the JS stack (components/nativeSheet.js). Scan QR: a system sheet on iOS, a full-screen
// page of the JS stack on Android (DESIGN.md, Platform: Android).
import React, {useEffect, useLayoutEffect, useMemo, useRef, useState} from 'react';
import {Platform, StatusBar} from 'react-native';
import {CardStyleInterpolators, TransitionPresets, createStackNavigator} from '@react-navigation/stack';
import {ThemeProvider, useTheme} from '@react-navigation/native';
import {createBottomTabNavigator} from '@react-navigation/bottom-tabs';
import {createNativeBottomTabNavigator} from '@react-navigation/bottom-tabs/unstable';
import {createNativeStackNavigator} from '@react-navigation/native-stack';
import {linkSheetListeners, useDeeplinkForward} from '../state/useDeeplinkForward';
import {useBarStyle, useColors, useScheme} from '../theme/theme';
import {NATIVE_SHEET, SYSTEM_BAR} from '../components/nativeSheet';
import {SheetHost} from '../components/systemSheet';
import {SharedBack} from '../components/Layout';
import {androidPageOptions, useReduceMotion} from '../components/stackMotion';
import {HOME_PREVIEW, PreviewStackState, usePreviewController} from '../components/usePredictiveBack';
import BackupNavigator from '../backup/BackupNavigator';
import AndroidTabBar from './AndroidTabBar';
import HomeScreen from './HomeScreen';
import PlaceholderScreen from './PlaceholderScreen';
import SettingsScreen from './SettingsScreen';
import MoneyScreen from '../money/MoneyScreen';
import MoneyDetailsScreen from '../money/MoneyDetailsScreen';
import CoinDetailScreen from '../money/CoinDetailScreen';
import {useSelector} from 'react-redux';
import {iosTabIcon} from './tabs';
import {useProfileTabImages} from './useProfileTabImages';
import {AccountsProvider} from '../accounts/AccountsContext';
import AccountTab from '../accounts/AccountTab';
import ManageAccounts from '../accounts/ManageAccounts';
import SecurityScreen from '../accounts/SecurityScreen';
import ChangePassword from '../accounts/ChangePassword';
import ConnectedApps, {ConnectedApp} from '../accounts/ConnectedApps';
import PrivateAddressScreen from '../privateAddress/PrivateAddressScreen';
import {accountInitial} from '../accounts/accountList';
import {useShownProfile} from '../accounts/AccountUi';
import OnboardingNavigator from '../onboarding/OnboardingNavigator';
import CredentialsTab from '../credentials/CredentialsTab';
import CredentialDetail from '../credentials/CredentialDetail';
import ActivityScreen from './ActivityScreen';
import ReceiveCredential from '../credentials/ReceiveCredential';
import ShareRequest from '../credentials/ShareRequest';
import RequestSheet from '../requests/RequestSheet';
import {REQUEST_ROUTE} from '../requests/registry';
import ScanRequest from '../credentials/ScanRequest';
import {refreshBiometry} from '../logic/biometryCache';
import {clearRequests, useKeptRequests} from '../credentials/credentialRequests';
import EditProfile from '../accounts/EditProfile';
import DoneHost from '../transfer/DoneHost';
import {TRANSFER_ROUTE} from '../transfer/openTransfer';
import TransferSheet from '../transfer/TransferSheet';
import CreateValuId from '../onboarding/screens/CreateValuId';
import MakingValuId from '../onboarding/screens/MakingValuId';
import {MAKING_VALU_ID_ROUTE} from '../credentials/valuIdRow';
import IdentityCheck from '../credentials/IdentityCheck';
import VerifyIdentity from '../onboarding/screens/VerifyIdentity';
import ValuIdSheet from './ValuIdSheet';
import {IDENTITY_INTRO_SHEET} from '../credentials/identityRow';

const IS_IOS = Platform.OS === 'ios';
const Tab = IS_IOS ? createNativeBottomTabNavigator() : createBottomTabNavigator();
const Stack = createStackNavigator();
const SheetStack = createNativeStackNavigator();
const requestIdOf = ({params}) => params?.requestHex ?? params?.jobId;

const TAB_NAMES = ['Home', 'Credentials', 'Money', 'Agents', 'Account'];
// The shown tab names. The route keeps the name "Account"; the user sees "Profile" (Max, 2026-12-14).
const TAB_TITLES = {Account: 'Profile'};

// profileImages: the look of the open profile for the Profile tab (useProfileTabImages), or null.
// The title "Profile" stays: VoiceOver reads it for the image icon.
const iosOptions = (name, initial, profileImages) => ({
  title: TAB_TITLES[name] ?? name,
  // The library calls this with focused true and false (@react-navigation/bottom-tabs 7.22, unstable native tabs).
  tabBarIcon: ({focused}) => iosTabIcon(name, initial, focused, profileImages),
});

// Home starts again for each account: nothing of one account (backup card, welcome card) shows
// while the next one loads.
function HomeOfOpenAccount(props) {
  const accountHash = useSelector(state => state.authentication.activeAccount?.accountHash);
  return <HomeScreen key={accountHash ?? 'none'} {...props} />;
}

const TAB_SCREENS = {Home: HomeOfOpenAccount, Credentials: CredentialsTab, Money: MoneyScreen, Account: AccountTab};

const AddAccount = props => <OnboardingNavigator {...props} mode="add" />;
const VerifyIdentitySheet = props => <VerifyIdentity {...props} mode="sheet" />;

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
// Reduce Motion / Remove animations: Backup opens and closes at once (accessibility rule 11).
const BACKUP_OPTIONS_STILL = {...BACKUP_OPTIONS, transitionSpec: {open: OPEN_AT_ONCE, close: OPEN_AT_ONCE}};

// Credential sheets (Figma: sheets over Home).
// iOS: the system sheet at full height, with the system grabber; a swipe down closes it and runs
// the same leave logic as X and Back (the screens' beforeRemove listeners). The sheet colour
// of the design (the token sheetTall; white in the light set). iOS 26 dims the screen behind a sheet and
// does not move it back; the dim follows the system style of the phone (DESIGN.md, decision of
// 2026-12-11).
const iosSheetOptions = colors => ({
  headerShown: false,
  presentation: 'formSheet',
  sheetAllowedDetents: [1.0],
  sheetGrabberVisible: true,
  contentStyle: {backgroundColor: colors.sheetTall},
});
// Android: the Material 3 modal bottom sheet. The system draws the 28 top corners and the scrim;
// a drag down and Back close it and run the same leave logic. Detent 1.0 is the full
// height below the status bar, as the Android photo picker: react-native-screens takes the system
// top inset off the height it multiplies (sheetShouldOverflowTopInset stays false from API 35), so the sheet
// never goes under the status bar, so no scrim strip is left above a tall sheet to tap: it closes with
// the X, a drag down and Back. The screen draws the drag handle (credentials/SheetScreen.js).
const androidSheetOptions = colors => ({
  headerShown: false,
  presentation: 'formSheet',
  sheetAllowedDetents: [1.0],
  sheetCornerRadius: 28,
  contentStyle: {backgroundColor: colors.sheetTall},
  // Android 14 and older (API 34): the app is not edge-to-edge, the window insets never reach the
  // ScreenStack and react-native-screens postpones the enter transition for ever (no sheet shows).
  // From API 35 the postponing ends by itself; the option stays off there, so detent 1.0 keeps the
  // top inset off the height (above).
  ...(Platform.OS === 'android' && Platform.Version < 35 ? {sheetShouldOverflowTopInset: true} : null),
});
const sheetOptions = IS_IOS ? iosSheetOptions : androidSheetOptions;
// iOS 26 and later: the sheets of SheetScreen have the system navigation bar from their first
// frame (the screen sets the title and the buttons). The bar is clear: the content scrolls behind
// it and the system draws its scroll edge effect.
const BAR_SHEET_OPTIONS = SYSTEM_BAR ? {headerShown: true, headerTransparent: true, headerShadowVisible: false, title: ''} : undefined;

// The credential sheets. One screen per request: a new request opens its own sheet and never
// changes an open one.
function credentialSheets(colors) {
  return (
    <SheetStack.Group screenOptions={sheetOptions(colors)}>
      {NATIVE_SHEET ? <SheetStack.Screen name="RedesignScanRequest" component={ScanRequest} /> : null}
      <SheetStack.Screen name="RedesignReceiveCredential" component={ReceiveCredential} getId={requestIdOf} options={BAR_SHEET_OPTIONS} />
      {/* Share Request: no bar of its own. On iOS 26 and later its pages are a native stack inside
          the sheet (All fields, Requester), and each page has the system bar (ShareRequest.js). */}
      <SheetStack.Screen name="RedesignShareRequest" component={ShareRequest} getId={requestIdOf} />
      {/* Every other request type (requests/registry.js), with its pages as Share Request has them. */}
      <SheetStack.Screen name={REQUEST_ROUTE} component={RequestSheet} getId={requestIdOf} />
      {/* The credential view: the user looks at one card and goes back. */}
      <SheetStack.Screen name="RedesignCredentialDetail" component={CredentialDetail} options={BAR_SHEET_OPTIONS} />
      {/* Edit profile (Max 2026-12-17): iOS the full-height system sheet with Cancel and Done in the
          system bar; Android a full-screen page of the main stack (MainStack). */}
      {NATIVE_SHEET ? <SheetStack.Screen name="RedesignEditProfile" component={EditProfile} options={BAR_SHEET_OPTIONS} /> : null}
      {/* Send and Convert (Max 2026-12-31): iOS the full-height system sheet, with a native stack of its own
          inside it; Android a full-screen page of the main stack (MainStack). */}
      {NATIVE_SHEET ? <SheetStack.Screen name={TRANSFER_ROUTE} component={TransferSheet} /> : null}
      {/* The tall Valu ID sheet (Max 2026-12-18): three slides and the state of the profile's Valu
          ID, opened by the Home Valu ID row (offer, registering, taking longer). */}
      <SheetStack.Screen name="RedesignValuIdSheet" component={ValuIdSheet} options={BAR_SHEET_OPTIONS} />
      {/* The tall sheet "Get your HumanPass" (Max 2026-12-18): the onboarding intro with its glow,
          in the form of the Valu ID sheet. The Home identity check row opens it (a state that
          starts a check), and the "Making your Valu ID" page raises it over Home (CreateValuId, then). */}
      <SheetStack.Screen name={IDENTITY_INTRO_SHEET} component={VerifyIdentitySheet} options={BAR_SHEET_OPTIONS} />
    </SheetStack.Group>
  );
}

// The ring of the selected Profile tab: the colour of the selected tab's label (Max, 2026-12-16).
const IOS_TAB_ACTIVE = 'accent'; // a token name

function Tabs() {
  const colors = useColors();
  const shown = useShownProfile();
  const initial = accountInitial(shown.name);
  // iOS: the look drawn into images; Android draws it live (AndroidTabBar.js).
  const profileImages = useProfileTabImages(IS_IOS ? shown : null, colors[IOS_TAB_ACTIVE]);
  // iOS 26: when the Profile image arrives after the bar is on screen (the files are made after
  // the first render), UIKit lays the other labels out wrong ("Cre...", "Age...", sitting low).
  // The bar is built again each time the Profile tab changes between the letter and the image.
  // A new look (image to image) needs no rebuild.
  const hasImages = Boolean(profileImages);
  const [barState, setBarState] = useState({hasImages, build: 0});
  if (barState.hasImages !== hasImages) setBarState({hasImages, build: barState.build + 1});
  return (
    <Tab.Navigator
      key={barState.build}
      screenOptions={
        IS_IOS
          ? {headerShown: false, tabBarActiveTintColor: colors[IOS_TAB_ACTIVE], tabBarInactiveTintColor: colors.textSecondary}
          : {headerShown: false, sceneStyle: {backgroundColor: colors.surface}}
      }
      tabBar={IS_IOS ? undefined : props => <AndroidTabBar {...props} />}>
      {TAB_NAMES.map(name => (
        <Tab.Screen
          key={name}
          name={name}
          component={TAB_SCREENS[name] ?? PlaceholderScreen}
          options={IS_IOS ? iosOptions(name, initial, profileImages) : {title: TAB_TITLES[name] ?? name}}
        />
      ))}
    </Tab.Navigator>
  );
}

// Gives the navigation of the sheet stack to the screen around it.
function StackRef({target, stack, children}) {
  useLayoutEffect(() => {
    target.current = stack;
  }, [target, stack]);
  return children;
}

export default function HomeShell({navigation}) {
  const colors = useColors();
  // Requests open their sheets (requests/registry.js; credentials/ for an offer and a share).
  const sheets = useRef(null);
  useDeeplinkForward(navigation, {redesignRequests: true, sheets});
  // Open requests and shared Activity: kept per profile (encrypted), read again for each session of
  // the open profile; the memory of a session ends with a lock or a sign-out.
  useKeptRequests();
  // The pay buttons show the phone's biometry in their first frame (logic/biometryCache.js). Unlock and onboarding
  // read it; a switch from the old wallet UI comes here without either.
  useEffect(() => {
    refreshBiometry();
  }, []);
  useEffect(() => clearRequests, []);
  const theme = useTheme();
  // The navigator theme of the new Home (the old wallet UI has a light one of its own).
  const dark = useScheme() === 'dark';
  const homeTheme = useMemo(
    () => ({
      ...theme,
      dark,
      colors: {...theme.colors, background: colors.surface, card: colors.surface, text: colors.text, border: colors.borderSubtle, primary: colors.accent},
    }),
    [theme, colors, dark],
  );
  return (
    <ThemeProvider value={homeTheme}>
      <StatusBar barStyle={useBarStyle()} />
      {/* Android: the in-app sheets of every screen of the new Home (components/systemSheet.js). */}
      <SheetHost>
        <SheetStack.Navigator
          screenOptions={{headerShown: false}}
          screenListeners={linkSheetListeners}
          layout={({children, navigation: stack}) => (
            <StackRef target={sheets} stack={stack}>
              {children}
            </StackRef>
          )}>
          <SheetStack.Screen name="RedesignMain" component={MainStack} />
          {credentialSheets(colors)}
        </SheetStack.Navigator>
      </SheetHost>
    </ThemeProvider>
  );
}

// HOME_PREVIEW: the back gesture preview, Android 16+ (components/predictiveBack.js); null elsewhere.
const ANDROID_PAGE = androidPageOptions(false, HOME_PREVIEW);
const ANDROID_PAGE_STILL = androidPageOptions(true, HOME_PREVIEW);
// iOS Reduce Motion: a pushed page fades in and out instead of the slide (accessibility rule 11).
// The fade keeps the shift as an animated value that is always 0. When the setting is switched on
// while a page is open, the page under it has a shift from the slide (about 40 pt to the left)
// that runs on the native side; a plain 0 does not reach the native view, an animated 0 does.
const ZERO = {inputRange: [0, 1], outputRange: [0, 0]};
const forFadeIOS = props => {
  const {cardStyle} = CardStyleInterpolators.forFadeFromCenter(props);
  const progress = props.next ? props.next.progress : props.current.progress;
  return {cardStyle: {...cardStyle, transform: [{translateX: progress.interpolate(ZERO)}]}};
};
const IOS_PAGE_STILL = {cardStyleInterpolator: forFadeIOS};

// Every screen of the new Home. Android: also Scan QR, a full-screen page with the platform motion.
// iOS: one fixed glass back button above the stack (SharedBack); each pushed screen gives it its
// icon and action through BackButton or TopBar (DESIGN.md, Platform: iOS). Backup and Add profile
// give theirs to it too.
// Android: each page opens with the page motion of Android 17 (fade and grow, stackMotion.js).
// Android 16+: a back swipe previews the page's close (components/predictiveBack.js).
// iOS: the default slide; a fade with Reduce Motion.
// Reduce Motion (iOS) and Remove animations (Android) are followed also when they change while the
// app runs: React Navigation keeps a card's style until its interpolator changes (stackMotion.js).
function MainStack() {
  const reduceMotion = useReduceMotion();
  const {controller: preview, screenLayout} = usePreviewController(HOME_PREVIEW, reduceMotion);
  const colors = useColors();
  const pageOptions = IS_IOS ? (reduceMotion ? IOS_PAGE_STILL : null) : reduceMotion ? ANDROID_PAGE_STILL : ANDROID_PAGE;
  const screenOptions = {headerShown: false, cardStyle: {backgroundColor: colors.surface}, ...pageOptions};
  return (
    <SharedBack>
      <Stack.Navigator
        screenOptions={screenOptions}
        screenLayout={screenLayout}
        layout={({children, state, descriptors, navigation: stack}) => (
          <AccountsProvider navigation={stack}>
            {preview ? <PreviewStackState controller={preview} state={state} descriptors={descriptors} /> : null}
            {children}
            <DoneHost navigation={stack} />
          </AccountsProvider>
        )}>
        <Stack.Screen name="RedesignTabs" component={Tabs} />
        <Stack.Screen name="RedesignSettings" component={SettingsScreen} />
        <Stack.Screen name="RedesignMoneyDetails" component={MoneyDetailsScreen} />
        <Stack.Screen name="RedesignCoin" component={CoinDetailScreen} />
        <Stack.Screen name="RedesignBackup" component={BackupNavigator} options={reduceMotion ? BACKUP_OPTIONS_STILL : BACKUP_OPTIONS} />
        <Stack.Screen name="RedesignManageAccounts" component={ManageAccounts} />
        <Stack.Screen name="RedesignSecurity" component={SecurityScreen} />
        <Stack.Screen name="RedesignChangePassword" component={ChangePassword} />
        {/* Profile, Connected apps: the apps, and above it one app with its phones and storage. */}
        <Stack.Screen name="RedesignConnectedApps" component={ConnectedApps} />
        <Stack.Screen name="RedesignConnectedApp" component={ConnectedApp} />
        <Stack.Screen name="RedesignPrivateAddress" component={PrivateAddressScreen} />
        {NATIVE_SHEET ? null : <Stack.Screen name="RedesignEditProfile" component={EditProfile} />}
        {NATIVE_SHEET ? null : <Stack.Screen name={TRANSFER_ROUTE} component={TransferSheet} />}
        <Stack.Screen name="RedesignAddAccount" component={AddAccount} options={{gestureEnabled: false}} />
        {NATIVE_SHEET ? null : <Stack.Screen name="RedesignScanRequest" component={ScanRequest} />}
        <Stack.Screen name="RedesignActivity" component={ActivityScreen} />
        <Stack.Screen name="RedesignIdentityCheck" component={IdentityCheck} />
        {/* "Choose another Valu ID" of the Home Valu ID row (the ID was not made), and "Create your
            free Valu ID" of the Valu ID sheet and of the identity check row's sheet: Create your
            Valu ID in retry mode; the claim starts there and the page goes back to Home (from the
            identity check row, param then: it is replaced by "Making your Valu ID", which leads to
            Home and the tall sheet "Get your HumanPass"). */}
        <Stack.Screen name="RedesignChooseValuId" component={CreateValuId} initialParams={{retry: true}} />
        <Stack.Screen name={MAKING_VALU_ID_ROUTE} component={MakingValuId} />
      </Stack.Navigator>
    </SharedBack>
  );
}
