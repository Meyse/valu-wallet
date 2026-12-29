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
