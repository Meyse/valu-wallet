// The offer to make an ID, next to a sign-in (provisioning; mock-up newid). It is never a step of its own:
// ./signIn.js absorbs it. RequestSheet.js reads the offer and shows its page (../newId/form.js) in the
// place of the sign-in page: by itself when no ID of the profile fits, else when the user picks "Request a
// new ID" on the ID page. The ID then has a row on Home until it is there (../newId/HomeRows.js).
// The request format has no word on who pays, so the page says nothing about it.
import {AUTHENTICATION_REQUEST_VDXF_KEY, PROVISION_IDENTITY_DETAILS_VDXF_KEY} from 'verus-typescript-primitives';
import {offerOfRequest} from '../newId/offer';

export default {
  id: 'newId',
  status: 'ready',
  detailKeys: [PROVISION_IDENTITY_DETAILS_VDXF_KEY.vdxfid],
  // An offer with no sign-in asks the wallet for nothing (the old screens showed no step for it).
  takes: (detail, request) => (request?.details || []).some(d => d.getIAddressKey() === AUTHENTICATION_REQUEST_VDXF_KEY.vdxfid),
  offerOf: offerOfRequest,
};
