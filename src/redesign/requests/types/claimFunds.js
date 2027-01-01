// Claim the funds (and the VerusIDs) of a link that holds a key (mock-up claim). The parts are in ../claim,
// loaded when such a link opens (they use the store and the network); the contract is in ../registry.js.
// The key is a secret: no Home row, no storage (sagas/deeplink.js keeps no such link either), no log. What
// is kept while a claim is on its way are its signed transactions, never the key.
import React from 'react';
import {SPENDABLE_KEY_DETAILS_VDXF_KEY} from 'verus-typescript-primitives';

const claim = () => require('../claim/type').default;
const late = name => (...args) => claim()[name](...args);

function Page(props) {
  const {Page: ClaimPage} = claim();
  return <ClaimPage {...props} />;
}
function DetailPage(props) {
  const {DetailPage: ClaimDetailPage} = claim();
  return <ClaimDetailPage {...props} />;
}

export default {
  id: 'claimFunds',
  status: 'ready',
  detailKeys: [SPENDABLE_KEY_DETAILS_VDXF_KEY.vdxfid],
  secret: true,
  // The same link can be filled again; an empty one says so.
  repeats: () => true,
  resumes: true,
  noReply: true,
  title: 'Claim Funds',
  verb: 'claim funds',
  needsId: false,

  read: late('read'),
  load: late('load'),
  // The ID on the link gets the private address of the profile: one that has none can add it here first.
  needsPrivate: ({loaded}) => (!loaded.locked && loaded.key.model.ids.some(i => !i.hasPrivate) ? 'profile' : null),
  topic: late('topic'),
  summary: late('summary'),
  step: late('step'),
  Page,
  DetailPage,
  detailTitle: late('detailTitle'),
  button: late('button'),
  answer: late('answer'),
  unfinished: late('unfinished'),
  transactions: late('transactions'),
  afterword: late('afterword'),
  result: late('result'),
  doneLine: late('doneLine'),
  homeLine: late('homeLine'),
  activityLine: late('activityLine'),
};
