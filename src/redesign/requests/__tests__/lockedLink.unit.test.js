// A link that comes while the wallet is locked, or with the app closed: its sheet opens after the unlock. And one
// request sheet at a time: a link that comes while a request is open.
// Real: the Redux store and its sagas, the root stack, the lock screen with its password sheet, the Home shell and
// its sheet stack. Faked: iOS itself (mockIos), the screens that no link opens, the check of a password.
import React from 'react';
import {create} from 'react-test-renderer';
import {Provider} from 'react-redux';
import {NavigationContainer, createNavigationContainerRef} from '@react-navigation/native';

jest.mock('redux', () => jest.requireActual('redux'));
jest.mock('redux-saga', () => jest.requireActual('redux-saga'));
jest.mock('react-native-reanimated', () => {
  const {View, Text, ScrollView} = require('react-native');
  const named = {__esModule: true, default: {View, Text, ScrollView, createAnimatedComponent: c => c}, createAnimatedComponent: c => c, useSharedValue: value => ({value}), useAnimatedStyle: () => ({}), useAnimatedProps: () => ({}), useReducedMotion: () => false, Easing: {bezier: () => null}};
  return new Proxy(named, {get: (t, k) => (k in t ? t[k] : () => {}), has: () => true});
});
jest.mock('@callstack/liquid-glass', () => ({LiquidGlassView: () => null, isLiquidGlassSupported: false}));
// The old UI is not part of this.
jest.mock('../../../containers/RootStack/LoadingStackScreens/LoadingStackScreens', () => () => null);
jest.mock('../../../containers/RootStack/SignedInStackScreens/SignedInStackScreens', () => () => null);
jest.mock('../../../containers/RootStack/SignedOutStackScreens/SignedOutStackScreens', () => () => null);
jest.mock('../../../containers/RootStack/SignedOutNoKeyStackScreens/SignedOutNoKeyStackScreens', () => () => null);
// The old screens: they read the store, and with no request there they start again with a new Home (DeepLink.js).
jest.mock('../../../containers/RootStack/DeepLinkStackScreens/DeepLinkStackScreens', () => function DeepLink({navigation}) {
  const id = require('react-redux').useSelector(s => s.deeplink.id);
  require('react').useEffect(() => {
    if (id == null) navigation.dispatch(require('@react-navigation/native').CommonActions.reset({index: 0, routes: [{name: 'SignedInStack'}]}));
  }, [id, navigation]);
  return null;
});
jest.mock('../../../containers/DeepLink/LoginRequestInfo/LoginRequestInfo', () => () => null);
jest.mock('../../../containers/DeepLink/InvoiceInfo/InvoiceInfo', () => () => null);
// Screens that no link opens.
jest.mock('../../onboarding/OnboardingNavigator', () => () => null);
jest.mock('../../onboarding/RedesignSplash', () => () => null);
jest.mock('../../onboarding/screens/VerifyIdentity', () => () => null);
jest.mock('../../onboarding/screens/CreateValuId', () => () => null);
jest.mock('../../onboarding/screens/MakingValuId', () => () => null);
jest.mock('../../backup/BackupNavigator', () => () => null);
jest.mock('../../home/SettingsScreen', () => () => null);
jest.mock('../../home/ActivityScreen', () => () => null);
jest.mock('../../home/ValuIdSheet', () => () => null);
jest.mock('../../money/MoneyDetailsScreen', () => () => null);
jest.mock('../../money/CoinDetailScreen', () => () => null);
jest.mock('../../accounts/ManageAccounts', () => () => null);
jest.mock('../../accounts/SecurityScreen', () => () => null);
jest.mock('../../accounts/ChangePassword', () => () => null);
jest.mock('../../accounts/EditProfile', () => () => null);
jest.mock('../../credentials/CredentialDetail', () => () => null);
jest.mock('../../credentials/ScanRequest', () => () => null);
jest.mock('../../credentials/IdentityCheck', () => () => null);
jest.mock('../../accounts/ConnectedApps', () => ({__esModule: true, default: () => null, ConnectedApp: () => null}));
// Home, with one of its small sheets.
let mockSmallSheet;
jest.mock('../../home/HomeScreen', () => function Home() {
  const React = require('react');
  const [visible, setVisible] = React.useState(false);
  mockSmallSheet = setVisible;
  return React.createElement(require('../../components/Sheet').default, {visible, onClose: () => {}, title: 'Small', buttons: []});
});
jest.mock('../../credentials/CredentialsTab', () => () => null);
jest.mock('../../money/MoneyScreen', () => () => null);
jest.mock('../../accounts/AccountTab', () => () => null);
jest.mock('../../home/PlaceholderScreen', () => () => null);
jest.mock('../../accounts/AccountsContext', () => ({AccountsProvider: ({children}) => children, useAccounts: () => null}));
jest.mock('../../home/useProfileTabImages', () => ({useProfileTabImages: () => null}));
jest.mock('../../accounts/AccountUi', () => ({useShownProfile: () => ({name: 'A'})}));
jest.mock('../../components/OnboardingBackground', () => ({__esModule: true, default: () => null, useBackgroundControls: () => ({fadeTo: () => {}, setIconY: () => {}})}));
// What UIKit does with sheets (react-native-screens, RNSScreenStack.mm, setModalViewControllers): a new one is
// presented on the top one that is there, also when that belongs to another stack, and a sheet that goes takes every
// sheet above it with it. The stack of such a sheet then hears onDismissed.
const mockIos = {chain: [], appeared: []};
jest.mock('react-native-screens', () => {
  const React = require('react');
  const actual = jest.requireActual('react-native-screens');
  function Item(props) {
    const latest = React.useRef(props);
    latest.current = props;
    const sheet = props.stackPresentation === 'formSheet';
    React.useEffect(() => {
      if (!sheet) return undefined;
      const me = {id: props.screenId, dismissed: () => latest.current.onDismissed?.({nativeEvent: {dismissCount: 1}})};
      mockIos.chain.push(me);
      const timer = setTimeout(() => {
        if (!mockIos.chain.includes(me)) return;
        mockIos.appeared.push(me.id);
        latest.current.onAppear?.({});
      }, 60);
      return () => {
        clearTimeout(timer);
        const at = mockIos.chain.indexOf(me);
        if (at < 0) return;
        mockIos.chain.splice(at).slice(1).forEach(above => setTimeout(above.dismissed, 30));
      };
    }, [sheet, props.screenId]);
    return React.createElement(React.Fragment, null, props.children);
  }
  return {...actual, ScreenStack: ({children}) => children, ScreenStackItem: Item};
});
jest.mock('../../accounts/accountActions', () => ({
  ...jest.requireActual('../../accounts/accountActions'),
  // The order of initializeAccountData (actions/account/dispatchers/account.js): the session, a wait, Home.
  unlockWithPassword: async () => {
    const {default: store} = require('../../../store');
    store.dispatch({type: 'AUTHENTICATE_USER', activeAccount: mockAccount, sessionKey: 'k'});
    await new Promise(r => setTimeout(r, 40));
    store.dispatch({type: 'SIGN_IN_USER'});
    await new Promise(r => setTimeout(r, 10));
    return mockAccount;
  },
}));
const mockAccount = {id: 'A', accountHash: 'A', testnetOverrides: {VRSC: 'VRSCTEST'}, keys: {}, seeds: {}};
// The sheet: only its name on Home (as after its check) and its hold (requests/oneSheet.js).
let mockHolds = false;
const mockRemember = (...args) => require('../../credentials/credentialRequests').rememberRequest(...args);
function MockSheet({route}) {
  const {requestHex: hex} = route.params;
  require('../oneSheet').useHoldSheet(mockHolds, {hex});
  require('react').useEffect(() => mockRemember(hex, {kind: route.name === 'RedesignShareRequest' ? 'share' : 'signIn', title: 'kaffee@', body: 'Asks'}), [hex, route.name]);
  return null;
}
jest.mock('../RequestSheet', () => function Sheet(props) { return <MockSheet {...props} />; });
jest.mock('../../credentials/ShareRequest', () => function Sheet(props) { return <MockSheet {...props} />; });
jest.mock('../../credentials/ReceiveCredential', () => function Sheet(props) { return <MockSheet {...props} />; });

