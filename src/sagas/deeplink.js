import {all, takeEvery, takeLatest, call, put, select} from 'redux-saga/effects';
import {createAlert} from '../actions/actions/alert/dispatchers/alert';
import {CALLBACK_HOST, SUPPORTED_DLS} from '../utils/constants/constants';
import {
  AUTHENTICATE_USER,
  SET_DEEPLINK_DATA,
  SET_DEEPLINK_URL,
  SIGN_OUT,
} from '../utils/constants/storeType';
import base64url from 'base64url';
import {resetDeeplinkData} from '../actions/actions/deeplink/creators/deeplink';
import {endSession} from '../redesign/requests/oneSheet';
import { Alert, Linking } from 'react-native';
import { URL } from 'react-native-url-polyfill';
import { primitives } from 'verusid-ts-client'
import { MAX_DEEPLINK_STRING_LENGTH } from '../utils/constants/deeplink';
import { DEEPLINK_PROTOCOL_URL_STRING, GENERIC_REQUEST_DEEPLINK_VDXF_KEY, GenericRequest, VALU_MOBILE_GENERIC_REQUEST_HANDLER_ID, VERUS_MOBILE_GENERIC_REQUEST_HANDLER_ID } from 'verus-typescript-primitives';
import { isDeeplinkHandlerInstalled } from '../utils/deeplink/isDeeplinkHandlerInstalled';
import {
  getPendingDeeplinkPassthrough,
  savePendingDeeplinkRequest,
} from '../utils/deeplink/pendingDeeplinkStorage';
import {
  captureSessionScope,
  scopeSessionAction,
  sessionScopeIsCurrent,
  signOutWasAccepted,
} from '../actions/actions/updates/sessionRequests';

// A link that holds a key is never stored here, whatever screen opens it (redesign/requests/types/
// claimFunds.js). The old claim screen still stores its own for the recovery of a broadcast.
export const isSecretLink = hex => {
  try {
    const {holdsSecret} = require('../redesign/requests/registry');
    return holdsSecret({hex});
  } catch (e) {
    // Not known: then it is not stored.
    return true;
  }
};

// The question "Open in Valu Mobile?" is on the screen: the next link waits for its answer, however long that takes
// (actions/deeplink/dispatchers/deeplinkListener.js).
let asking = false;
export const isAsking = () => asking;

const parserIsCurrent = (state, source) =>
  state.deeplink.requestId === source.requestId &&
  sessionScopeIsCurrent(state, source.sessionScope);

export default function* deeplinkSaga() {
  yield all([
    takeLatest(SET_DEEPLINK_URL, handleDeeplinkUrl),
    takeEvery([SIGN_OUT, AUTHENTICATE_USER], handleSessionEnd),
  ]);
}

// The links that wait for their turn or for a sheet can hold a key: they end with the session, by a lock or by another
// profile with no lock between. Here, in the same moment: a screen can come or go too late for it. A link from before
// an unlock goes on into the session that opens.
function* handleSessionEnd(action) {
  const state = yield select();
  if (!(action.type === SIGN_OUT ? signOutWasAccepted(state, action) : state.authentication.signedIn === true)) return;
  endSession();
  // With no lock between (the reducer clears it at a lock): a link that no screen took over yet. A request that is open
  // stays: the old screens can open another profile for it.
  if (state.deeplink?.url != null) yield put(resetDeeplinkData());
}

