// What the caller gets when the Sumsub SDK screens close. Its own module, so pure code (the
// identity check state, src/redesign/credentials/proofOfPersonhoodStatus.js) can use it without
// loading the native SDK. sumsubSdk.js exports it too.
export const SUMSUB_OUTCOME = Object.freeze({
  APPROVED: 'approved',
  PENDING: 'pending',
  REJECTED: 'rejected',
  INCOMPLETE: 'incomplete', // closed before the check was submitted
  ERROR: 'error',
});
