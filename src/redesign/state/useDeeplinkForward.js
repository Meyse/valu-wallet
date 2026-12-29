// Same deeplink hand-off as the old root stacks (SignedOutStackScreens and friends): a parsed
// deeplink opens the DeepLink route on the root stack. The request types of the new design open their
// sheets instead (requests/registry.js says which), without the old "experimental requests" setting.
// A type that has no new sheet yet keeps the old screens.
// redesignRequests (Home): the new sheets open here, one at a time (requests/oneSheet.js).
// sheets (Home): a ref to the navigation of the stack that the sheets are in (home/HomeShell.js, SheetStack).
// waiting (the lock screen and the first setup): a request with a new sheet stays in the store, and Home
// opens it after the unlock or the setup. Returns true while one waits.
import {useEffect, useMemo} from 'react';
import {StackActions} from '@react-navigation/native';
import {useDispatch, useSelector, useStore} from 'react-redux';
import {resetDeeplinkData, setDeeplinkUrl} from '../../actions/actionCreators';
import {NATIVE_SHEET} from '../components/nativeSheet';
import {anySheetUp, useAnySheetUp} from '../components/systemSheet';
import {rememberRequest, ROUTE_FOR_KIND} from '../credentials/credentialRequests';
import {addLink, endSession, hasLinks, sheetIsHeld, takeLink, useSheetChanges} from '../requests/oneSheet';
import {REQUEST_ROUTE, routeForDeeplink} from '../requests/registry';

// The parser drops the result of a link when the session changes (sagas/deeplink.js): a link still being
// parsed at the unlock, or at the end of the setup, is parsed again by the Home that comes then.
let cameFromWaiting = false;

const REQUEST_ROUTES = [REQUEST_ROUTE, ...Object.values(ROUTE_FOR_KIND)];
// The open request sheet in the stack of the sheets, or null.
const openSheetOf = sheets => sheets?.current?.getState().routes.findLast(r => REQUEST_ROUTES.includes(r.name)) ?? null;

function openRequestSheet(navigation, sheets, {route, params}) {
  const stack = sheets?.current;
  const open = openSheetOf(sheets);
  if (open) stack.dispatch({...StackActions.replace(route, params), source: open.key, target: stack.getState().key});
  // Not by the root route: it would keep the params, and a link can hold a key.
  else if (stack) stack.navigate(route, params);
  else navigation.navigate('SignedInStack', {screen: route, params});
}

// The link whose sheet has not appeared yet. A link is handed over once, so a sheet that iOS takes away before it was
// on the screen would be lost: it opens once more. In memory only.
let opening = null;
// The session of the open Home: a new object for each.
let session = null;
// For the stack of the sheets (its screenListeners).
export const linkSheetListeners = ({route}) => ({
  transitionEnd: e => {
    if (!e.data?.closing && opening?.hex === route.params?.requestHex) opening = null;
  },
  beforeRemove: e => {
    if (!opening || opening.hex !== route.params?.requestHex) return;
    const link = opening;
    opening = null;
    // Only iOS itself: the native stack reports that as a POP of this route. X is a GO_BACK. After the removal that
    // is going on, and only in the same session.
    if (NATIVE_SHEET && e.data?.action?.type === 'POP' && !link.again) setTimeout(() => link.session === session && addLink({...link, again: true}, {first: true}), 0);
  },
});

export function useDeeplinkForward(navigation, {redesignRequests = false, waiting = false, sheets = null} = {}) {
  const deeplinkId = useSelector(state => state.deeplink.id);
  const deeplinkUrl = useSelector(state => state.deeplink.url);
  const parsingUrl = useSelector(state => state.deeplink.parsingUrl);
  const requestId = useSelector(state => state.deeplink.requestId);
  const store = useStore();
  const dispatch = useDispatch();
  const ready = deeplinkId != null && deeplinkUrl != null && !parsingUrl;
  const changes = useSheetChanges();
  const sheetUp = useAnySheetUp();
  const sessionEpoch = useSelector(state => state.authentication?.sessionEpoch || 0);
  // A lock or another profile: no link of this session stays.
  useEffect(() => {
    if (!redesignRequests) return undefined;
    session = {};
    return () => {
      session = null;
      opening = null;
      endSession();
    };
  }, [redesignRequests, sessionEpoch]);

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
      const target = redesignRequests ? routeForDeeplink(current) : null;
      if (target) {
        // From here on the link is in the list, and nowhere else: a next link takes its place in the store.
        dispatch(setDeeplinkUrl(null));
        dispatch(resetDeeplinkData(requestId));
        // The same link again: its sheet is there.
        if (openSheetOf(sheets)?.params?.requestHex !== target.hex) addLink(target);
      } else if (!redesignRequests || (!sheetIsHeld() && !anySheetUp())) {
        // The old screens. With an open request sheet that holds its place it stays in the store until that lets go.
        dispatch(setDeeplinkUrl(null));
        const open = openSheetOf(sheets);
        if (open) sheets.current.dispatch({...StackActions.pop(1), source: open.key, target: sheets.current.getState().key});
        navigation.navigate('DeepLink', {screen: 'VerifyDeepLink', pop: true}, {pop: true});
      }
    }
  }, [ready, waits, changes, sheetUp, deeplinkUrl, requestId, store, dispatch, navigation, redesignRequests, sheets]);

  // The first link that waits opens when no sheet is in its way: the small sheets of the app too (the password sheet of
  // the lock screen), as iOS would present it on them and take it away with them.
  useEffect(() => {
    if (!redesignRequests || !navigation || sheetIsHeld() || anySheetUp() || !hasLinks()) return;
    const next = takeLink();
    const {route, hex, link, skipBackup} = next;
    if (openSheetOf(sheets)?.params?.requestHex === hex) return;
    rememberRequest(hex, {route, skipBackup, ...(link ? {link} : null)});
    opening = {...next, session};
    openRequestSheet(navigation, sheets, {route, params: {requestHex: hex, ...(link ? {link} : null), ...(skipBackup ? {skipBackup} : null)}});
  }, [changes, sheetUp, navigation, redesignRequests, sheets]);

  return waits;
}
