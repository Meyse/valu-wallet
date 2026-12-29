// The older login link (LoginConsentRequest). A stub: the old screens answer it.
// It uses the page of ./signIn.js. The contract is at the top of ../registry.js ("Older links").
import {LOGIN_CONSENT_REQUEST_VDXF_KEY} from 'verus-typescript-primitives';

export default {
  id: 'olderLogin',
  status: 'stub',
  detailKeys: [],
  link: {id: LOGIN_CONSENT_REQUEST_VDXF_KEY.vdxfid},
};
