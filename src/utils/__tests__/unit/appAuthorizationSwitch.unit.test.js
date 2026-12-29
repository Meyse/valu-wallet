import {Buffer} from 'buffer';
import BN from 'bn.js';
import {createAppAuthorizationRequest} from 'verusid-ts-client';
import {
  AuthenticationRequestDetails,
  AuthenticationRequestOrdinalVDXFObject,
  GenericRequest,
  I_ADDR_VERSION,
  SaplingPaymentAddress,
  VerusPayInvoiceDetails,
  VerusPayInvoiceDetailsOrdinalVDXFObject,
  VerifiableSignatureData,
  CompactIAddressObject,
  toBase58Check,
} from 'verus-typescript-primitives';

const mockAuthorize = jest.fn();
let mockEnabled = false;

jest.mock('../../deeplink/validator/appEncryptionAuthorization', () => ({
  assertSignedRequestAuthorization: (...args) => mockAuthorize(...args),
}));
jest.mock('../../deeplink/validator/verusPayInvoiceDetailsValidator', () => ({
  validateVerusPayInvoiceVDXFObject: jest.fn(),
}));
jest.mock('../../appAuthorization/enabled', () => ({
  ...jest.requireActual('../../appAuthorization/enabled'),
  isAppAuthorizationEnabled: () => mockEnabled,
}));

const {
  assertSupportedGenericRequest,
  validateGenericRequest,
} = require('../../deeplink/validator/envelopeValidator');

const address = marker => toBase58Check(Buffer.alloc(20, marker), I_ADDR_VERSION);
const authorization = (overrides = {}) => {
  const createdAt = Math.floor(Date.now() / 1000);
  const request = createAppAuthorizationRequest({
    appID: address(1),
    delegate: {identityID: address(2), systemID: address(3)},
    requestID: address(4),
    createdAt: new BN(createdAt),
    expiryTime: new BN(createdAt + 3600),
    encryptResponseToAddress: new SaplingPaymentAddress({
      d: Buffer.alloc(11, 1),
      pkD: Buffer.alloc(32, 2),
    }),
    ...overrides,
  });
  request.signature.signatureAsVch = Buffer.from('fixture signature');
  return request;
};
const signedBy = details => new GenericRequest({
  signature: new VerifiableSignatureData({
    systemID: CompactIAddressObject.fromAddress(address(3)),
    identityID: CompactIAddressObject.fromAddress(address(2)),
    signatureAsVch: Buffer.from('fixture signature'),
  }),
  appOrDelegatorID: CompactIAddressObject.fromAddress(address(1)),
  details: [details],
});
const invoice = () => signedBy(new VerusPayInvoiceDetailsOrdinalVDXFObject({
  data: new VerusPayInvoiceDetails({requestedcurrencyid: address(3)}),
}));
const signIn = () => signedBy(
  new AuthenticationRequestOrdinalVDXFObject({data: new AuthenticationRequestDetails()}),
);

beforeEach(() => {
  mockEnabled = false;
  mockAuthorize.mockReset().mockResolvedValue({});
});

it('ships with the switch off', () => {
  expect(jest.requireActual('../../appAuthorization/enabled').APP_AUTHORIZATION_ENABLED).toBe(false);
});

it('refuses an app authorization before any lookup or key access while the switch is off', async () => {
  const request = authorization();
  expect(() => assertSupportedGenericRequest(request)).toThrow('No validator function found');
  await expect(validateGenericRequest(request)).rejects.toThrow('No validator function found');
  expect(mockAuthorize).not.toHaveBeenCalled();
});

it('admits a complete app authorization while the switch is on', async () => {
  mockEnabled = true;
  const request = authorization();
  expect(() => assertSupportedGenericRequest(request)).not.toThrow();
  await expect(validateGenericRequest(request)).resolves.toEqual({delegated: false});
  expect(mockAuthorize).toHaveBeenCalledWith(request, undefined);
});

it('keeps the refusal of an app on another chain while the switch is on', async () => {
  mockEnabled = true;
  const request = authorization({delegatorSystemID: address(9)});
  expect(request.hasDelegatorSystemID()).toBe(true);
  expect(() => assertSupportedGenericRequest(request)).toThrow('another chain');
  await expect(validateGenericRequest(request)).rejects.toThrow('another chain');
  expect(mockAuthorize).not.toHaveBeenCalled();
});

it('takes only a sign-in from a connected app, and says that such an app signed it', async () => {
  mockEnabled = true;
  const {DELEGATED_DETAIL_KEYS} = jest.requireActual('../../appAuthorization/enabled');
  const {AUTHENTICATION_REQUEST_VDXF_KEY} = require('verus-typescript-primitives');
  // An invoice or an ID update must never be in this list: their broadcast has no one-time approval.
  expect(DELEGATED_DETAIL_KEYS).toEqual([AUTHENTICATION_REQUEST_VDXF_KEY.vdxfid]);

  mockAuthorize.mockResolvedValue({delegated: true});
  await expect(validateGenericRequest(invoice())).rejects.toThrow('from a connected app');
  await expect(validateGenericRequest(signIn())).resolves.toEqual({delegated: true});

  mockAuthorize.mockResolvedValue({});
  await expect(validateGenericRequest(invoice())).resolves.toEqual({delegated: false});
  await expect(validateGenericRequest(signIn())).resolves.toEqual({delegated: false});
});

it.each([
  'The active profile must fully control the identity signing threshold.',
  'The active profile must fully control every signing authority at the request signing height.',
  'The active profile cannot use the required identity signing keys.',
])('marks "%s" so that another wallet can be offered', async message => {
  mockEnabled = true;
  mockAuthorize.mockRejectedValue(new Error(message));
  await expect(validateGenericRequest(authorization())).rejects.toMatchObject({
    message, code: 'DELEGATED_SIGNER_ACCOUNT_REQUIRED',
  });
  mockAuthorize.mockRejectedValue(new Error('Failed to verify request signature'));
  const error = await validateGenericRequest(authorization()).catch(value => value);
  expect(error.code).toBeUndefined();
});

it('checks identity updates for app approvals only while the switch is on', () => {
  const {AuthorizationCredential, IdentityUpdateRequestOrdinalVDXFObject} = require('verus-typescript-primitives');
  const {validateIdentityUpdateRequestVDXFObject} = require('../../deeplink/validator/identityUpdateRequestValidator');
  const detail = Object.assign(Object.create(IdentityUpdateRequestOrdinalVDXFObject.prototype), {
    data: {identity: {credentialKey: AuthorizationCredential.CREDENTIAL_KEY}},
  });
  const request = {getDetails: () => detail};
  expect(() => validateIdentityUpdateRequestVDXFObject(request, 0)).not.toThrow();
  mockEnabled = true;
  expect(() => validateIdentityUpdateRequestVDXFObject(request, 0)).toThrow('app authorization review');
});
