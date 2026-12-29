import {signGenericResponse} from '../../api/channels/vrpc/requests/signGenericResponse';
import {requestPrivKey} from '../../auth/authBox';

let mockEnabled = true;
const mockClient = {
  getCurrentHeight: jest.fn(),
  interface: {getIdentity: jest.fn()},
  signGenericResponse: jest.fn(),
};

jest.mock('verusid-ts-client', () => ({
  primitives: {GenericResponse: function (value) { return value; }},
}));
jest.mock('../../vrpc/vrpcInterface', () => ({getVerusIdInterface: () => mockClient}));
jest.mock('../../auth/authBox', () => ({requestPrivKey: jest.fn()}));
jest.mock('../../deeplink/validator/authenticationRequestValidator', () => ({assertAuthenticationRequestsNotExpired: jest.fn()}));
jest.mock('../../deeplink/validator/appEncryptionAuthorization', () => ({}));
jest.mock('../../appAuthorization/delegatedOperations', () => ({}));
jest.mock('../../appAuthorization/enabled', () => ({isAppAuthorizationEnabled: () => mockEnabled}));

const coin = {id: 'VRSC', system_id: 'system'};
const response = {signature: {identityID: {toIAddress: () => 'user'}}};

beforeEach(() => {
  jest.clearAllMocks();
  mockEnabled = true;
  mockClient.getCurrentHeight.mockResolvedValue(100);
  mockClient.interface.getIdentity.mockResolvedValue({result: {identity: {}}});
  mockClient.signGenericResponse.mockResolvedValue('signed');
  requestPrivKey.mockResolvedValue('wif');
});

it('gives the signer everything it needs, so that nothing is read after the last review check', async () => {
  const context = {assertActive: jest.fn()};
  await expect(signGenericResponse(coin, response, context)).resolves.toBe('signed');
  expect(requestPrivKey).toHaveBeenCalledWith('VRSC', 'vrpc', context);
  expect(mockClient.signGenericResponse).toHaveBeenCalledWith(response, 'wif', {identity: {}}, 100);
});

it.each([1, 2])('does not sign when the review ends before check %i', async failing => {
  const assertActive = jest.fn(() => {
    if (assertActive.mock.calls.length === failing) throw new Error('Review ended');
  });
  await expect(signGenericResponse(coin, response, {assertActive})).rejects.toThrow('Review ended');
  expect(requestPrivKey).toHaveBeenCalledTimes(failing - 1);
  expect(mockClient.signGenericResponse).not.toHaveBeenCalled();
});

it('makes the same checks while the switch is off', async () => {
  mockEnabled = false;
  const assertActive = jest.fn();
  await signGenericResponse(coin, response, {assertActive});
  expect(assertActive).toHaveBeenCalledTimes(2);
  expect(mockClient.signGenericResponse).toHaveBeenCalledWith(response, 'wif', {identity: {}}, 100);
});
