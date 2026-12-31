// Pay an invoice (mock-ups pay, pay-confirm): a VerusPay invoice in a GenericRequest, or as the older
// invoice link. The page, then the confirm sheet with Face ID, fingerprint or password, then one transaction. Nothing goes back to the
// requester: the payment is the answer. The parts are in ../pay, loaded when an invoice opens (they use
// the store and the network); the contract is in ../registry.js.
import React from 'react';
import {VERUSPAY_INVOICE_DETAILS_VDXF_KEY, VERUSPAY_INVOICE_VDXF_KEY, VerusPayInvoice} from 'verus-typescript-primitives';

const pay = () => require('../pay/type').default;
const late = name => (...args) => pay()[name](...args);

// The invoices of a request: the details of a GenericRequest, or the one of the older link.
const invoicesOf = request =>
  Array.isArray(request.details) ? request.details.filter(d => d.getIAddressKey() === VERUSPAY_INVOICE_DETAILS_VDXF_KEY.vdxfid).map(d => d.data) : [request.details];

function Page(props) {
  const {Page: PayPage} = pay();
  return <PayPage {...props} />;
}
function DetailPage(props) {
  const {DetailPage: PayWithPage} = pay();
  return <PayWithPage {...props} />;
}

export default {
  id: 'pay',
  status: 'ready',
  detailKeys: [VERUSPAY_INVOICE_DETAILS_VDXF_KEY.vdxfid],
  // The older link (VerusPayInvoice, from before GenericRequest).
  link: {
    id: VERUSPAY_INVOICE_VDXF_KEY.vdxfid,
    // The bytes of the link itself (without the key in front).
    hexOf: data => VerusPayInvoice.fromJson(data).toBuffer(false).toString('hex'),
    parse: hex => {
      const invoice = new VerusPayInvoice();
      invoice.fromBuffer(Buffer.from(hex, 'hex'), 0, VERUSPAY_INVOICE_VDXF_KEY.vdxfid);
      return invoice;
    },
    detailOf: invoice => ({data: invoice.details}),
    check: invoice => require('../pay/link').checkInvoiceLink(invoice),
    // It ends at a block, not at a time: `load` and the tap ask the network (pay/invoice.js).
    assertInTime: () => {},
    // Nothing goes back to the requester.
    destinationOf: () => ({kind: 'none', host: null}),
    deliver: async () => 'none',
  },
  title: 'Pay',
  verb: 'pay',
  needsId: false,
  resumes: true,
  noReply: true,
  pays: true,
  // What can pay depends on the steps before it (a gift that covers the invoice).
  loadsInTurn: true,

  // An invoice with no end and no number of its own (the same amount to the same address, a poster) has
  // the same bytes each time it is asked: it can be paid again, and the page says when it was paid.
  repeats: request => !request.hasRequestID?.() && invoicesOf(request).every(d => !d.expires()),

  read: late('read'),
  load: late('load'),
  topic: late('topic'),
  step: late('step'),
  Page,
  DetailPage,
  detailTitle: () => 'Pay with',
  button: late('button'),
  confirm: late('confirm'),
  answer: late('answer'),
  unfinished: late('unfinished'),
  transactions: late('transactions'),
  result: late('result'),
  doneLine: late('doneLine'),
  homeLine: late('homeLine'),
  activityLine: late('activityLine'),
};
