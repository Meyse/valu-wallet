// Connect an app (mock-ups connect, apps). No screen of this app can do it yet, so the sheet says
// "Request not supported". The contract is at the top of ../registry.js; ./signIn.js is a finished type.
import {APP_AUTHORIZATION_REQUEST_VDXF_KEY} from 'verus-typescript-primitives';

export default {
  id: 'connectApp',
  status: 'unsupported',
  detailKeys: [APP_AUTHORIZATION_REQUEST_VDXF_KEY.vdxfid],
};
