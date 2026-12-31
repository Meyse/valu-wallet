// Debug builds only (submit.js and TransferSheet.js require it inside __DEV__, so no release bundle has it).
// The dev menu, or globalThis.valuNextTransfer('sent' | 'refused' | 'unclear' | 'changed'), chooses how the NEXT
// confirmed send ends. That send is NOT broadcast: the pages after Confirm can be seen without a payment.
// Everything before it is real: the review, the checks, Face ID or the password. One use, then gone.
import {DevSettings} from 'react-native';
import store from '../../../store';
import {deleteUnclearPaymentsForUser} from '../../../utils/asyncStore/unclearPaymentsStorage';
import {COPY, problem, PROBLEM} from './problems';

const FAKE_TXID = 'de'.repeat(32);
const RESULTS = {
  sent: () => ({status: 'sent', txid: FAKE_TXID}),
  refused: () => ({status: 'refused', problem: problem(PROBLEM.REJECTED, COPY.rejected), again: true}),
  unclear: () => ({status: 'unclear', txid: FAKE_TXID, problem: problem('unclear', COPY.unclear)}),
};
let next = null;

export const setDevOutcome = name => {
  next = name === 'changed' || RESULTS[name] ? name : null;
};
// before: the check before Face ID, the only place where a review can say "changed".
export const takeDevOutcome = ({before = false, review}) => {
  if (next == null || before !== (next === 'changed')) return null;
  const name = next;
  next = null;
  return name === 'changed' ? {status: 'changed', review, changes: ['fee']} : RESULTS[name]();
};

global.valuNextTransfer = setDevOutcome;
// 'unclear' is kept as a real one is, so the next Review of the same payment asks first, also after a restart. Its
// transaction does not exist, so no history settles it: this ends it for the open profile.
global.valuForgetUnclear = () => deleteUnclearPaymentsForUser(store.getState().authentication.activeAccount?.accountHash);
['sent', 'refused', 'unclear', 'changed'].forEach(name => DevSettings?.addMenuItem?.(`Next transfer is not sent: ${name}`, () => setDevOutcome(name)));
