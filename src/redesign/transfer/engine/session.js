// The open session. A review belongs to the profile that prepared it: after a lock, a logout or a switch
// nothing of it may be signed.
import {captureSessionScope, sessionScopeIsCurrent} from '../../../actions/actions/updates/sessionRequests';
import {COPY, PROBLEM, problem, TransferError} from './problems';

export const isTestnetUser = state => Object.keys(state.authentication?.activeAccount?.testnetOverrides ?? {}).length > 0;

export const openSession = state => {
  if (state.authentication?.activeAccount == null || state.authentication.signedIn === false) return null;
  return captureSessionScope(state);
};

export const sessionIsOpen = (state, scope) => scope != null && state.authentication?.signedIn !== false && sessionScopeIsCurrent(state, scope);

export const assertSession = (state, scope) => {
  if (sessionIsOpen(state, scope)) return;
  throw Object.assign(new TransferError(problem(PROBLEM.SESSION, COPY.session)), {code: 'SESSION_CHANGED'});
};
