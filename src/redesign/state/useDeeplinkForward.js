// Same deeplink hand-off as the old root stacks (SignedOutStackScreens and friends): a parsed
// deeplink opens the DeepLink route on the root stack. In the new Home, a credential offer and a
// share request (UserDataRequest) open the redesigned sheets instead (credentials/), without the
// old "experimental requests" setting. Every other request keeps the old screens.
import {useEffect} from 'react';
import {useDispatch, useSelector, useStore} from 'react-redux';
import {GENERIC_REQUEST_DEEPLINK_VDXF_KEY} from 'verus-typescript-primitives';
import {setDeeplinkUrl} from '../../actions/actionCreators';
import {redesignRouteFor, rememberRequest} from '../credentials/credentialRequests';

export function useDeeplinkForward(navigation, {redesignRequests = false} = {}) {
  const deeplinkId = useSelector(state => state.deeplink.id);
  const deeplinkUrl = useSelector(state => state.deeplink.url);
  const parsingUrl = useSelector(state => state.deeplink.parsingUrl);
  const requestId = useSelector(state => state.deeplink.requestId);
  const store = useStore();
  const dispatch = useDispatch();

  useEffect(() => {
    const current = store.getState().deeplink;
    if (
      navigation &&
      deeplinkId != null &&
      deeplinkUrl != null &&
      !parsingUrl &&
      current.requestId === requestId &&
      current.url === deeplinkUrl &&
      !current.parsingUrl
    ) {
      dispatch(setDeeplinkUrl(null));
      const hex = current.id === GENERIC_REQUEST_DEEPLINK_VDXF_KEY.vdxfid && typeof current.data === 'string' ? current.data : null;
      const route = redesignRequests && hex ? redesignRouteFor(hex) : null;
      if (route) {
        rememberRequest(hex, {route});
        // The sheets live in the HomeShell stack (root route SignedInStack).
        navigation.navigate('SignedInStack', {screen: route, params: {requestHex: hex}});
        return;
      }
      navigation.navigate('DeepLink', {screen: 'VerifyDeepLink', pop: true}, {pop: true});
    }
  }, [deeplinkId, deeplinkUrl, parsingUrl, requestId, store, dispatch, navigation, redesignRequests]);
}
