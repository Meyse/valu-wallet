// Why a request sheet has no answer, in plain words: one title and one or two sentences, never the text
// of a check or of a library. The checks themselves are the old ones (utils/deeplink/validator); this
// file only reads their errors. kind: refused, untrusted (the signature does not hold), expired,
// unsupported, network (another network), answered, offline (Try again), noId, unknown (a broadcast
// whose result is not known), unfinished (the same, and Try again goes on with that transaction).
// transactions: [{txid, systemId}] the page names (a link that this profile claimed before).
// final: the request can never be answered from here, so its Home row goes when the user leaves.
import {isNetworkFailure} from '../credentials/credentialRequests';

const NEW_ONE = 'Ask for a new request.';

export const PROBLEM = {
  untrusted: {kind: 'untrusted', final: true, title: 'Do not trust this request', text: 'The signature does not match the sender. Valu Wallet stopped the request and sent nothing.'},
  unsigned: {kind: 'untrusted', final: true, title: 'Do not trust this request', text: 'This type of request needs a signature and has none. Valu Wallet stopped the request and sent nothing.'},
  expired: {kind: 'expired', final: true, title: 'Request expired', text: NEW_ONE},
  unsupported: {kind: 'unsupported', final: true, title: 'Request not supported', text: 'Valu Wallet cannot answer this type of request.'},
  invalid: {kind: 'refused', final: true, title: 'Request not valid', text: `Valu Wallet cannot use this request and sent nothing. ${NEW_ONE}`},
  answered: {kind: 'answered', final: true, title: 'Already answered', text: 'There is nothing left to do. Valu Wallet does not answer a request twice.'},
  stillSending: {kind: 'sending', final: false, retry: true, title: 'Still sending', text: 'Your earlier answer to this request is on its way. Wait a moment, then try again: Valu Wallet then shows if it arrived.'},
  offline: {kind: 'offline', retry: true, title: 'No connection', text: 'Valu Wallet could not reach the network. Check your connection and try again.'},
  slow: {kind: 'offline', retry: true, title: 'This takes too long', text: 'The check did not finish within 20 seconds. Check your connection and try again.'},
  // The last read of a check did not match the ones before it: a new block, or a server that answered with an error.
  moved: {kind: 'offline', final: false, retry: true, title: 'Could not check this request', text: 'The network changed, or did not answer, during the check. Try again.'},
  idsUnread: {kind: 'refused', final: false, retry: true, title: 'Could not check this request', text: 'Valu Wallet could not read the IDs of this profile. Try again.'},
  otherProfile: {kind: 'refused', final: false, title: 'Not for this profile', text: 'This request is for an app that this profile does not control. Open the profile that controls it.'},
  notConnected: {kind: 'notConnected', final: false, title: 'App not connected', text: 'This phone of the app is not connected to an ID in this profile. Connect the app first, or open the profile that it is connected to.'},
  // The seed is there, but its key is not loaded in this session (Verus Mobile: "Restart required").
  keyNotLoaded: {kind: 'keyNotLoaded', final: false, retry: true, title: 'Private key not ready', text: 'Valu Wallet did not load the private key of this profile yet. Close the app, open it again and unlock this profile. Then open this request again.'},
  insecure: {kind: 'refused', final: true, title: 'Address not safe', text: 'The answer would go to an address that is not secure (no HTTPS). Valu Wallet stopped the request and sent nothing.'},
  stale: {kind: 'stale', final: false, retry: true, title: 'Answer not delivered', text: 'This request went on in another place. Try again to finish it.'},
  unfinished: {kind: 'unfinished', final: false, retry: true, title: 'Not finished yet', text: 'Valu Wallet does not know if this went through. Try again: it asks the network first, and never sends a second transaction.'},
  notKnown: {kind: 'unknown', final: false, title: 'Result not known', text: 'Valu Wallet does not know if this went through. Look for it on the network before you do anything else. Valu Wallet will not do it a second time for this request.'},
};

// A type says why it refuses in its own plain words: throw problemError({title, text}) from read, load,
// confirm or answer. kind and final may be given; the default is a refusal that ends the request.
export const problemError = problem => Object.assign(new Error(problem.text || problem.title), {problem: {kind: 'refused', final: true, ...problem}});

const network = message => {
  const wanted = /(?:created|details are) for (testnet|mainnet)/i.exec(message)?.[1]?.toLowerCase();
  const words = wanted ? `This request is for ${wanted}. Open a ${wanted} profile` : 'This request is for another network. Open a profile on that network';
  return {kind: 'network', final: true, title: 'Other network', text: `${words}, then open the request again.`};
};

const RULES = [
  [/request has expired|expired invoice|is expired|update request has expired/i, () => PROBLEM.expired],
  [/created for (testnet|mainnet)|details are for|different network/i, network],
  [/requires a signature|require a signed/i, () => PROBLEM.unsigned],
  [/failed to verify/i, () => PROBLEM.untrusted],
  [/must fully control|cannot use the required identity/i, () => PROBLEM.otherProfile],
  [/no (linked identity has a )?current app approval|no longer authorized/i, () => PROBLEM.notConnected],
  [/cannot answer this request from a connected app/i, () => PROBLEM.unsupported],
  // A connected app that signs in a form that its library does not take (signature data version 0): the type is fine.
  [/unsupported authorization signature metadata/i, () => PROBLEM.invalid],
  [/response POST URLs must use HTTPS|invalid response URL/i, () => PROBLEM.insecure],
  [/unsupported|not (yet )?supported|no validator function|can only appear with|cannot appear together|can appear at most|must be the only type|(are|is) supported on mobile|user data requests must specify/i, () => PROBLEM.unsupported],
  [/authorization state changed during this operation|authorization read scope/i, () => PROBLEM.moved],
  [/unable to verify the current network height/i, () => PROBLEM.offline],
];

export function problemOf(error) {
  if (error?.problem) return error.problem;
  if (error?.code === 'TIMEOUT') return PROBLEM.slow;
  // The server is behind the block of the signature (withNewestBlock waited for it).
  if (/block height out of range/i.test(error?.message ?? '')) return PROBLEM.moved;
  // Before the words: a server's error text can hold any of them.
  if (isNetworkFailure(error)) return PROBLEM.offline;
  const message = String(error?.message ?? '');
  for (const [pattern, make] of RULES) if (pattern.test(message)) return make(message);
  return PROBLEM.invalid;
}
