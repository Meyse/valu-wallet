// Pay an invoice (mock-ups pay, pay-confirm). A stub: the old screens answer it.
// The contract is at the top of ../registry.js; ./signIn.js is a finished type. The older invoice link
// (VERUSPAY_INVOICE_VDXF_KEY) is the `link` of this type.
import {VERUSPAY_INVOICE_DETAILS_VDXF_KEY} from 'verus-typescript-primitives';

export default {
  id: 'pay',
  status: 'stub',
  detailKeys: [VERUSPAY_INVOICE_DETAILS_VDXF_KEY.vdxfid],
};
