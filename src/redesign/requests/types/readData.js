// Data for the user that asks for no signature (DataPacketRequest "for transmittal to the user") and is no
// credential offer: that one has a download address and its own sheet (credentials/ReceiveCredential.js).
// The page only shows it: nothing of it is signed or sent. Until "Done" it is an open request on Home, as every
// request; after it nothing is kept. The old screen (DataPacketRequestInfoTransmittal.js) puts the packet in the
// profile's storage; only the ID page of the old wallet UI reads that.
import React from 'react';
import {
  APP_ENCRYPTION_REQUEST_VDXF_KEY,
  AUTHENTICATION_REQUEST_VDXF_KEY,
  DATA_PACKET_REQUEST_VDXF_KEY,
  DataPacketRequestDetails,
  IDENTITY_UPDATE_REQUEST_VDXF_KEY,
} from 'verus-typescript-primitives';
import {ItemPage} from '../itemPage';
import {InfoRow, RowsCard} from '../parts';
import {problemError, PROBLEM} from '../problems';
import {encryptedForOf, expiryOf} from '../requestFacts';
import {countOf, itemsOf} from '../signItems';
import {sentToLine, whenText} from '../words';

const signInOf = request => request.details.find(d => d.getIAddressKey() === AUTHENTICATION_REQUEST_VDXF_KEY.vdxfid);
// Data that is only read: for the user, with no signature asked and no download address (a credential offer).
const isToRead = detail => {
  const flags = detail.data?.flags;
  const has = flag => !!flags && flags.and(flag).gtn(0);
  return (
    detail.getIAddressKey() === DATA_PACKET_REQUEST_VDXF_KEY.vdxfid &&
    has(DataPacketRequestDetails.FLAG_FOR_TRANSMITTAL_TO_USER) &&
    !has(DataPacketRequestDetails.FLAG_FOR_USERS_SIGNATURE) &&
    !has(DataPacketRequestDetails.FLAG_HAS_URL_FOR_DOWNLOAD)
  );
};
// The sign-in detail next to it only limits the ID, so it is no step.
const stepsOf = request => request.details.filter(d => d !== signInOf(request));
const isOnlyStep = request => stepsOf(request).length === 1;
// The other steps of the request make an answer. The button of the last step sends it.
const ANSWERED = [DATA_PACKET_REQUEST_VDXF_KEY.vdxfid, APP_ENCRYPTION_REQUEST_VDXF_KEY.vdxfid, IDENTITY_UPDATE_REQUEST_VDXF_KEY.vdxfid];
const hasAnswer = request => stepsOf(request).some(d => ANSWERED.includes(d.getIAddressKey()) && !isToRead(d));
const isLast = ({request, detail}) => stepsOf(request).at(-1) === detail;

// Who signed the packet itself, apart from the request.
async function signerOf(packet) {
  const {getIdentity} = require('../../../utils/api/channels/verusid/callCreators');
  const {convertFqnToDisplayFormat} = require('../../../utils/fullyqualifiedname');
  const id = packet.signature.identityID.toIAddress();
  const found = await getIdentity(packet.signature.systemID.toIAddress(), id);
  return convertFqnToDisplayFormat(found?.result?.fullyqualifiedname) || id;
}

function Page(a) {
  const {request, view, loaded, destination, openDetail} = a;
  return (
    <>
      <RowsCard testID="read-items">
        {view.items.map(item => (
          <InfoRow
            key={item.key}
            icon={item.checkFirst ? 'rowWarning' : 'rowDocument'}
            tone={item.checkFirst ? 'warning' : 'action'}
            label={item.title}
            value={item.summary}
            onPress={() => openDetail({key: item.key, title: item.title})}
            hint="Shows the whole item"
            testID={`read-${item.key}`}
          />
        ))}
      </RowsCard>
      <RowsCard testID="read-facts">
        <InfoRow icon="rowEye" tone="quiet" label="Only to read" value="This data asks for no signature and no answer" testID="read-only" />
        {hasAnswer(request) ? (
          <InfoRow
            icon="rowGlobe"
            tone="quiet"
            label="Your answer to the other steps"
            value={sentToLine(destination, {encrypted: !!encryptedForOf(request)})}
            sub={isLast(a) ? 'The button below finishes it' : 'After the last step'}
            testID="read-answer"
          />
        ) : null}
        {loaded.signer ? <InfoRow icon="rowPencil" tone="quiet" label="Data signed by" value={loaded.signer} testID="read-signer" /> : null}
        {view.expires ? <InfoRow icon="rowClock" tone="quiet" label="Expires" value={whenText(view.expires)} testID="read-expires" /> : null}
      </RowsCard>
    </>
  );
}

function DetailPage({view, param}) {
  const item = view.items.find(i => i.key === param?.key);
  return item ? <ItemPage item={item} bytesTitle="The data in bytes" testID="read" /> : null;
}

export default {
  id: 'readData',
  status: 'ready',
  detailKeys: [DATA_PACKET_REQUEST_VDXF_KEY.vdxfid],
  takes: isToRead,
  absorbs: [AUTHENTICATION_REQUEST_VDXF_KEY.vdxfid],
  title: 'Read',
  // Data for one ID opens only in a profile with that ID, as on the old screen. Nothing is signed.
  needsId: true,
  signs: request => (signInOf(request)?.data.recipientConstraints || []).length > 0,
  idVerb: 'For',
  verb: 'read data',
  // It can be read again: nothing goes out.
  repeats: () => true,
  noResult: true,

  read: ({request, detail}) => ({items: itemsOf(detail.data, {signed: false}), expires: expiryOf(request)}),
  // The signature inside the packet must hold, as on the old screen: before the page, and before a new ID is
  // offered for it.
  check: async ({detail}) => {
    if (!detail.data.hasSignature()) return;
    const {verifyPacketSignature} = require('../../credentials/issuerSignature');
    if (!(await verifyPacketSignature(detail.data))) throw problemError(PROBLEM.untrusted);
  },
  load: async ({detail}) => ({signer: detail.data.hasSignature() ? await signerOf(detail.data) : null}),

  topic: ({view}) => `Read ${countOf(view.items.length, 'item')}`,
  summary: ({requester}) => `${requester.name} shares this data with you.`,
  step: ({view}) => ({icon: 'rowDocument', label: `Read ${countOf(view.items.length, 'item')}`, value: 'Only to read'}),
  Page,
  DetailPage,
  detailTitle: param => param?.title,
  // As the last step it sends the answer to the others, so it says so.
  button: a => (isOnlyStep(a.request) ? 'Done' : !isLast(a) || !hasAnswer(a.request) ? 'Continue' : a.destination?.kind === 'none' ? 'Sign answer' : 'Send answer'),
  answer: async () => ({details: []}),
  homeLine: () => 'Shares data with you',
  activityLine: () => null,
};
