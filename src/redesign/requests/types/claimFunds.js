// Claim the funds of a link that holds a key (mock-up claim). A stub: the old screens answer it.
// The contract is at the top of ../registry.js; ./signIn.js is a finished type.
// Before status 'ready': the deeplink saga (sagas/deeplink.js, savePendingDeeplinkRequest) writes the whole
// link to the phone's secure storage for the old claim screen. With the new sheet that write must stop,
// or keep only what the recovery of a broadcast needs, never the key.
import {SPENDABLE_KEY_DETAILS_VDXF_KEY} from 'verus-typescript-primitives';

export default {
  id: 'claimFunds',
  status: 'stub',
  detailKeys: [SPENDABLE_KEY_DETAILS_VDXF_KEY.vdxfid],
  // The link holds a key that spends: never kept, no Home row.
  secret: true,
};