function* handleDeeplinkUrl(action) {
  const {url: urlstring, passthrough = null} = action.payload;
  asking = false;

  if (urlstring != null) {
    const source = yield select(state => ({
      requestId: state.deeplink.requestId,
      sessionScope: captureSessionScope(state),
    }));

    try {
     // if (urlstring.length >= MAX_DEEPLINK_STRING_LENGTH) throw new Error(`Deeplink URL max length exceeded. Length: ${urlstring.length}, Max: ${MAX_DEEPLINK_STRING_LENGTH}`);
      let url;
      try {
        url = new URL(urlstring);
      } catch (_) {
        // The error of the parser has the link in it.
        throw new Error('This link cannot be read.');
      }

      const isInternalProtocol = url.protocol === `${DEEPLINK_PROTOCOL_URL_STRING}${VERUS_MOBILE_GENERIC_REQUEST_HANDLER_ID}:`;

      if (url.protocol === `${DEEPLINK_PROTOCOL_URL_STRING}:` || isInternalProtocol) {
        const otherHandlerInstalled = yield call(
          isDeeplinkHandlerInstalled,
          VALU_MOBILE_GENERIC_REQUEST_HANDLER_ID,
        );
        if (!(yield select(parserIsCurrent, source))) return;

        if (isInternalProtocol && !otherHandlerInstalled) {
          throw new Error("Internal deeplinks cannot be used unless multiple deeplink handlers are installed.");
        }

        const parseUri = isInternalProtocol
          ? urlstring.replace(
              `${DEEPLINK_PROTOCOL_URL_STRING}${VERUS_MOBILE_GENERIC_REQUEST_HANDLER_ID}://`,
              `${DEEPLINK_PROTOCOL_URL_STRING}://`
            )
          : urlstring;
        const req = GenericRequest.fromWalletDeeplinkUri(parseUri);

        if (
          otherHandlerInstalled &&
          !isInternalProtocol &&
          req.hasPreferredHandler() &&
          req.preferredHandler === VALU_MOBILE_GENERIC_REQUEST_HANDLER_ID
        ) {
          asking = true;
          const shouldRedirect = yield call(() => new Promise(resolve => {
            Alert.alert(
              'Open in Valu Mobile?',
              'This request prefers to be handled in the Valu Mobile app. Would you like to open it there instead?',
              [
                { text: 'No', onPress: () => resolve(false), style: 'cancel' },
                { text: 'Yes', onPress: () => resolve(true) },
              ],
              // Android: another alert took its place. Then the request opens here.
              { onDismiss: () => resolve(false) },
            );
          }));
          asking = false;
          if (!(yield select(parserIsCurrent, source))) return;

          if (shouldRedirect) {
            const redirectUrl = urlstring.replace(
              `${DEEPLINK_PROTOCOL_URL_STRING}://`,
              `${DEEPLINK_PROTOCOL_URL_STRING}${VALU_MOBILE_GENERIC_REQUEST_HANDLER_ID}://`
            );
            try {
              yield call([Linking, Linking.openURL], redirectUrl);
            } catch (_) {
              // The error of the system has the whole link in it, which can hold a key.
              throw new Error('The request could not be opened in Valu Mobile. Try again, or open it here.');
            }
            yield put({type: SET_DEEPLINK_URL, payload: {url: null}});
            return;
          }
        }

        const requestBufferString = req.toBuffer().toString('hex');
        let savedPendingRequest = null;

        try {
          savedPendingRequest = isSecretLink(requestBufferString) ? null : yield call(savePendingDeeplinkRequest, {
            requestBufferString,
            uri: parseUri,
          });
        } catch (e) {
          if (!(yield select(parserIsCurrent, source))) return;
          console.warn('Unable to save pending deeplink', e?.message ?? e);
        }
        if (!(yield select(parserIsCurrent, source))) return;

        const pendingPassthrough = getPendingDeeplinkPassthrough(savedPendingRequest);
        const mergedPassthrough =
          pendingPassthrough != null || passthrough != null
            ? {
                ...(pendingPassthrough || {}),
                ...(passthrough || {}),
              }
            : null;

        yield call(handleFinishDeeplink, {
          type: SET_DEEPLINK_DATA,
          payload: {
            id: GENERIC_REQUEST_DEEPLINK_VDXF_KEY.vdxfid,
            data: requestBufferString,
            passthrough: mergedPassthrough,
          },
        }, source);
      } else {
        if (url.host !== CALLBACK_HOST) throw new Error('Unsupported host url.');

        const id = url.pathname.split('/')[1];

        if (!SUPPORTED_DLS.includes(id)) throw new Error('Unsupported deeplink type.');

        if (id === primitives.LOGIN_CONSENT_REQUEST_VDXF_KEY.vdxfid) {
          const req = new primitives.LoginConsentRequest();
          req.fromBuffer(
            base64url.toBuffer(
              url.searchParams.get(
                primitives.LOGIN_CONSENT_REQUEST_VDXF_KEY.vdxfid,
              ),
            ),
          );

          yield call(handleFinishDeeplink, {
            type: SET_DEEPLINK_DATA,
            payload: {
              id,
              data: req.toJson(),
            },
          }, source);
        } else if (id === primitives.VERUSPAY_INVOICE_VDXF_KEY.vdxfid) {
          const inv = primitives.VerusPayInvoice.fromWalletDeeplinkUri(urlstring);

          yield call(handleFinishDeeplink, {
            type: SET_DEEPLINK_DATA,
            payload: {
              id,
              data: inv.toJson(),
              uri: urlstring
            },
          }, source);
        }
      }
    } catch (e) {
      if (!(yield select(parserIsCurrent, source))) return;
      console.error(e)
      
      createAlert('Error', e.message);
      // Nothing waits for this link any more.
      yield put({type: SET_DEEPLINK_URL, payload: {url: null}});
    }
  }
}

function* handleFinishDeeplink(action, source) {
  if (!(yield select(parserIsCurrent, source))) return;

  // A parser must still own both the request and session when Redux accepts it.
  yield put(scopeSessionAction({
    ...action,
    payload: {...action.payload, expectedRequestId: source.requestId},
  }, source.sessionScope));
}
