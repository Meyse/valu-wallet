// Share a credential or a pass (UserDataRequest) as one step of a request with more steps: the page and the
// confirm sheet of the built Share Request (credentials/ShareRequest.js), which keeps the request that asks
// for a credential alone (../registry.js, OWN_SHEETS). What matches, what leaves and the answer come from the
// same functions (credentials/shareResponse.js, shareFields.js).
// The parts are in ../share, loaded when such a request opens: they use the store.
import React from 'react';
import {AUTHENTICATION_REQUEST_VDXF_KEY, USER_DATA_REQUEST_VDXF_KEY} from 'verus-typescript-primitives';
import {askLine} from '../../credentials/shareFields';
import {hasSignIn} from '../requestFacts';

const share = () => require('../share/share');
const late = name => (...args) => share()[name](...args);

function Page(props) {
  const {SharePage} = share();
  return <SharePage {...props} />;
}
function DetailPage(props) {
  const {ShareFieldsPage} = share();
  return <ShareFieldsPage {...props} />;
}

export default {
  id: 'shareCredential',
  status: 'ready',
  detailKeys: [USER_DATA_REQUEST_VDXF_KEY.vdxfid],
  // The sign-in detail next to it only limits the ID (the old handler skips its screen too).
  absorbs: [AUTHENTICATION_REQUEST_VDXF_KEY.vdxfid],
  title: 'Share Request',
  needsId: true,
  idVerb: 'Share as',
  verb: 'share a credential',

  read: late('read'),
  check: late('check'),
  // A credential goes out only under the ID it was issued to.
  allowsId: late('allowsId'),
  topic: late('topic'),
  summary: ({requester, request}) => askLine(requester.name, hasSignIn(request)),
  step: late('step'),
  Page,
  DetailPage,
  detailTitle: () => 'All fields',
  button: () => 'Continue',
  confirm: late('confirm'),
  answer: late('answer'),
  release: late('release'),
  homeLine: ({view}) => `Asks for ${view.ask.labels.join(', ')}`,
  activityLine: ({delivered}) => (delivered === 'none' ? 'You signed a shared credential' : 'You shared a credential'),
};