import store from '../../../store';
import RootStackScreens from '../../../containers/RootStack/RootStackScreens';
import {setDeeplinkUrl} from '../../../actions/actionCreators';
import {useSelector} from 'react-redux';
import {GenericRequest} from 'verus-typescript-primitives';
import {openRequests} from '../../credentials/credentialRequests';
import {find, hexOf, signInDetail} from '../testKit';

// Each test waits for real timers of the sheets.
jest.setTimeout(20000);
let count = 0;
const link = (detail = signInDetail({requestID: `login${(count += 1)}`})) => {
  const request = new GenericRequest({details: [detail]});
  request.setIsTestnet();
  return {url: request.toWalletDeeplinkUri(), hex: hexOf(request)};
};
// No act: it holds every render back until its end, and the order of the renders is what counts here.
beforeAll(() => { global.IS_REACT_ACT_ENVIRONMENT = false; });
const wait = (ms = 60) => new Promise(r => setTimeout(r, ms));
const send = action => (store.dispatch(action), wait());
const nav = createNavigationContainerRef();
const App = ({loading}) => <RootStackScreens hasAccount loading={loading} signedIn={useSelector(s => s.authentication.signedIn)} />;
let tree;
const show = async loading => {
  const app = <Provider store={store}><NavigationContainer ref={nav}><App loading={loading} /></NavigationContainer></Provider>;
  if (tree) tree.update(app);
  else tree = create(app);
  await wait(150);
};
const press = id => (find(tree, id).props.onPress(), wait());
// The request sheets of the open Home: the hex of each.
const sheets = () => nav.getRootState().routes.flatMap(r => r.state?.routes ?? []).filter(r => r.params?.requestHex).map(r => r.params.requestHex);

