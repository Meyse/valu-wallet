// Same deeplink hand-off as the old root stacks (SignedOutStackScreens and friends): a parsed
// deeplink opens the DeepLink route on the root stack. The request types of the new design open their
// sheets instead (requests/registry.js says which), without the old "experimental requests" setting.
// A type that has no new sheet yet keeps the old screens.
// redesignRequests (Home): the new sheets open here, one at a time (requests/oneSheet.js).
// waiting (the lock screen and the first setup): a request with a new sheet stays in the store, and Home
// opens it after the unlock or the setup. Returns true while one waits.
import {useEffect, useMemo, useRef, useState} from 'react';
import {StackActions} from '@react-navigation/native';
import {useDispatch, useSelector, useStore} from 'react-redux';
import {setDeeplinkUrl} from '../../actions/actionCreators';
import {NATIVE_SHEET} from '../components/nativeSheet';
import {whenNoSheet} from '../components/systemSheet';
import {rememberRequest, ROUTE_FOR_KIND} from '../credentials/credentialRequests';
import {sheetIsHeld, useSheetIsHeld} from '../requests/oneSheet';
import {REQUEST_ROUTE, routeForDeeplink} from '../requests/registry';

// The parser drops the result of a link when the session changes (sagas/deeplink.js): a link still being
// parsed at the unlock, or at the end of the setup, is parsed again by the Home that comes then.
let cameFromWaiting = false;

const REQUEST_ROUTES = [REQUEST_ROUTE, ...Object.values(ROUTE_FOR_KIND)];
// The open request sheet and the stack it is in (home/HomeShell.js, SheetStack), or null.
const openSheetOf = navigation => {
  const stack = navigation.getState?.()?.routes.find(r => r.name === 'SignedInStack')?.state;
  const route = stack?.routes.findLast(r => REQUEST_ROUTES.includes(r.name));
  return route ? {route, stack} : null;
};

// The sheets live in the HomeShell stack (root route SignedInStack).
function openRequestSheet(navigation, {route, params}) {
  const open = openSheetOf(navigation);
  if (open && open.route.params?.requestHex !== params.requestHex) {
    navigation.dispatch({...StackActions.replace(route, params), source: open.route.key, target: open.stack.key});
  } else navigation.navigate('SignedInStack', {screen: route, params});
}

// The sheet of a link that has not appeared yet: {hex, reopen}. A link is handed over once, so a sheet that iOS takes
// away before it was on the screen would be lost: it opens once more. In memory only.
let opening = null;
// For the stack of the sheets (its screenListeners).
export const linkSheetListeners = ({route}) => ({
  transitionEnd: e => {
    if (!e.data?.closing && opening?.hex === route.params?.requestHex) opening = null;
  },
  beforeRemove: e => {
    if (!opening || opening.hex !== route.params?.requestHex) return;
    const {reopen} = opening;
    opening = null;
    // Only iOS itself: the native stack reports that as a POP of this route. X is a GO_BACK.
    if (NATIVE_SHEET && e.data?.action?.type === 'POP') reopen();
  },
});

export function useDeeplinkForward(navigation, {redesignRequests = false, waiting = false} = {}) {
  const deeplinkId = useSelector(state => state.deeplink.id);
  const deeplinkUrl = useSelector(state => state.deeplink.url);
  const parsingUrl = useSelector(state => state.deeplink.parsingUrl);
  const requestId = useSelector(state => state.deeplink.requestId);
  const store = useStore();
  const dispatch = useDispatch();
  const ready = deeplinkId != null && deeplinkUrl != null && !parsingUrl;
  const held = useSheetIsHeld();
  // Home comes while the password sheet of the lock screen can still be on the screen: no request sheet before it is gone.
  const [clear, setClear] = useState(false);
  useEffect(() => (redesignRequests ? whenNoSheet(() => setClear(true)) : undefined), [redesignRequests]);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      if (redesignRequests) opening = null;
    };
  }, [redesignRequests]);

  useEffect(() => {
    if (waiting) {
      cameFromWaiting = true;
      return;
    }
    if (!redesignRequests || !cameFromWaiting) return;
    cameFromWaiting = false;
    const current = store.getState().deeplink;
    if (current.parsingUrl && current.url != null) dispatch(setDeeplinkUrl(current.url));
  }, [waiting, redesignRequests, store, dispatch]);

  const waits = useMemo(() => {
    if (!waiting || !ready) return false;
    const current = store.getState().deeplink;
    return current.requestId === requestId && routeForDeeplink(current) != null;
  }, [waiting, ready, requestId, store]);

  useEffect(() => {
    const current = store.getState().deeplink;
    if (navigation && ready && !waits && current.requestId === requestId && current.url === deeplinkUrl && !current.parsingUrl) {
      // It stays in the store until the open sheet lets go. (sheetIsHeld: a tap can come between the render and this.)
      if (redesignRequests && (!clear || held || sheetIsHeld())) return;
      const target = redesignRequests ? routeForDeeplink(current) : null;
      dispatch(setDeeplinkUrl(null));
      if (target) {
        const {route, hex, link, skipBackup} = target;
        const params = {requestHex: hex, ...(link ? {link} : null), ...(skipBackup ? {skipBackup} : null)};
        rememberRequest(hex, {route, skipBackup, ...(link ? {link} : null)});
        const open = () => openRequestSheet(navigation, {route, params});
        // After the removal that is going on, and only while this Home is there.
        const reopen = () => alive.current && !openSheetOf(navigation) && open();
        opening = {hex, reopen: () => setTimeout(() => whenNoSheet(reopen), 0)};
        open();
        return;
      }
      const open = redesignRequests ? openSheetOf(navigation) : null;
      if (open) navigation.dispatch({...StackActions.pop(1), source: open.route.key, target: open.stack.key});
      navigation.navigate('DeepLink', {screen: 'VerifyDeepLink', pop: true}, {pop: true});
    }
  }, [ready, waits, clear, held, deeplinkUrl, requestId, store, dispatch, navigation, redesignRequests]);

  return waits;
}
