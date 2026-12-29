// Sign data (mock-up sign). A stub: the old screens answer it.
// The contract is at the top of ../registry.js; ./signIn.js is a finished type.
import {AUTHENTICATION_REQUEST_VDXF_KEY, DATA_PACKET_REQUEST_VDXF_KEY} from 'verus-typescript-primitives';

export default {
  id: 'signData',
  status: 'stub',
  detailKeys: [DATA_PACKET_REQUEST_VDXF_KEY.vdxfid],
  // The sign-in detail next to it only limits the ID (the old handler skips its screen too).
  absorbs: [AUTHENTICATION_REQUEST_VDXF_KEY.vdxfid],
};
