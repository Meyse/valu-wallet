// Data for the user that asks for no signature (DataPacketRequest "for transmittal to the user") and is no
// credential offer: that one has a download address and its own sheet (credentials/ReceiveCredential.js).
// The page only shows it: nothing is signed, sent or saved. The old screen (DataPacketRequestInfoTransmittal.js)
// also puts the packet in the profile's storage; only the ID page of the old wallet UI reads that.
import React from 'react';
import {AUTHENTICATION_REQUEST_VDXF_KEY, DATA_PACKET_REQUEST_VDXF_KEY, DataPacketRequestDetails} from 'verus-typescript-primitives';
import {ItemPage} from '../itemPage';
import {InfoRow, RowsCard} from '../parts';
import {problemError, PROBLEM} from '../problems';
import {expiryOf} from '../requestFacts';
import {countOf, itemsOf} from '../signItems';
import {whenText} from '../words';

const signInOf = request => request.details.find(d => d.getIAddressKey() === AUTHENTICATION_REQUEST_VDXF_KEY.vdxfid);
// The sign-in detail next to it only limits the ID, so it is no step.
const isOnlyStep = request => request.details.filter(d => d !== signInOf(request)).length === 1;

// The signature inside the packet, apart from the one of the request: it must hold, as on the old screen.
async function signerOf(packet) {
  const {verifyPacketSignature} = require('../../credentials/issuerSignature');
  if (!(await verifyPacketSignature(packet))) throw problemError(PROBLEM.untrusted);
  const {getIdentity} = require('../../../utils/api/channels/verusid/callCreators');
  const {convertFqnToDisplayFormat} = require('../../../utils/fullyqualifiedname');
  const id = packet.signature.identityID.toIAddress();
  const found = await getIdentity(packet.signature.systemID.toIAddress(), id);
  return convertFqnToDisplayFormat(found?.result?.fullyqualifiedname) || id;
}

function Page({view, loaded, openDetail}) {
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
        <InfoRow icon="rowEye" tone="quiet" label="Only to read" value="Nothing is signed, sent or saved" testID="read-only" />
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
  takes: detail => {
    const flags = detail.data?.flags;
    const has = flag => !!flags && flags.and(flag).gtn(0);
    return (
      has(DataPacketRequestDetails.FLAG_FOR_TRANSMITTAL_TO_USER) &&
      !has(DataPacketRequestDetails.FLAG_FOR_USERS_SIGNATURE) &&
      !has(DataPacketRequestDetails.FLAG_HAS_URL_FOR_DOWNLOAD)
    );
  },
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
  load: async ({detail}) => ({signer: detail.data.hasSignature() ? await signerOf(detail.data) : null}),

  topic: ({view}) => `Read ${countOf(view.items.length, 'item')}`,
  summary: ({requester}) => `${requester.name} shares this data with you.`,
  step: ({view}) => ({icon: 'rowDocument', label: `Read ${countOf(view.items.length, 'item')}`, value: 'Nothing is signed, sent or saved'}),
  Page,
  DetailPage,
  detailTitle: param => param?.title,
  button: ({request}) => (isOnlyStep(request) ? 'Done' : 'Continue'),
  answer: async () => ({details: []}),
  homeLine: () => 'Shares data with you',
  activityLine: () => null,
};
