// Replies carry signature data version 1 since the "Connect app" engine is on (utils/appAuthorization/enabled.js).
// Every kind of reply that the wallet makes goes the way of the sheets here (runRequest.js, delivery.js), and the
// requester's side checks it with the client library. The answer to a connect request: connectApp.unit.test.js;
// to a phone of a connected app: connectedAppSignIn.unit.test.js.
jest.mock('axios', () => require('../testKit').mockAxios);
jest.mock('../../../store', () => ({__esModule: true, default: require('../testKit').mockStore}));
jest.mock('../../../utils/auth/authBox', () => require('../testKit').mockAuthBox);
jest.mock('../../../utils/nativeStore/attestationDataStorage', () => require('../testKit').mockFileStore);
jest.mock('../../../utils/seedCrypt', () => ({decryptkey: (pw, text) => text}));
jest.mock('../../../actions/actions/attestations/dispatchers/attestations', () => require('../testKit').mockAttestations);
jest.mock('react-native-verus', () => require('../chainKit').mockSapling);
jest.mock('../../components/Layout', () => ({BACK_SIZE: 44, BackButton: () => null, SheetConfirmButton: () => null, useRevealOnFocus: () => () => {}}));
jest.mock('../../components/Icon', () => () => null);
jest.mock('../../components/Sheet', () => require('../testKit').mockSheet);
jest.mock('react-native-safe-area-context', () => ({useSafeAreaInsets: () => ({top: 0, bottom: 0, left: 0, right: 0})}));

import {
  AppEncryptionRequestDetails,
  AppEncryptionRequestOrdinalVDXFObject,
  AuthenticationResponseDetails,
  AuthenticationResponseOrdinalVDXFObject,
  CompactIAddressObject,
  DataDescriptor,
  DataResponseDetails,
  DataResponseOrdinalVDXFObject,
  IdentityUpdateResponseDetails,
  IdentityUpdateResponseOrdinalVDXFObject,
  VerifiableSignatureData,
} from 'verus-typescript-primitives';
import {validateIncomingRequest} from '../../credentials/credentialRequests';
import {openAnswer, REPLY_TO} from '../chainKit';
import {ALICE, readAnswer, resetWorld, signedRequest, signInDetail, TESTNET, world} from '../testKit';
import {createRun} from '../runRequest';

const requestID = CompactIAddressObject.fromFQN('login@', 'VRSCTEST');
const login = () => new AuthenticationResponseOrdinalVDXFObject({data: new AuthenticationResponseDetails({requestID})});
const update = () => new IdentityUpdateResponseOrdinalVDXFObject({data: new IdentityUpdateResponseDetails({requestID, txid: Buffer.from('ab'.repeat(32), 'hex')})});
const data = flags =>
  new DataResponseOrdinalVDXFObject({
    data: new DataResponseDetails({
      requestID,
      data: new DataDescriptor(flags ? {flags, objectdata: Buffer.from('cc'.repeat(40), 'hex'), epk: Buffer.alloc(32, 7)} : {objectdata: Buffer.from('shared or signed data')}),
    }),
  });
const encryptionDetail = () => new AppEncryptionRequestOrdinalVDXFObject({data: new AppEncryptionRequestDetails({requestID, encryptResponseToAddress: REPLY_TO})});

beforeEach(() => resetWorld());

const deliver = async (request, details) => {
  const type = {id: 'any', answer: async () => ({details})};
  const run = createRun({hex: request.toBuffer().toString('hex'), owner: 'A', steps: [{type, detail: request.details[0], index: 0}]});
  await run.answer(0, {args: {choice: {}}, identityKey: 'x', assertActive: () => {}});
  return run.deliver({request, identity: {...ALICE, systemID: TESTNET}, assertActive: () => {}});
};

it.each([
  ['a sign-in', [login], {}],
  ['an ID change', [update], {}],
  ['a shared credential, and signed data', [() => data()], {}],
  ['an encryption address (signed with every key of the ID)', [login, () => data(DataDescriptor.FLAG_ENCRYPTED_DATA)], {details: () => [signInDetail(), encryptionDetail()]}],
  ['more than one step', [login, update, () => data()], {}],
  ['an answer that is encrypted as a whole', [login, update], {encryptResponseToAddress: REPLY_TO}],
])('%s verifies with the client library', async (name, make, {details, ...options}) => {
  const request = await signedRequest({...options, ...(details ? {details: details()} : null)});
  await validateIncomingRequest(request);
  const answers = make.map(m => m());
  expect(await deliver(request, answers)).toBe('post');
  const {response, valid, signer} = await readAnswer(world.posts[0].body);
  expect([valid, signer]).toEqual([true, ALICE.iAddress]);
  expect(response.signature.version.eq(VerifiableSignatureData.DEFAULT_VERSION)).toBe(true);
  expect(response.signature.version.toNumber()).toBe(1);
  expect(response.signature.systemID.toIAddress()).toBe(TESTNET);
  expect(Buffer.from(response.requestHash).equals(request.getRawDataSha256())).toBe(true);
  // The bytes hold exactly the answers, in their order.
  const read = options.encryptResponseToAddress ? openAnswer(response).details : response.details;
  expect(read.map(d => d.toBuffer().toString('hex'))).toEqual(make.map(m => m().toBuffer().toString('hex')));
  expect(response.toBuffer().equals(world.posts[0].body)).toBe(true);
  // One changed byte of the signature: the library refuses it.
  const changed = Buffer.from(response.signature.signatureAsVch);
  changed[30] ^= 1; // eslint-disable-line no-bitwise
  response.signature.signatureAsVch = changed;
  expect((await readAnswer(response.toBuffer())).valid).toBe(false);
});
