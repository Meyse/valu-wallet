// No ID yet: the requester can make one (mock-up newid). A stub: the old screens answer a sign-in that
// comes with it. It is never a step of its own (./signIn.js absorbs it): when it is ready, its NoId
// component shows on the "no fitting ID" page. The contract is at the top of ../registry.js.
import {PROVISION_IDENTITY_DETAILS_VDXF_KEY} from 'verus-typescript-primitives';

export default {
  id: 'newId',
  status: 'stub',
  detailKeys: [PROVISION_IDENTITY_DETAILS_VDXF_KEY.vdxfid],
};
