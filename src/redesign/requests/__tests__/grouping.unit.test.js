// Which requests the wallet takes in one link: the rule of the Verus library, and then what the sheet can do.
// Sign in and pay (mock-up combined): the grouping, the checks and the steps are real, with a small ready type
// on the real invoice in the place of types/pay.js.
import {
  AUTHENTICATION_RESPONSE_VDXF_KEY,
  BigNumber,
  CreateWalletBackupDetailsOrdinalVDXFObject,
  DataPacketRequestDetails,
  DataPacketRequestOrdinalVDXFObject,
  DEST_PKH,
  TransferDestination,
  VerusPayInvoiceDetails,
  VerusPayInvoiceDetailsOrdinalVDXFObject,
} from 'verus-typescript-primitives';

jest.mock('axios', () => require('../testKit').mockAxios);
jest.mock('../../../store', () => ({__esModule: true, default: require('../testKit').mockStore}));
jest.mock('../../../utils/auth/authBox', () => require('../testKit').mockAuthBox);
jest.mock('../../../utils/nativeStore/attestationDataStorage', () => require('../testKit').mockFileStore);
jest.mock('../../../utils/seedCrypt', () => ({decryptkey: (pw, text) => text}));
jest.mock('../../../actions/actions/attestations/dispatchers/attestations', () => require('../testKit').mockAttestations);
jest.mock('../../components/Layout', () => ({BACK_SIZE: 44, BackButton: () => null, SheetConfirmButton: () => null}));
jest.mock('../../components/Icon', () => () => null);
jest.mock('../../components/Sheet', () => require('../testKit').mockSheet);
jest.mock('react-native-safe-area-context', () => ({useSafeAreaInsets: () => ({top: 0, bottom: 0, left: 0, right: 0})}));

const mockPay = jest.fn();
jest.mock('../types/pay', () => {
  const {View} = require('react-native');
  const p = require('verus-typescript-primitives');
  const type = {
    id: 'pay',
    status: 'ready',
    detailKeys: [p.VERUSPAY_INVOICE_DETAILS_VDXF_KEY.vdxfid],
    title: 'Pay',
    verb: 'pay',
    read: ({detail}) => ({amount: detail.data.amount.toString()}),
    topic: () => 'Pay',
    summary: () => 'Pay this.',
    step: ({view}) => ({icon: 'rowCoin', label: 'Pay', value: view.amount}),
    Page: () => <View testID="pay-page" />,
    button: () => 'Pay',
    confirm: ({view}) => ({title: 'Pay?', body: '', facts: [{label: 'Amount', value: view.amount}], button: 'Pay'}),
    answer: async ({broadcast, view}) => ({details: [], value: await broadcast(() => mockPay(view.amount))}),
    homeLine: () => 'Asks you to pay',
    activityLine: () => 'You paid',
  };
  return {__esModule: true, default: type};
});

import {ALICE, closeSheets, find, hexOf, openSheet, press, problemIn, readAnswer, resetWorld, signedRequest, signInDetail, TESTNET, textOf, until, world} from '../testKit';
import * as requests from '../../credentials/credentialRequests';

const invoice = () => {
  const data = new VerusPayInvoiceDetails({
    amount: new BigNumber(100000000),
    destination: new TransferDestination({type: DEST_PKH, destinationBytes: Buffer.alloc(20, 0x24)}),
    requestedcurrencyid: TESTNET,
  });
  data.setFlags({isTestnet: true});
  return new VerusPayInvoiceDetailsOrdinalVDXFObject({data});
};
const packet = () => new DataPacketRequestOrdinalVDXFObject({data: new DataPacketRequestDetails({flags: DataPacketRequestDetails.FLAG_FOR_USERS_SIGNATURE, signableObjects: ['Hello']})});
const backup = () => new CreateWalletBackupDetailsOrdinalVDXFObject();

let unbind;
beforeEach(() => {
  requests.clearRequests();
  unbind = requests.bindKeptRequests(resetWorld());
  world.node = {getcurrency: () => ({currencyid: TESTNET, name: 'VRSCTEST', fullyqualifiedname: 'VRSCTEST', options: 264, bestcurrencystate: {}})};
  mockPay.mockReset().mockResolvedValue('ab'.repeat(32));
});
afterEach(async () => {
  await closeSheets();
  unbind();
});

it('sign in and pay: both steps, one payment, and one sign-in reply after it', async () => {
  const {tree} = await openSheet(hexOf(await signedRequest({details: [signInDetail(), invoice()]})));
  for (const words of ['Request: 2 steps', 'asks you to sign in and then pay.', '1. Sign in', '2. Pay']) expect(textOf(tree)).toContain(words);
  await press(tree, 'request-confirm');
  await until(() => find(tree, 'pay-page'));
  expect(world.posts).toHaveLength(0);
  await press(tree, 'request-confirm');
  await press(tree, 'request-confirm-send');
  await until(() => find(tree, 'request-done'));
  expect(mockPay.mock.calls).toEqual([['100000000']]);
  expect(world.posts).toHaveLength(1);
  const {response, valid, signer} = await readAnswer(world.posts[0].body);
  expect([valid, signer]).toEqual([true, ALICE.iAddress]);
  expect(response.details.map(d => d.getIAddressKey())).toEqual([AUTHENTICATION_RESPONSE_VDXF_KEY.vdxfid]);
});

it.each([
  ['a backup before a sign-in', () => [backup(), signInDetail()]],
  ['two data packets', () => [packet(), packet()]],
  ['data to sign before an invoice', () => [packet(), invoice()]],
])('takes %s, as the library does', async (name, details) => {
  await expect(requests.validateIncomingRequest(await signedRequest({details: details()}))).resolves.toEqual({delegated: false});
});

it.each([
  ['two sign-ins', () => [signInDetail(), signInDetail()]],
  ['two invoices', () => [invoice(), invoice()]],
  ['an invoice before the sign-in', () => [invoice(), signInDetail()]],
  ['a backup after the sign-in', () => [signInDetail(), backup()]],
])('refuses %s, also with a valid signature', async (name, details) => {
  const {tree} = await openSheet(hexOf(await signedRequest({details: details()})));
  expect(problemIn(tree).title).toBe('Request not supported');
  expect(find(tree, 'request-confirm')).toBeFalsy();
  expect(world.posts).toHaveLength(0);
});
