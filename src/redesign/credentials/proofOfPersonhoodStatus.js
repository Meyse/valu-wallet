// Valu identity check (Sumsub) in the new UI: the state of this account's check (plan C.4, S0 to
// S8). Two reads, as the old Valu page (ValuAttestation.js, fetchData): the proof in the wallet's
// attestation store, else the Valu server status (ValuProvider.checkAttestationStatus, a signed
// challenge). The check is free: no purchase state. A VerusID is not needed to start the check;
// it is needed only for the proof (approved without a linked VerusID = APPROVED, not PROOF_READY).
//
// POST /attestation-status reply data: {status, paymentRequired, review, identity}.
// - review (new server field): null without a Sumsub applicant, else {reviewStatus, reviewAnswer,
//   reviewRejectType, reasonCode}. When it is there, it decides the state.
// - identity (new): {linked: true | false | null, provisioning}.
// - status: VALU_POL_*. The fallback for a server without `review`, and when `review` is null
//   (also after an expired payment session, a known server gap).
import {URL} from 'react-native-url-polyfill';
import {DEEPLINK_PROTOCOL_URL_STRING, VERUS_MOBILE_GENERIC_REQUEST_HANDLER_ID} from 'verus-typescript-primitives';
import ValuProvider from '../../utils/services/ValuProvider';
import {CALLBACK_HOST} from '../../utils/constants/constants';
import {requestAttestationData} from '../../utils/auth/authBox';
import {ATTESTATIONS_PROVISIONED} from '../../utils/constants/attestations';
import {VALU_POL_PENDING, VALU_POL_READY} from '../../utils/constants/services';
import {SUMSUB_OUTCOME} from '../../utils/sumsub/sumsubOutcome';
import {parseStoredAttestationHex} from '../../utils/attestations/serializedAttestation';
import {ATTESTATION_TYPE} from 'verus-typescript-primitives';
import {HUMANPASS_NAME, HUMANPASS_TYPE, IDENTITY_CREDENTIAL_NAME, readLeaves} from './credentialFormat';

export const PROOF_NAME = IDENTITY_CREDENTIAL_NAME;
// The credential onboarding issues (Max, 2026-12-15). Phase 3 fetches it (/get-attestation with
// credential=humanpass); Phase 1 only names it.
export const ONBOARDING_CREDENTIAL = HUMANPASS_NAME;

// Stored statuses the server keeps for a Sumsub RED answer (plugins/sumsub/sumsub.js). The route
// does not forward them yet, but a stored users.status can hold them.
const VALU_POL_RETRY = 'VALU_POL_RETRY';
const VALU_POL_REJECTED = 'VALU_POL_REJECTED';

export const IDENTITY = Object.freeze({
  NOT_STARTED: 'notStarted', // S0: no applicant (or the user skipped the step)
  STARTED: 'started', // S1: applicant, not submitted
  IN_REVIEW: 'inReview', // S2
  ON_HOLD: 'onHold', // S3: manual review
  RETRY: 'retry', // S4: RED + RETRY
  REJECTED: 'rejected', // S5: RED + FINAL
  APPROVED: 'approved', // S6: GREEN, proof not ready (no linked VerusID yet)
  PROOF_READY: 'proofReady', // S7: GREEN and VerusID linked
  DONE: 'done', // S8: the proof is in the wallet
});

// States where the user can open the SDK (Verify now, Continue, Try again).
export const CAN_VERIFY = Object.freeze([IDENTITY.NOT_STARTED, IDENTITY.STARTED, IDENTITY.RETRY]);

// Reason groups of a RED answer (server reasonCode). One fixed sentence each; never a server text.
const REASON_TEXT = Object.freeze({
  document_quality: 'The photo of your document was not clear.',
  document_invalid: 'Your document was not accepted. Use a valid ID document.',
  selfie: 'Your face did not match your document.',
  data_mismatch: 'The details on your document did not match.',
  duplicate: 'This person is already verified with another account.',
  not_eligible: 'You cannot use this check.',
  other: 'Some details could not be checked.',
});
export const reasonText = code => REASON_TEXT[code] ?? REASON_TEXT.other;

const IN_REVIEW_STATUSES = ['pending', 'prechecked', 'queued', 'awaitingService'];

// GREEN: the proof needs a linked VerusID. With the new server fields only linked true is proof
// ready (null: the server could not read it; S6 then, with no offer fetch). The old reply
// (VALU_POL_READY, no identity field) keeps its old meaning, proof ready, unless it says
// linked false.
const approvedState = identity => (identity?.linked === true ? IDENTITY.PROOF_READY : IDENTITY.APPROVED);
const legacyReadyState = identity => (identity?.linked === false ? IDENTITY.APPROVED : IDENTITY.PROOF_READY);

