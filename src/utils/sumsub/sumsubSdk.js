// Launches the native Sumsub Mobile SDK (identity check for Valu Proof of Personhood).
// The access token comes from the Valu server (POST /sumsub-sdk-token); it lives 600 s and the
// SDK asks for a new one through the token handler. Never log the token.
import NetInfo from '@react-native-community/netinfo';
import SNSMobileSDK from '@sumsub/react-native-mobilesdk-module';

import {sumsubTheme} from './sumsubTheme';
import {SUMSUB_OUTCOME} from './sumsubOutcome';

// What the caller gets when the SDK screens close
export {SUMSUB_OUTCOME};

const DEFAULT_ERROR_MESSAGE = 'The identity check could not be completed. Please try again later.';

// Fixed texts per SDK fail reason (errorType). The SDK's own errorMsg (iOS: verboseStatus) can
// hold the access token, for example on Unauthorized, so it is never shown or logged.
const SDK_ERROR_MESSAGES = Object.freeze({
  Unauthorized: 'The identity check session expired. Please try again.',
  NetworkError: 'The identity check could not reach the server. Check your connection and try again.',
  InitialLoadingFailed: 'The identity check could not start. Please try again later.',
});

const sdkErrorMessage = errorType => SDK_ERROR_MESSAGES[errorType] || DEFAULT_ERROR_MESSAGE;

// Maps the SDK launch result { success, status, errorType?, errorMsg? } to
// { outcome, status, errorType?, message? }. errorMsg is dropped on purpose.
export const mapSumsubResult = result => {
  const status = result?.status;

  if (!result || status === 'Failed' || result.success === false) {
    const errorType = typeof result?.errorType === 'string' ? result.errorType : undefined;
    return {
      outcome: SUMSUB_OUTCOME.ERROR,
      status,
      errorType,
      message: sdkErrorMessage(errorType),
    };
  }

  switch (status) {
    case 'Approved':
      return {outcome: SUMSUB_OUTCOME.APPROVED, status};
    case 'Pending':
      return {outcome: SUMSUB_OUTCOME.PENDING, status};
    case 'TemporarilyDeclined':
    case 'FinallyRejected':
      return {outcome: SUMSUB_OUTCOME.REJECTED, status};
    default:
      // Ready, Initial, Incomplete: the user closed the screens before submitting
      return {outcome: SUMSUB_OUTCOME.INCOMPLETE, status};
  }
};

// Text for the wallet to show when the SDK closes with a decision the Valu server has not acted on
// yet. Undefined for other outcomes.
export const sumsubReviewMessage = ({outcome, status} = {}) => {
  if (outcome === SUMSUB_OUTCOME.PENDING) {
    return 'Your identity check is in review. Your proof is issued once it is approved.';
  }
  if (outcome === SUMSUB_OUTCOME.REJECTED) {
    return status === 'TemporarilyDeclined'
      ? 'Your identity check was declined. You can try again.'
      : 'Your identity check was rejected.';
  }
  return undefined;
};

// True when the server has no /sumsub-sdk-token route yet: the caller then uses the web flow.
export const isSumsubTokenRouteMissing = error => error?.status === 404;

// True when launchSumsubSdk stopped because the phone has no network connection.
export const isSumsubOffline = error => error?.offline === true;

// Only an explicit isConnected false on a known network type counts as offline. Null (not known
// yet), type 'unknown' (Android reports isConnected false before its first network callback) or
// a failed NetInfo call counts as online, and the token call then fails or passes by itself.
// isInternetReachable is not used: it can be null while it is not known.
const saysOffline = state => state?.isConnected === false && state?.type !== 'unknown';

// fetch() can return the last state (iOS, right after the user turns airplane mode off in
// Settings), so an offline answer is asked again with refresh() before the wallet blocks.
// Exported for the identity check's own Valu read before the SDK (one offline sheet for both).
export const isPhoneOffline = async () => {
  try {
    if (!saysOffline(await NetInfo.fetch())) return false;
    return saysOffline(await NetInfo.refresh());
  } catch (error) {
    return false;
  }
};

// Calls the token route and returns the token. Errors carry the HTTP status (ValuService).
export const fetchSumsubToken = async (getSumsubSdkToken, payload) => {
  const reply = await getSumsubSdkToken(payload);

  if (reply?.success === false) {
    throw new Error(reply.error || DEFAULT_ERROR_MESSAGE);
  }

  const token = reply?.data?.token;
  if (!token) {
    throw new Error('The Valu server did not return an identity check session. Please try again later.');
  }
  return token;
};

// Token handler for the SDK: asks the server again with the same payload. When it rejects, the
// module passes null to the native side: on iOS the SDK gets nil at once; on Android the patch in
// patches/ ends the token wait at once (without it the module polls for up to 120 s).
// The rejection carries a fixed text: the module console.errors it, and the server text can quote
// the request.
export const createTokenRefreshHandler = (getSumsubSdkToken, payload) => () =>
  fetchSumsubToken(getSumsubSdkToken, payload).catch(() => {
    throw new Error(DEFAULT_ERROR_MESSAGE);
  });

const sdkHandlers = {
  // No status values in the log: they are the verification outcome (sensitive).
  onStatusChanged: () => {
    if (__DEV__) {
      console.log('Sumsub SDK status changed');
    }
  },
  onEvent: event => {
    if (__DEV__) {
      console.log(`Sumsub SDK event: ${event?.eventType}`);
    }
  },
};

// Gets a token, opens the SDK screens and resolves when they close.
// Throws at once when the phone is offline (isSumsubOffline), so the user does not wait for the
// token call to time out (airplane mode).
// Throws when the token request fails (check isSumsubTokenRouteMissing for the web fallback).
// Resolves to { outcome, status, message? } once the SDK screens close.
// shouldLaunch (optional): asked once the token is there; false (the user left the screen) skips
// the SDK screens and resolves as INCOMPLETE.
export const launchSumsubSdk = async (getSumsubSdkToken, payload, {shouldLaunch} = {}) => {
  if (await isPhoneOffline()) {
    throw Object.assign(new Error('No internet connection'), {offline: true});
  }
  const token = await fetchSumsubToken(getSumsubSdkToken, payload);
  if (shouldLaunch && !shouldLaunch()) {
    return {outcome: SUMSUB_OUTCOME.INCOMPLETE, status: undefined};
  }

  let result;
  try {
    result = await SNSMobileSDK.init(token, createTokenRefreshHandler(getSumsubSdkToken, payload))
      .withHandlers(sdkHandlers)
      .withLocale('en')
      .withTheme(sumsubTheme)
      .build()
      .launch();
  } catch (error) {
    // launch() rejects only when another SDK instance is open or the native call fails.
    // The native text is not shown.
    return {outcome: SUMSUB_OUTCOME.ERROR, status: undefined, message: DEFAULT_ERROR_MESSAGE};
  }

  return mapSumsubResult(result);
};
