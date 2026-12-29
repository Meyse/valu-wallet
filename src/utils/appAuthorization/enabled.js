import {AUTHENTICATION_REQUEST_VDXF_KEY} from 'verus-typescript-primitives';

// The one switch of the "Connect app" engine: app authorization requests, and requests that an
// approved app instance signs for its app (delegated signers).
//
// While it is false, the wallet refuses both kinds, and every other request keeps the code path and
// the bytes it had before the engine came in. Set it to true together with the screens that open an
// authorization, and that pass the request, the selected identity and an `assertActive` to the
// signing functions.
export const APP_AUTHORIZATION_ENABLED = false;

export const APP_AUTHORIZATION_DISABLED_MESSAGE =
  'This version of the app cannot connect apps yet.';

export const isAppAuthorizationEnabled = () => APP_AUTHORIZATION_ENABLED;

export const assertAppAuthorizationEnabled = () => {
  if (!isAppAuthorizationEnabled()) {
    throw new Error(APP_AUTHORIZATION_DISABLED_MESSAGE);
  }
};

// Requests that an approved app instance signs, after the user connected the app. A request is
// admitted only when all its detail keys (`*_VDXF_KEY.vdxfid`) are in this list. Empty: all refused.
//
// Add a type only when its screen and its reply path do all of this:
// - pass `request` and `scopedRequestContext(request, user)` to the signing functions;
// - reuse a saved reply on a retry (`loadDelegatedResponse`) instead of signing again;
// - call `assertDelegatedResponseRelease` immediately before each delivery;
// - for a sign-in, fill a storage lookup from `getStorageLoginResponse`.
// Never add an invoice or an identity update as it is: their broadcast has no one-time approval.
//
// Sign in: redesign/requests/types/signIn.js, with the reply path of redesign/requests/delivery.js.
// The old screens refuse every request of a connected app (containers/DeepLink/DeepLink.js).
export const DELEGATED_DETAIL_KEYS = [AUTHENTICATION_REQUEST_VDXF_KEY.vdxfid];

// Checked at admission and again each time a grant is about to authorize something: the keys of this
// wallet can change in between, and an own request can then become one of a connected app.
export const assertDelegatedRequestSupported = request => {
  if (!request.details.every(detail => DELEGATED_DETAIL_KEYS.includes(detail.getIAddressKey()))) {
    throw new Error('This version of the app cannot answer this request from a connected app.');
  }
};