// The state of a server reply `data`. Pure.
export const identityStateOf = data => {
  const review = data?.review;
  if (review && typeof review === 'object') {
    const {reviewStatus, reviewAnswer, reviewRejectType} = review;
    if (reviewStatus === 'completed') {
      if (reviewAnswer === 'GREEN') return approvedState(data.identity);
      if (reviewAnswer === 'RED') return reviewRejectType === 'RETRY' ? IDENTITY.RETRY : IDENTITY.REJECTED;
      return IDENTITY.IN_REVIEW;
    }
    if (reviewStatus === 'onHold') return IDENTITY.ON_HOLD;
    if (IN_REVIEW_STATUSES.includes(reviewStatus)) return IDENTITY.IN_REVIEW;
    // init (also after a reset): an applicant with no submitted check.
    return IDENTITY.STARTED;
  }
  switch (data?.status) {
    case VALU_POL_READY:
      return legacyReadyState(data.identity);
    case VALU_POL_PENDING:
      return IDENTITY.IN_REVIEW;
    case VALU_POL_RETRY:
      return IDENTITY.RETRY;
    case VALU_POL_REJECTED:
      return IDENTITY.REJECTED;
    default:
      // Payment states, identity states, none: the check has not been sent. The VerusID states do
      // not block it.
      return IDENTITY.NOT_STARTED;
  }
};

// The SDK screens just closed and the server may not have the result yet. The SDK outcome counts
// until the server state moves on. A server state that is already a decision stays.
export const stateAfterOutcome = (server, result) => {
  if ([IDENTITY.APPROVED, IDENTITY.PROOF_READY, IDENTITY.DONE, IDENTITY.REJECTED].includes(server)) return server;
  switch (result?.outcome) {
    case SUMSUB_OUTCOME.APPROVED:
      return IDENTITY.APPROVED;
    case SUMSUB_OUTCOME.PENDING:
      return server === IDENTITY.ON_HOLD ? IDENTITY.ON_HOLD : IDENTITY.IN_REVIEW;
    case SUMSUB_OUTCOME.REJECTED:
      return result.status === 'TemporarilyDeclined' ? IDENTITY.RETRY : IDENTITY.REJECTED;
    case SUMSUB_OUTCOME.INCOMPLETE:
      // Closed before sending: started, unless the server already has a sent check.
      return server === IDENTITY.NOT_STARTED ? IDENTITY.STARTED : server;
    default:
      return server;
  }
};

// The type leaf of a stored entry's data, or null when it does not read.
const storedTypeOf = entry => {
  try {
    const {mmrDescriptor} = parseStoredAttestationHex(entry?.data);
    return readLeaves(mmrDescriptor).find(l => l.key === ATTESTATION_TYPE.vdxfid && typeof l.text === 'string')?.text ?? null;
  } catch (e) {
    return null;
  }
};

// The proof: the old "Valu Proof of Personhood", or the HumanPass (by its name or its type leaf).
// Entries reach the store only through Accept, after the offer check.
export const isProofEntry = item =>
  !!item &&
  typeof item === 'object' &&
  (item.name === PROOF_NAME || item.name === HUMANPASS_NAME || storedTypeOf(item) === HUMANPASS_TYPE);

// One of the two items the identity check gives (Home offers each, credentials/humanPassOffer.js).
const isEntry = item => !!item && typeof item === 'object';
export const isHumanPassEntry = item => isEntry(item) && (item.name === HUMANPASS_NAME || storedTypeOf(item) === HUMANPASS_TYPE);
export const isIdentityCredentialEntry = item => isEntry(item) && item.name === PROOF_NAME && !isHumanPassEntry(item);

const anyStored = async test => {
  try {
    const attestations = await requestAttestationData(ATTESTATIONS_PROVISIONED);
    return Object.values(attestations || {}).some(test);
  } catch (e) {
    return false;
  }
};
export const hasProof = () => anyStored(isProofEntry);
export const hasHumanPass = () => anyStored(isHumanPassEntry);
export const hasIdentityCredential = () => anyStored(isIdentityCredentialEntry);

// The state with no Valu request (sign-in only when needed, state/identityState.js): done with the
// proof in the wallet, else not started (S0).
export async function loadLocalIdentityStatus() {
  return {state: (await hasProof()) ? IDENTITY.DONE : IDENTITY.NOT_STARTED, reasonCode: null};
}

// Resolves to {state, reasonCode}. Throws when the server cannot be read; the error text is
// never shown. sessionScope (optional, {sessionScoped, accountHash, sessionEpoch}): the profile and
// session the read is for; the read stops (throws) once another one is active, and sends nothing
// for it.
export async function loadIdentityStatus({sessionScope = null} = {}) {
  if (await hasProof()) return {state: IDENTITY.DONE, reasonCode: null};

  const {reply} = await ValuProvider.checkAttestationStatus({sessionScope});
  if (!reply || reply.success === false) throw new Error('status');

  const state = identityStateOf(reply.data);
  const code = reply.data?.review?.reasonCode;
  return {state, reasonCode: state === IDENTITY.RETRY || state === IDENTITY.REJECTED ? (typeof code === 'string' ? code : null) : null};
}

// True when the server reply is a wallet deeplink the deeplink saga takes (a verus:// request or
// an x-callback-url link). Anything else is not dispatched: the saga would show its text.
export const isOfferDeeplink = data => {
  if (typeof data !== 'string' || !data) return false;
  try {
    const url = new URL(data);
    return (
      url.protocol === `${DEEPLINK_PROTOCOL_URL_STRING}:` ||
      url.protocol === `${DEEPLINK_PROTOCOL_URL_STRING}${VERUS_MOBILE_GENERIC_REQUEST_HANDLER_ID}:` ||
      url.host === CALLBACK_HOST
    );
  } catch (e) {
    return false;
  }
};
