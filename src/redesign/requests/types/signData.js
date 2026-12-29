// Sign data (DataPacketRequest; mock-up sign). One row per item, and a page with the whole item. An item
// that the wallet cannot show, or a text that can mislead, is opened and approved by itself first. The
// answer is the one of the old screen (DataPacketRequestInfo.js): one signature per item over its exact
// bytes, by the chosen VerusID. A packet that only gives data to the user is not here: a credential offer
// has its own sheet, the others keep the old screen.
import React from 'react';
import {AUTHENTICATION_REQUEST_VDXF_KEY, DATA_PACKET_REQUEST_VDXF_KEY, DataPacketRequestDetails} from 'verus-typescript-primitives';
import {NETWORK_SYSTEM} from '../../credentials/credentialOffer';
import {assertRequestTimesValid} from '../../credentials/credentialRequests';
import {ExactText, FactsCard, Heading, InfoRow, Notice, PageButton, RowsCard} from '../parts';
import {problemError, PROBLEM} from '../problems';
import {answerRows, approval, approvedBy, encryptedForOf, expiryOf, inSendTime} from '../requestFacts';
import {countOf, itemsOf, sameItems} from '../signItems';

const okKey = item => `ok:${item.key}`;
// Still to open: what the row does not say in full, and not approved for the ID that signs.
const isOpen = (item, a) => !item.whole && !approvedBy(okKey(item), a);
const paramOf = item => ({key: item.key, title: item.title});
const lower = title => (title.startsWith('JSON') ? title : title.charAt(0).toLowerCase() + title.slice(1));
// Above this, the bytes of a readable item are in pieces, not in one row.
const HEX_ROW_MAX = 4000;

function Page(a) {
  const {view, destination, openDetail} = a;
  return (
    <>
      <RowsCard testID="sign-items">
        {view.items.map(item => (
          <InfoRow
            key={item.key}
            icon={item.checkFirst ? 'rowWarning' : 'rowDocument'}
            tone={item.checkFirst ? 'warning' : 'action'}
            label={item.title}
            value={item.summary}
            word={!isOpen(item, a) ? (item.whole ? undefined : 'Checked') : item.checkFirst ? 'Check first' : undefined}
            wordTone={isOpen(item, a) ? 'warning' : undefined}
            onPress={() => openDetail(paramOf(item))}
            hint="Shows the whole item"
            testID={`sign-${item.key}`}
          />
        ))}
      </RowsCard>
      <RowsCard testID="sign-facts">
        {answerRows({destination, expires: view.expires, encryptedFor: view.encryptedFor, what: 'Signatures'}).map(({key, ...row}) => (
          <InfoRow key={key} {...row} testID={`sign-${key}`} />
        ))}
      </RowsCard>
    </>
  );
}

function DetailPage(a) {
  const {view, setChoice, param, back} = a;
  const item = view.items.find(i => i.key === param?.key);
  if (!item) return null;
  const readable = item.text != null;
  const approve = () => {
    setChoice(approval(okKey(item), a));
    back();
  };
  const longHex = item.hex.length > HEX_ROW_MAX;
  return (
    <>
      {item.warning ? <Notice text={item.warning} testID="sign-warning" /> : null}
      {readable && item.text ? <ExactText text={item.text} testID="sign-text" /> : null}
      <FactsCard
        testID="sign-item-facts"
        rows={[
          ...item.extras,
          {label: 'Size', value: countOf(item.size, 'byte')},
          {label: 'SHA-256', value: item.sha256},
          readable && !longHex && item.hex ? {label: 'What you sign, in bytes', value: item.hex} : null,
        ]}
      />
      {item.respaced ? <Notice text="Valu Wallet changed only the spaces and line breaks, so this is easy to read. The bytes on this page are exact." testID="sign-json-note" /> : null}
      {item.decoded ? (
        <>
          <Heading title="What the data holds" titleTestID="sign-decoded-title" />
          <ExactText text={item.decoded} testID="sign-decoded" />
        </>
      ) : null}
      {!readable || longHex ? (
        <>
          <Heading title="What you sign, in bytes" titleTestID="sign-bytes-title" />
          <ExactText text={item.hex} mono testID="sign-bytes" />
        </>
      ) : null}
      {isOpen(item, a) ? <PageButton label={item.checkFirst ? 'I checked this item' : 'I read this item'} onPress={approve} testID="sign-approve" /> : null}
    </>
  );
}

