// Connect app (AppAuthorizationRequest; mock-ups connect, apps). A phone of an app (the signer, for example
// cara.valuchat@) asks to act for that app (valuchat@) for one ID of this profile. One page, one tap.
// The behaviour is that of Verus Mobile's AppConnectRequest.js; the state is in
// ../connectAppFlow.js, the pages in ../connectAppPages.js, the engine
// in utils/appAuthorization. The engine approves, pays once and sends its own answer, so this type has a
// `flow` (../registry.js) in place of read, load and answer.
// secret: a request can hold a gift, and a gift is a key that spends. The sheet keeps nothing of any connect
// request: the engine has it in the profile's encrypted store, and Home shows its row (credentials/HomeRequests.js).
// The pages and the flow load when a connect sheet opens: the registry is read everywhere, also where there is
// no store and nothing to draw.
import React from 'react';
import {APP_AUTHORIZATION_REQUEST_VDXF_KEY, APP_ENCRYPTION_REQUEST_VDXF_KEY, AUTHENTICATION_REQUEST_VDXF_KEY} from 'verus-typescript-primitives';

const flowFile = () => require('../connectAppFlow');
const pagesFile = () => require('../connectAppPages');
function Page(props) {
  const {ConnectPage} = pagesFile();
  return <ConnectPage {...props} />;
}
function DetailPage(props) {
  const {ConnectDetailPage} = pagesFile();
  return <ConnectDetailPage {...props} />;
}

const DETAIL_TITLES = {ids: 'Choose an ID', storage: 'Shared storage', gift: 'Gift', channel: 'Encrypted channel', details: 'All details'};

export default {
  id: 'connectApp',
  status: 'ready',
  detailKeys: [APP_AUTHORIZATION_REQUEST_VDXF_KEY.vdxfid],
  // The parts of one connect request: its ID limits with its end, and its encrypted channel.
  absorbs: [AUTHENTICATION_REQUEST_VDXF_KEY.vdxfid, APP_ENCRYPTION_REQUEST_VDXF_KEY.vdxfid],
  secret: true,
  title: 'Connect App',
  verb: 'connect an app',
  flow: {
    open: args => flowFile().openConnect(args),
    hexOf: jobId => flowFile().hexOfJob(jobId),
    use: args => flowFile().useConnectFlow(args),
  },

  topic: ({flow, requester}) => (flow.signingIn ? 'Sign in' : `Connect ${requester.app.name}`),
  summary: ({flow, requester}) => (flow.signingIn ? `${requester.app.name} asks you to sign in with this ID.` : flow.identity ? `${requester.app.name} asks to connect to this ID.` : `${requester.app.name} asks to connect to one of your IDs.`),
  Page,
  DetailPage,
  detailTitle: param => DETAIL_TITLES[param?.page] ?? 'All details',
  button: ({flow: f, step}) => {
    // First the private address, then the connection.
    if (f.addPrivate) return {label: step.label, disabled: !step.busy && (step.phase !== 'offer' || !!step.error), loading: step.busy && !step.asking, onPress: step.tap};
    // A long action still runs: no other one starts.
    if (f.acting) return {label: f.signingIn ? 'Sign in' : 'Connect app', disabled: true};
    if (f.gift?.used && f.gift.locked) return {label: 'Unlock gift', opens: {page: 'gift'}};
    if (!f.identity) return {label: 'Choose an ID', opens: {page: 'ids'}, disabled: !f.users.length};
    if (f.signingIn) return 'Sign in';
    if (f.storage.used && !f.storage.complete && !f.storage.checking) return {label: 'Choose storage', opens: {page: 'storage'}};
    return {label: f.fee.foreign ? 'Pay for the storage' : 'Connect app', disabled: !f.fee.details};
  },
};
