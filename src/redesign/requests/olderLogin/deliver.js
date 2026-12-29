// The answer to an older login, as the old screens make it (LoginRequestIdentity.js, LoginRequestComplete.js,
// utils/deeplink/handleRedirect.js): a LoginConsentResponse signed by the chosen ID, sent as JSON to the
// webhook or in the redirect address. The time limit is the one of every request sheet (../delivery.js).
import {primitives} from 'verusid-ts-client';
import {CoinDirectory} from '../../../utils/CoinData/CoinDirectory';
import VrpcProvider from '../../../utils/vrpc/vrpcInterface';
import {signLoginConsentResponse} from '../../../utils/api/channels/vrpc/requests/signLoginConsentResponse';
import {assertSecurePostResponseUri} from '../../../utils/deeplink/genericResponse/responseDeliverySecurity';
import {deliveryErrorMessage, sendInTime} from '../delivery';
import {addressOfLogin, destinationOfLogin} from './read';

export const deliverLogin = ({request, identity, sessionScope, assertActive, deadline}) =>
  sendInTime({assertActive, deadline, host: destinationOfLogin(request).host}, guards => signAndSend({request, identity, sessionScope, ...guards}));

async function signAndSend({request, identity, sessionScope, assertActive, signal, onSendStart}) {
  const coin = CoinDirectory.findCoinObj(request.system_id, null, true);
  assertActive();
  // Checks the request again, then signs with the key of the profile that opened the sheet, or not at all.
  const signed = await signLoginConsentResponse(coin, {
    system_id: request.system_id,
    signing_id: identity.iAddress,
    decision: new primitives.LoginConsentDecision({
      decision_id: request.challenge.challenge_id,
      request,
      created_at: Math.round(Date.now() / 1000),
    }),
  }, {sessionScope});
  assertActive();
  if (!(await VrpcProvider.getVerusIdInterface(coin.system_id).verifyLoginConsentResponse(signed))) {
    throw new Error('The signed answer did not verify. Check that the chosen ID is still in this profile.');
  }
  assertActive();
  const {kind, uri} = addressOfLogin(request);
  if (kind === 'none') return 'none';
  if (kind === 'post') {
    const axios = require('axios').default ?? require('axios');
    const target = assertSecurePostResponseUri(uri);
    // The old screens always add this field; empty when no data was signed.
    signed.signedMessage = {};
    onSendStart();
    try {
      await axios.post(target, signed, {signal});
    } catch (e) {
      throw Object.assign(new Error(deliveryErrorMessage(e)), e?.response?.status === 409 ? {code: 'ALREADY_ANSWERED'} : null);
    }
    return 'post';
  }
  const {Linking} = require('react-native');
  const {URL} = require('react-native-url-polyfill');
  const base64url = require('base64url').default ?? require('base64url');
  const url = new URL(uri);
  url.searchParams.set(primitives.LOGIN_CONSENT_RESPONSE_VDXF_KEY.vdxfid, base64url(signed.toBuffer()));
  onSendStart();
  try {
    await Linking.openURL(url.toString());
  } catch (e) {
    throw new Error('No app on this phone opens the address for the answer. Nothing was sent.');
  }
  return 'redirect';
}