export default {
  id: 'signData',
  status: 'ready',
  detailKeys: [DATA_PACKET_REQUEST_VDXF_KEY.vdxfid],
  // The rule of the old handler (dataPacketRequestHandler.js): a packet for the user that asks for no
  // signature is not signed here.
  takes: detail => {
    const flags = detail.data?.flags;
    if (!flags) return true;
    const has = flag => flags.and(flag).gtn(0);
    return !has(DataPacketRequestDetails.FLAG_FOR_TRANSMITTAL_TO_USER) || has(DataPacketRequestDetails.FLAG_FOR_USERS_SIGNATURE);
  },
  // The sign-in detail next to it only limits the ID (the old handler skips its screen too).
  absorbs: [AUTHENTICATION_REQUEST_VDXF_KEY.vdxfid],
  title: 'Sign',
  needsId: true,
  // As the old screen: an ID of the main chain of the network.
  allowsId: ({request, identity}) => identity.systemID === NETWORK_SYSTEM[request.isTestnet() ? 'testnet' : 'mainnet'],
  idVerb: 'Sign as',
  verb: 'sign data',

  read: ({request, detail}) => ({
    items: itemsOf(detail.data),
    expires: expiryOf(request),
    encryptedFor: encryptedForOf(request),
  }),

  topic: ({view}) => `Sign ${countOf(view.items.length, 'item')}`,
  summary: ({view}) => (view.items.length === 1 ? 'Read it before you sign.' : 'Read each item before you sign.'),
  step: ({view}) => ({icon: 'rowDocument', label: `Sign ${countOf(view.items.length, 'item')}`, value: 'You see them before you sign'}),
  Page,
  DetailPage,
  detailTitle: param => param?.title,
  // The items that can mislead come first, then the ones that the page does not show in full.
  button: a => {
    const {view} = a;
    const open = view.items.filter(i => isOpen(i, a));
    const first = open.find(i => i.checkFirst) ?? open[0];
    if (first) return {label: `${first.checkFirst ? 'Check' : 'Read'} ${lower(first.title)}`, opens: paramOf(first)};
    return `Sign ${countOf(view.items.length, 'item')}`;
  },

  answer: async a => {
    const {request, detail, index, view, identity, sessionScope, assertActive} = a;
    if (view.items.some(i => isOpen(i, a))) throw Object.assign(new Error('Open each item before you sign.'), {plain: true});
    // Only the bytes that the pages showed.
    if (!sameItems(detail.data, view.items)) throw problemError(PROBLEM.invalid);
    const {CoinDirectory} = require('../../../utils/CoinData/CoinDirectory');
    const {buildDataPacketResponse} = require('../../../utils/deeplink/dataPacket/signDataPacket');
    const {scopedRequestContext} = require('../../../utils/deeplink/validator/appEncryptionAuthorization');
    const user = {identityID: identity.iAddress, systemID: identity.systemID};
    const responseDetail = await inSendTime(assertActive, async guard => {
      const assertReviewCurrent = () => {
        guard();
        assertRequestTimesValid(request);
      };
      const out = await buildDataPacketResponse({
        coinObj: CoinDirectory.findCoinObj(identity.chainId),
        identityAddress: identity.iAddress,
        dataPacketDetail: detail.data,
        request,
        // A request for an app of the user: signed with all keys of the ID, as Verus Mobile does.
        context: request.hasAppOrDelegatorID() ? {...scopedRequestContext(request, user, {sessionScope, assertActive: assertReviewCurrent}), detailIndex: index} : undefined,
        assertReviewCurrent,
        sessionScope,
      });
      assertReviewCurrent();
      return out;
    });
    if (!sameItems(detail.data, view.items)) throw problemError(PROBLEM.invalid);
    return {details: [responseDetail]};
  },

  result: ({view, identity, delivered, destination}) => {
    const what = countOf(view.items.length, 'item');
    return delivered === 'post'
      ? {title: `You signed ${what}`, body: `You signed as ${identity.name} for:`}
      : delivered === 'redirect'
        ? {title: 'Signatures opened', body: `Finish on ${destination.host}. You signed ${what} as ${identity.name} for:`}
        : {title: `You signed ${what}`, body: `You signed as ${identity.name}. This request gives no address, so nothing was sent.`};
  },
  homeLine: ({view}) => `Asks you to sign ${countOf(view.items.length, 'item')}`,
  activityLine: ({view, identity}) => `You signed ${countOf(view.items.length, 'item')} as ${identity.name}`,
};
