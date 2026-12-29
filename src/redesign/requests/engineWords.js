// What the user reads when the "Connect app" engine (utils/appAuthorization) stops: plain words for the errors a
// user can do something about, one sentence for all others. Never the text of the engine, a library or a server
// (the engine puts those texts inside its own sentences).
import {isNetworkFailure} from '../credentials/credentialRequests';
import {PROBLEM} from './problems';

export const NO_PRIVATE_ADDRESS =
  'This ID has no private address, so it cannot connect: a connection is saved encrypted. You can add one in the old wallet UI, under VerusID: choose the ID, Modify identity, Use this wallet’s private address.';
// The errors of the engine that have a code (utils/crypto/encryptCredentials.js).
const CODES = {
  CREDENTIAL_NO_PRIVATE_ADDRESS: NO_PRIVATE_ADDRESS,
  CREDENTIAL_PRIVATE_ADDRESS_MISMATCH: 'The private address of this ID is not from this profile, so a connection cannot be saved encrypted. Choose another ID.',
};
const FALLBACK = 'This did not work. Try again. If it happens again, ask the app for a new request.';
const CHANGED = 'Something changed on the network meanwhile. Nothing was sent. Check the page and try again.';

// Order counts. A rule is [pattern, words]; words can be a function of the match.
const RULES = [
  [/already being processed/, 'Valu Wallet is still busy with this request. Wait a moment, then try again.'],
  [/has expired|is expired/i, `${PROBLEM.expired.title}. ${PROBLEM.expired.text}`],
  [/^The network rejected the transaction/, 'The network refused the transaction. Nothing was sent. Try again.'],
  [/^Failed to send the response to the requester( \(HTTP \d+\))?/, m => `The app did not take the answer${m[1] ?? ''}. Try again.`],
  [/confirmed authorization is absent|differ from the approved arrangement/, 'This connection is gone or was changed after you approved it. The answer was not sent. Connect the app again from the app.'],
  [/app signing authority changed|delegate changed|delegate identity changed/i, 'The keys of the app or its phone changed. Nothing was sent. Check the page, then try again.'],
  [/no current approval that covers this request/, 'This phone needs a new approval. Check the page, then try again.'],
  [/recovery authority changed/, 'Who can recover this ID changed. Nothing was sent. Check the page, then try again.'],
  [/^Choose an empty storage identity\. (\S+) has funds/, m => `${m[1]} has funds. Choose an empty ID as storage, or move its funds first.`],
  [/storage identity is reserved for another/, 'Another app uses this storage ID. Choose another one, or take it back under Connected apps.'],
  [/unrecognized signing key/, 'Another key can sign for this storage ID. Choose another one, or take it back under Connected apps.'],
  [/already uses shared storage with this identity/, 'This app already shares storage with this ID. Keep that storage.'],
  [/requires at least one shared storage/, 'This app needs a storage ID. Choose one.'],
  [/storage identity.*(distinct|independent)|Shared storage needs/i, 'The storage ID, and the IDs that revoke and recover it, must be different IDs of this profile.'],
  [/gift needs more native funds/, 'The gift is too small to pay for this connection. Ask the app for another one, or connect without the gift.'],
  [/complete gift could not be checked/, 'Valu Wallet could not check the whole gift. Try again later.'],
  [/gift.*(network|native|unavailable|separate)/i, 'This gift cannot pay for a connection. Ask the app for another one.'],
  [/gifted identit(y|ies)|gift ownership|gift balance/i, 'The gift changed or cannot be moved to you safely. Nothing was sent. Ask the app for another one.'],
  [/independently control|fully control|without tokenized control|signing keys? (is|are) unavailable|No usable signing keys|cannot use the required identity/i, 'This profile does not hold the keys that this ID needs. Choose another ID.'],
  [/does not satisfy the authentication constraints/, 'This app does not accept this ID. Choose another one.'],
  [/^This wallet cannot update/, 'This profile does not hold the keys to change this ID.'],
  [/Wait for the (authorization|shared storage|delegate)/, 'The network has not confirmed this yet. Wait a minute, then try again.'],
  [/not associated with the selected identity|access changed|ownership or recovery control changed|storage identity changed/i, 'This storage changed meanwhile. Refresh, then try again.'],
  [/records are still present/, 'The app still has records on your ID. Take the storage back first.'],
  [/changed (during|while|after)|changed\. (Review|Load|Refresh)|no longer available/i, CHANGED],
];

// names(text): the same text with the names of the IDs it holds.
export function engineWords(error, names = text => text) {
  if (!error) return null;
  if (error.code === 'SESSION_CHANGED') return 'The profile changed. Nothing was sent.';
  // The exact sentences of the sheet itself, and of the engine for the one case where only it knows the amounts.
  if (error.plain || error.code === 'AUTHORIZATION_FEE_UNFUNDED') return names(error.message);
  if (error.submitted) return 'The network did not say that it has the transaction. Valu Wallet keeps looking for it. It can go through only once.';
  if (CODES[error.code]) return CODES[error.code];
  if (isNetworkFailure(error)) return PROBLEM.offline.text;
  const message = String(error.message ?? '');
  for (const [pattern, words] of RULES) {
    const match = pattern.exec(message);
    if (match) return names(typeof words === 'function' ? words(match) : words);
  }
  return FALLBACK;
}

// A note of the Connected apps list ({user, message}, connectedApps.js): it embeds the error of a read.
export function inventoryNote({user, message}) {
  if (user) {
    return /can still be removed\.$/.test(message ?? '')
      ? `${user.title}: some connections could not be read and are not shown. You can still disconnect what is shown.`
      : `${user.title}: its connections could not be read, so they are not shown. Refresh to try again.`;
  }
  return /names could not be loaded/.test(message ?? '') ? 'Some names could not be loaded. Their addresses are shown instead.' : 'Saved information about your apps could not be read.';
}
