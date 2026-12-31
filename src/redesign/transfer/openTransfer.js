// The one way into Send and Convert. What opens it stays in memory, not in the navigation state: a scanned
// address or an amount is no route parameter.
import {MODE} from './engine/core';
import {getSubmission} from './engine/submit';

export const TRANSFER_ROUTE = 'RedesignTransfer';

// entry: {
//   mode           MODE.SEND | MODE.CONVERT
//   coinId, cardId the coin (and its address) to start with
//   identityAddress  only the addresses of this VerusID
//   request        a scanned payment {address, coinId, amount, note, notice, networkId} (engine readCode)
//   targetCurrencyId, payWith   convert: the coin to receive, and the ids it accepts, best first
// }
const entries = new Map();
let next = 1;

export function openTransfer(navigation, entry = {}, {replace = false} = {}) {
  const entryId = next++;
  entries.clear();
  entries.set(entryId, {mode: MODE.SEND, ...entry});
  if (replace) navigation.replace(TRANSFER_ROUTE, {entryId});
  else navigation.navigate(TRANSFER_ROUTE, {entryId});
}
export const entryOf = entryId => entries.get(entryId) ?? {mode: MODE.SEND};
// A send runs, or ended with nobody there to see it: the sheet then shows that first, also when nothing is left to send.
export const transferRuns = () => {
  const {step, result} = getSubmission();
  return step != null || result != null;
};
