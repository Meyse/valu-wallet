// Same deeplink hand-off as the old root stacks (SignedOutStackScreens and friends): a parsed
// deeplink opens the DeepLink route on the root stack. The request types of the new design open their
// sheets instead (requests/registry.js says which), without the old "experimental requests" setting.
// A type that has no new sheet yet keeps the old screens.
// redesignRequests (Home): the new sheets open here.
// waiting (the lock screen and the first setup): a request with a new sheet stays in the store, and Home
// opens it after the unlock or the setup. Returns true while one waits.
import {useEffect, useMemo} from 'react';
import {useDispatch, useSelector, useStore} from 'react-redux';
import {setDeeplinkUrl} from '../../actions/actionCreators';
import {rememberRequest} from '../credentials/credentialRequests';
import {routeForDeeplink} from '../requests/registry';

// A link whose parsing had not ended at the unlock: the parser drops the result of another session
// (sagas/deeplink.js), so Home parses that link again.
let parsingWhileLocked = null;

export function useDeeplinkForward(navigation, {redesignRequests = false, waiting = false} = {}) {
  const deeplinkId = useSelector(state => state.deeplink.id);
  const deeplinkUrl = useSelector(state => state.deeplink.url);
  const parsingUrl = useSelector(state => state.deeplink.parsingUrl);
  const requestId = useSelector(state => state.deeplink.requestId);
  const store = useStore();
  const dispatch = useDispatch();
  const ready = deeplinkId != null && deeplinkUrl != null && !parsingUrl;

  useEffect(() => {
    if (waiting) parsingWhileLocked = parsingUrl ? deeplinkUrl : null;
  }, [waiting, parsingUrl, deeplinkUrl]);
  useEffect(() => {
    if (!redesignRequests) return;
    const url = parsingWhileLocked;
    parsingWhileLocked = null;
    const current = store.getState().deeplink;
    if (url != null && current.parsingUrl && current.url === url) dispatch(setDeeplinkUrl(url));
  }, [redesignRequests, store, dispatch]);

  const waits = useMemo(() => {
    if (!waiting || !ready) return false;
    const current = store.getState().deeplink;
    return current.requestId === requestId && routeForDeeplink(current) != null;
  }, [waiting, ready, requestId, store]);

  useEffect(() => {
    const current = store.getState().deeplink;
    if (navigation && ready && !waits && current.requestId === requestId && current.url === deeplinkUrl && !current.parsingUrl) {
      const target = redesignRequests ? routeForDeeplink(current) : null;
      dispatch(setDeeplinkUrl(null));
      if (target) {
        const {route, hex, link, skipBackup} = target;
        const extra = {...(link ? {link} : null), ...(skipBackup ? {skipBackup} : null)};
        rememberRequest(hex, {route, ...(link ? {link} : null)});
        // The sheets live in the HomeShell stack (root route SignedInStack).
        navigation.navigate('SignedInStack', {screen: route, params: {requestHex: hex, ...extra}});
        return;
      }
      navigation.navigate('DeepLink', {screen: 'VerifyDeepLink', pop: true}, {pop: true});
    }
  }, [ready, waits, deeplinkUrl, requestId, store, dispatch, navigation, redesignRequests]);

  return waits;
}
