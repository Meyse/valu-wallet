// An address for encrypted data (mock-up encrypt). A stub: the old screens answer it.
// The contract is at the top of ../registry.js; ./signIn.js is a finished type.
import {APP_ENCRYPTION_REQUEST_VDXF_KEY, AUTHENTICATION_REQUEST_VDXF_KEY} from 'verus-typescript-primitives';

export default {
  id: 'encryptionAddress',
  status: 'stub',
  detailKeys: [APP_ENCRYPTION_REQUEST_VDXF_KEY.vdxfid],
  // The sign-in detail next to it only limits the ID (the old handler skips its screen too).
  absorbs: [AUTHENTICATION_REQUEST_VDXF_KEY.vdxfid],
};