// The one sheet that iOS shows over Home, and the sheets in the state of the navigator: always the same.
const shown = () => mockIos.chain.map(c => c.id).filter(id => id.startsWith('Redesign')).length;
const rows = () => openRequests().filter(r => r.title).map(r => r.hex);

beforeEach(async () => {
  mockIos.chain.length = 0;
  mockHolds = false;
  store.dispatch({type: 'SET_ACCOUNTS', payload: {accounts: [mockAccount]}});
});
afterEach(async () => {
  await send({type: 'SIGN_OUT'});
  tree?.unmount();
  tree = null;
  await wait(1000);
});
const unlockWithPassword = async () => {
  await press('unlock-open-password');
  await wait(100);
  find(tree, 'unlock-password').props.onChangeText('secret');
  await wait();
  await press('unlock-submit');
  await wait(1500);
};
// Face ID or the passcode: no sheet of the app.
const unlock = async () => {
  await require('../../accounts/accountActions').unlockWithPassword();
  await wait(600);
};
const share = () => {
  const {UserDataRequestDetails, UserDataRequestOrdinalVDXFObject} = require('verus-typescript-primitives');
  return link(new UserDataRequestOrdinalVDXFObject({data: new UserDataRequestDetails({searchDataKey: []})}));
};

describe('a link from before the unlock', () => {
  it.each([['a sign-in', () => link()], ['a share', share]])('%s, and a password in the sheet of the lock screen: it opens, and stays', async (_, make) => {
    await show(false);
    const {url, hex} = make();
    await send(setDeeplinkUrl(url));
    expect(find(tree, 'unlock-body').props.children).toBe('Unlock to open the request.');
    await unlockWithPassword();
    expect([sheets(), shown(), rows()]).toEqual([[hex], 1, [hex]]);
  });

  it('with the app closed: the link comes before the first screen', async () => {
    await show(true);
    const {url, hex} = link();
    await send(setDeeplinkUrl(url));
    await show(false);
    await unlockWithPassword();
    expect([sheets(), shown()]).toEqual([[hex], 1]);
  });

  it('Face ID: no sheet of the lock screen is in the way, and it opens at once', async () => {
    await show(false);
    const {url, hex} = link();
    await send(setDeeplinkUrl(url));
    await unlock();
    expect([sheets(), shown()]).toEqual([[hex], 1]);
  });

  it('the unlock comes before the link was read', async () => {
    await show(false);
    const {url, hex} = link();
    store.dispatch(setDeeplinkUrl(url));
    await unlock();
    expect([sheets(), shown()]).toEqual([[hex], 1]);
  });

  it('two links while it is locked: both open, one after the other', async () => {
    await show(false);
    const [first, second] = [link(), link()];
    await send(setDeeplinkUrl(first.url));
    await send(setDeeplinkUrl(second.url));
    await unlock();
    await wait(300);
    expect([sheets(), shown()]).toEqual([[second.hex], 1]);
    expect(rows().sort()).toEqual([first.hex, second.hex].sort());
  });

  it('two links in one moment: the second one waits until the first one was read', async () => {
    const {updateDeeplinkUrl} = require('../../../actions/actions/deeplink/dispatchers/deeplinkListener');
    await show(false);
    await unlock();
    const [first, second] = [link(), link()];
    updateDeeplinkUrl(first.url);
    updateDeeplinkUrl(second.url);
    await wait(500);
    expect(sheets()).toEqual([second.hex]);
    expect(rows().sort()).toEqual([first.hex, second.hex].sort());
  });

  it('a lock ends the turn of a link that waited for another one: the next profile never gets it', async () => {
    const {updateDeeplinkUrl} = require('../../../actions/actions/deeplink/dispatchers/deeplinkListener');
    await show(false);
    await unlock();
    updateDeeplinkUrl(link().url);
    updateDeeplinkUrl(link().url);
    await Promise.resolve();
    store.dispatch({type: 'SIGN_OUT'});
    await wait(1000);
    await unlock();
    expect([sheets(), store.getState().deeplink.url]).toEqual([[], null]);
    // The same for links that came while it was locked, once it was open.
    store.dispatch({type: 'SIGN_OUT'});
    await wait(1000);
    updateDeeplinkUrl(link().url);
    updateDeeplinkUrl(link().url);
    await Promise.resolve();
    store.dispatch({type: 'AUTHENTICATE_USER', activeAccount: mockAccount, sessionKey: 'k'});
    store.dispatch({type: 'SIGN_IN_USER'});
    store.dispatch({type: 'SIGN_OUT'});
    await wait(1000);
    await unlock();
    expect([sheets(), store.getState().deeplink.url]).toEqual([[], null]);
  });

  it('a session that ends before its Home came: the link does not open in the next one', async () => {
    await show(false);
    await send(setDeeplinkUrl(link().url));
    store.dispatch({type: 'AUTHENTICATE_USER', activeAccount: mockAccount, sessionKey: 'k'});
    store.dispatch({type: 'SIGN_IN_USER'});
    store.dispatch({type: 'SIGN_OUT'});
    await wait(300);
    await unlock();
    expect(sheets()).toEqual([]);
  });

  it('another profile opens with no lock between: a link that waits its turn ends', async () => {
    const {updateDeeplinkUrl} = require('../../../actions/actions/deeplink/dispatchers/deeplinkListener');
    await show(false);
    await unlock();
    // The first one is still being read (the question "Open in Valu Mobile?").
    const handler = jest.spyOn(require('../../../utils/deeplink/isDeeplinkHandlerInstalled'), 'isDeeplinkHandlerInstalled').mockImplementation(() => new Promise(() => {}));
    updateDeeplinkUrl(link().url);
    await wait();
    const second = link();
    updateDeeplinkUrl(second.url);
    store.dispatch({type: 'AUTHENTICATE_USER', activeAccount: {...mockAccount, id: 'B', accountHash: 'B'}, sessionKey: 'k'});
    handler.mockRestore();
    await wait(300);
    expect([sheets(), store.getState().deeplink]).toMatchObject([[], {url: null, id: null, parsingUrl: false}]);
  });

  it('the question "Open in Valu Mobile?" is open: the next link waits for the answer', async () => {
    const {Alert} = require('react-native');
    const {updateDeeplinkUrl} = require('../../../actions/actions/deeplink/dispatchers/deeplinkListener');
    const {VALU_MOBILE_GENERIC_REQUEST_HANDLER_ID} = require('verus-typescript-primitives');
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    const handler = jest.spyOn(require('../../../utils/deeplink/isDeeplinkHandlerInstalled'), 'isDeeplinkHandlerInstalled').mockResolvedValue(true);
    const read = jest.spyOn(GenericRequest, 'fromWalletDeeplinkUri');
    await show(false);
    await unlock();
    const [first, second] = [link(), link()];
    // The first one prefers the other app (asked once; its bytes stay as they are).
    read.mockImplementationOnce(uri => {
      read.mockRestore();
      const request = GenericRequest.fromWalletDeeplinkUri(uri);
      request.hasPreferredHandler = () => delete request.hasPreferredHandler;
      return Object.assign(request, {preferredHandler: VALU_MOBILE_GENERIC_REQUEST_HANDLER_ID});
    });
    updateDeeplinkUrl(first.url);
    updateDeeplinkUrl(second.url);
    await wait(3400);
    expect([alert.mock.calls.length, sheets()]).toEqual([1, []]);
    alert.mock.calls[0][2][0].onPress();
    await wait(400);
    expect(rows().sort()).toEqual([first.hex, second.hex].sort());
    [alert, handler].forEach(m => m.mockRestore());
  });

  it('an app start without a link takes nothing from a link that came meanwhile', async () => {
    const {updateDeeplinkUrl} = require('../../../actions/actions/deeplink/dispatchers/deeplinkListener');
    await show(false);
    await unlock();
    const {url, hex} = link();
    updateDeeplinkUrl(url);
    updateDeeplinkUrl(null);
    await wait(300);
    expect(sheets()).toEqual([hex]);
  });

  it('the profile is removed on the lock screen: its links go too', async () => {
    const {updateDeeplinkUrl} = require('../../../actions/actions/deeplink/dispatchers/deeplinkListener');
    const {clearPendingDeeplink} = require('../../accounts/accountActions');
    await show(false);
    await send(setDeeplinkUrl(link().url));
    updateDeeplinkUrl(link().url);
    clearPendingDeeplink();
    await wait(200);
    await unlock();
    expect(sheets()).toEqual([]);
  });

  it('a link that cannot be read leaves the way free for the next one', async () => {
    const error = jest.spyOn(console, 'error').mockImplementation(() => {});
    await show(false);
    await send(setDeeplinkUrl('verus://1/broken'));
    expect(store.getState().deeplink).toMatchObject({url: null, parsingUrl: false});
    error.mockRestore();
  });

  it('iOS takes the sheet away before it was on the screen: it opens once more, and only once', async () => {
    await show(false);
    const {url, hex} = link();
    await send(setDeeplinkUrl(url));
    await require('../../accounts/accountActions').unlockWithPassword();
    const drop = async () => {
      for (let i = 0; i < 100 && !shown(); i++) await wait(5);
      mockIos.chain.pop()?.dismissed();
      await wait(20);
    };
    await drop();
    await wait(300);
    expect([sheets(), shown()]).toEqual([[hex], 1]);
    // The user swipes it down: it stays closed.
    await drop();
    await wait(300);
    expect([sheets(), shown()]).toEqual([[], 0]);
  });

  it('a link with a key opens too, and the key reaches no storage and no row', async () => {
    const {SpendableKeyDetails, SpendableKeyDetailsOrdinalVDXFObject} = require('verus-typescript-primitives');
    const AsyncStorage = require('@react-native-async-storage/async-storage');
    const keychain = require('react-native-keychain');
    const pending = jest.spyOn(require('../../../utils/deeplink/pendingDeeplinkStorage'), 'savePendingDeeplinkRequest');
    const key = Buffer.alloc(32, 7);
    await show(false);
    const {url, hex} = link(new SpendableKeyDetailsOrdinalVDXFObject({data: new SpendableKeyDetails({data: key})}));
    await send(setDeeplinkUrl(url));
    await unlockWithPassword();
    expect([sheets(), shown()]).toEqual([[hex], 1]);
    expect(pending).not.toHaveBeenCalled();
    expect(openRequests()).toEqual([]);
    const written = JSON.stringify([AsyncStorage.setItem.mock.calls, AsyncStorage.multiSet.mock.calls, keychain.setGenericPassword.mock.calls, keychain.setInternetCredentials.mock.calls]);
    for (const text of [key.toString('hex'), key.toString('base64'), hex, url]) expect(written).not.toContain(text);
    // Closed: the key is in no state of the app either.
    nav.goBack();
    await wait(200);
    const left = JSON.stringify([store.getState().deeplink, nav.getRootState()]);
    for (const text of [key.toString('hex'), hex, url]) expect(left).not.toContain(text);
    pending.mockRestore();
  });
});

