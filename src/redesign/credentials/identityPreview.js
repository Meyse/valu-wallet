// Debug builds only (device QA): Home shows the identity row and sheet of a chosen state, so each
// state can be seen without a Sumsub or Valu server set-up. Memory only: off after an app start.
// Switch: Settings (or the Profile tab) > "Debug build only" > "Identity check state". The sheet
// buttons do their real action (Verify now opens the check).
import {useSyncExternalStore} from 'react';
import {IDENTITY} from './proofOfPersonhoodStatus';

const DEV = typeof __DEV__ !== 'undefined' && __DEV__;

// The states the row can show, in order. S9 is approved with a failed read.
export const PREVIEW_STATES = Object.freeze([
  null,
  {label: 'S0 not started', state: IDENTITY.NOT_STARTED},
  {label: 'S1 not finished', state: IDENTITY.STARTED},
  {label: 'S2 in review', state: IDENTITY.IN_REVIEW},
  {label: 'S3 manual review', state: IDENTITY.ON_HOLD},
  {label: 'S4 try again', state: IDENTITY.RETRY, reasonCode: 'document_quality'},
  {label: 'S5 rejected', state: IDENTITY.REJECTED},
  {label: 'S6 verified', state: IDENTITY.APPROVED},
  {label: 'S9 read failed', state: IDENTITY.APPROVED, loadError: true},
]);

let index = 0;
const listeners = new Set();
const subscribe = listener => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

// {state, reasonCode, loadError, label} or null (off: the real state).
export const identityPreview = () => (DEV ? PREVIEW_STATES[index] : null);
export const useIdentityPreview = () => useSyncExternalStore(subscribe, identityPreview);
export const identityPreviewLabel = preview => (preview ? preview.label : 'Off: the real state');

export function nextIdentityPreview() {
  if (!DEV) return;
  index = (index + 1) % PREVIEW_STATES.length;
  listeners.forEach(l => l());
}
