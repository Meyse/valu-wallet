// Same deeplink hand-off as the old root stacks (SignedOutStackScreens and friends): a parsed
// deeplink opens the DeepLink route on the root stack. The request types of the new design open their
// sheets instead (requests/registry.js says which), without the old "experimental requests" setting.
// A type that has no new sheet yet keeps the old screens.
// redesignRequests (Home): the new sheets open here, one at a time (requests/oneSheet.js).
// sheets (Home): a ref to the navigation of the stack that the sheets are in (home/HomeShell.js, SheetStack).
// waiting (the lock screen and the first setup): a request with a new sheet waits in the list of oneSheet.js, and
// Home opens it after the unlock or the setup. Returns true while one waits.
import {useEffect} from 'react';
import {CommonActions, StackActions} from '@react-navigation/native';
import {useDispatch, useSelector, useStore} from 'react-redux';
import {resetDeeplinkData, setDeeplinkData, setDeeplinkUrl} from '../../actions/actionCreators';
import {NATIVE_SHEET} from '../components/nativeSheet';
import {anySheetUp, useAnySheetUp} from '../components/systemSheet';
import {rememberRequest, ROUTE_FOR_KIND} from '../credentials/credentialRequests';
import {addLink, hasLinks, isShown, linkSession, lookAgain, nextLink, sheetIsHeld, takeLink, useSheetChanges} from '../requests/oneSheet';
import {REQUEST_ROUTE, routeForDeeplink} from '../requests/registry';

// The parser drops the result of a link when the session changes (sagas/deeplink.js): a link still being
// parsed at the unlock, or at the end of the setup, is parsed again by the Home that comes then.
let cameFromWaiting = false;

const REQUEST_ROUTES = [REQUEST_ROUTE, ...Object.values(ROUTE_FOR_KIND)];
// The open request sheet in the stack of the sheets, or null.
const openSheetOf = sheets => sheets?.current?.getState().routes.findLast(r => REQUEST_ROUTES.includes(r.name)) ?? null;

function closeOpenSheet(sheets) {
  const open = openSheetOf(sheets);
  if (!open) return;
  // A reset: an Android sheet that is locked by its action refuses a POP (components/Sheet.js).
  const state = sheets.current.getState();
  const routes = state.routes.filter(r => r.key !== open.key);
  sheets.current.dispatch({...CommonActions.reset({...state, routes, index: routes.length - 1}), target: state.key});
}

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
    if (NATIVE_SHEET && e.data?.action?.type === 'POP' && !link.again) setTimeout(() => link.session === linkSession() && addLink({...link, again: true}, {first: true}), 0);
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
  const signedIn = useSelector(state => state.authentication?.signedIn === true);
  const sessionEpoch = useSelector(state => state.authentication?.sessionEpoch || 0);
  // Home stays through a change of the profile (Add profile): the open request belongs to the old one. (The links that
  // wait end with the session by themselves: sagas/deeplink.js.)
  useEffect(() => {
    if (!redesignRequests || !signedIn) return undefined;
    return () => {
      const now = store.getState().authentication;
      if (now?.signedIn === true && (now.sessionEpoch || 0) === sessionEpoch) return;
      closeOpenSheet(sheets);
    };
  }, [redesignRequests, signedIn, sessionEpoch, store, sheets]);
  useEffect(() => {
    if (!redesignRequests) return undefined;
    return navigation?.addListener?.('focus', lookAgain);
  }, [redesignRequests, navigation]);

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

  useEffect(() => {
    const current = store.getState().deeplink;
    if (!ready || current.requestId !== requestId || current.url !== deeplinkUrl || current.parsingUrl) return;
    const target = redesignRequests || waiting ? routeForDeeplink(current) : null;
    // The end of the setup: only a request with a new sheet can wait in the list.
    if (!navigation && !target) return;
    dispatch(setDeeplinkUrl(null));
    if (!target && !redesignRequests) {
      navigation.navigate('DeepLink', {screen: 'VerifyDeepLink', pop: true}, {pop: true});
      return;
    }
    // From here on the link is in the list, and nowhere else: a next link takes its place in the store.
    dispatch(resetDeeplinkData(requestId));
    // (An open old screen loses its request by this, and starts Home again: the list goes on there.)
    if (!target) addLink({hex: `old ${requestId}`, old: current});
    // The same link again: its sheet is there.
    else if (!isShown(target.hex)) addLink(target);
  }, [ready, waiting, deeplinkUrl, requestId, store, dispatch, navigation, redesignRequests]);

  // The first link that waits opens when no sheet is in its way: the small sheets of the app too (the password sheet of
  // the lock screen), as iOS would present it on them and take it away with them. One that waited behind a request of
  // the old screens waits until these are closed.
  useEffect(() => {
    if (!redesignRequests || !signedIn || !navigation || sheetIsHeld() || anySheetUp() || !nextLink()) return;
    // The old screens are open, over Home. They end with a new Home, or by Back.
    if (navigation.isFocused?.() === false) return;
    // A sheet that was opened just now and is not drawn yet: it says next whether it holds its place.
    const there = openSheetOf(sheets)?.params?.requestHex;
    if (there && !isShown(there)) return;
    // The old screens read the store: a link that is still being read there comes first in the list.
    if (nextLink().old && deeplinkUrl != null) return;
    const next = takeLink();
    if (isShown(next.hex)) return lookAgain();
    if (next.old) {
      const {id, data, fromService, passthrough} = next.old;
      closeOpenSheet(sheets);
      dispatch(setDeeplinkData(id, data, fromService, passthrough));
      navigation.navigate('DeepLink', {screen: 'VerifyDeepLink', pop: true}, {pop: true});
      return;
    }
    const {route, hex, link, skipBackup} = next;
    rememberRequest(hex, {route, skipBackup, ...(link ? {link} : null)});
    opening = {...next, session: linkSession()};
    openRequestSheet(navigation, sheets, {route, params: {requestHex: hex, ...(link ? {link} : null), ...(skipBackup ? {skipBackup} : null)}});
  }, [changes, sheetUp, deeplinkUrl, signedIn, dispatch, navigation, redesignRequests, sheets]);

  return waiting && hasLinks();
}