describe('a link while a request sheet is open', () => {
  const openFirst = async () => {
    await show(false);
    await unlock();
    const first = link();
    await send(setDeeplinkUrl(first.url));
    await wait(200);
    expect([sheets(), shown()]).toEqual([[first.hex], 1]);
    return first;
  };

  it('the new one takes its place, and the first one stays as a row on Home', async () => {
    const first = await openFirst();
    const second = share();
    await send(setDeeplinkUrl(second.url));
    await wait(200);
    expect([sheets(), shown()]).toEqual([[second.hex], 1]);
    expect(rows().sort()).toEqual([first.hex, second.hex].sort());
    // Closed: Home, not the first sheet.
    nav.goBack();
    await wait(200);
    expect([sheets(), shown()]).toEqual([[], 0]);
  });

  it('the open sheet is busy: the new one waits, and opens when that is done', async () => {
    mockHolds = true;
    const first = await openFirst();
    const second = link();
    await send(setDeeplinkUrl(second.url));
    await wait(200);
    expect([sheets(), shown()]).toEqual([[first.hex], 1]);
    mockHolds = false;
    nav.goBack();
    await wait(300);
    expect([sheets(), shown()]).toEqual([[second.hex], 1]);
  });

  it('the same link again: the sheet stays', async () => {
    const first = await openFirst();
    await send(setDeeplinkUrl(first.url));
    await wait(200);
    expect([sheets(), shown()]).toEqual([[first.hex], 1]);
  });

  it('two links while the open sheet is busy: none is lost', async () => {
    mockHolds = true;
    const first = await openFirst();
    const second = link();
    const third = link();
    await send(setDeeplinkUrl(second.url));
    await send(setDeeplinkUrl(third.url));
    await wait(100);
    expect(sheets()).toEqual([first.hex]);
    nav.goBack();
    await wait(300);
    expect([sheets(), shown()]).toEqual([[second.hex], 1]);
    nav.goBack();
    await wait(300);
    expect([sheets(), shown()]).toEqual([[third.hex], 1]);
  });

  it('the same link while its own sheet is busy: it does not open a second time after it', async () => {
    mockHolds = true;
    const first = await openFirst();
    await send(setDeeplinkUrl(first.url));
    await wait(100);
    nav.goBack();
    await wait(300);
    expect([sheets(), shown()]).toEqual([[], 0]);
  });

  it('the same link again, then a swipe down: it stays closed', async () => {
    const first = await openFirst();
    await send(setDeeplinkUrl(first.url));
    await wait(100);
    mockIos.chain.pop().dismissed();
    await wait(300);
    expect([sheets(), shown()]).toEqual([[], 0]);
  });

  it('a lock forgets the links that wait', async () => {
    mockHolds = true;
    await openFirst();
    await send(setDeeplinkUrl(link().url));
    await send({type: 'SIGN_OUT'});
    mockHolds = false;
    await wait(1000);
    await unlock();
    expect([sheets(), shown()]).toEqual([[], 0]);
  });

  it('a small sheet of Home is open: the link waits until it is gone, so it cannot take the request away', async () => {
    await show(false);
    await unlock();
    mockSmallSheet(true);
    await wait(200);
    const {url, hex} = link();
    await send(setDeeplinkUrl(url));
    await wait(200);
    expect(sheets()).toEqual([]);
    mockSmallSheet(false);
    // This iOS reports no end of a slide in, so the sheet counts as leaving for its longest time.
    await wait(1700);
    expect([sheets(), shown()]).toEqual([[hex], 1]);
  });

  it.each([['before', true], ['after', false]])('a request of the old screens that came %s a new one: each has its turn', async (_, oldFirst) => {
    mockHolds = true;
    await openFirst();
    const second = link();
    const old = () => send(setDeeplinkUrl(link().url, {fqnToAutoLink: 'alice@'}));
    if (oldFirst) await old();
    await send(setDeeplinkUrl(second.url));
    if (!oldFirst) await old();
    mockHolds = false;
    nav.goBack();
    await wait(400);
    // The new one is a row on Home when the old one took its place.
    expect(nav.getCurrentRoute().name).toBe('DeepLink');
    if (!oldFirst) expect(rows()).toContain(second.hex);
    // As the old screens end: a new Home.
    nav.reset({index: 0, routes: [{name: 'SignedInStack'}]});
    await wait(400);
    expect(sheets()).toEqual(oldFirst ? [second.hex] : []);
  });

  it('a link that comes over an old screen: the ones that waited longer go first, and none is lost', async () => {
    mockHolds = true;
    await openFirst();
    const [second, third] = [link(), link()];
    await send(setDeeplinkUrl(link().url, {fqnToAutoLink: 'alice@'}));
    await send(setDeeplinkUrl(second.url));
    mockHolds = false;
    nav.goBack();
    await wait(300);
    expect(nav.getCurrentRoute().name).toBe('DeepLink');
    await send(setDeeplinkUrl(third.url));
    await wait(300);
    expect(sheets()).toEqual([third.hex]);
    // A new Home reads its rows again from the profile: here only what it opened itself.
    expect(rows()).toEqual([third.hex, second.hex]);
  });

  it('another profile opens while Home stays (Add profile): the sheet of the old one closes, with its hold', async () => {
    mockHolds = true;
    await openFirst();
    // An Android sheet that is locked by its action refuses a POP.
    const pop = jest.fn();
    nav.addListener('__unsafe_action__', e => e.data.action.type === 'POP' && pop());
    store.dispatch({type: 'AUTHENTICATE_USER', activeAccount: {...mockAccount, id: 'B', accountHash: 'B'}, sessionKey: 'k'});
    await wait(300);
    expect([sheets(), shown(), require('../oneSheet').sheetIsHeld()]).toEqual([[], 0, false]);
    expect(pop).not.toHaveBeenCalled();
  });

  it('a request of the old screens: the open sheet closes first', async () => {
    const first = await openFirst();
    // "Link this ID" of a service notification.
    await send(setDeeplinkUrl(link().url, {fqnToAutoLink: 'alice@'}));
    await wait(200);
    expect([sheets(), shown(), nav.getCurrentRoute().name]).toEqual([[], 0, 'DeepLink']);
    expect(rows()).toEqual([first.hex]);
  });
});
