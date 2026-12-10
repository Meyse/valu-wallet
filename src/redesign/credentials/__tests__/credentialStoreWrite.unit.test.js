// Accept writes through the attestation dispatcher. When the stored credentials of the account do
// not decrypt or parse, the write must stop: one Accept must never replace them all. Mocked: the
// encrypted file (storage), the session password and the cipher (system boundaries).
const mockFile = {current: {}};
const mockWritten = [];
const mockState = {authentication: {activeAccount: {accountHash: 'acc'}, signedIn: true}};
jest.mock('../../../store', () => ({__esModule: true, default: {getState: () => mockState, dispatch: jest.fn()}}));
jest.mock('../../../actions/actions/updates/sessionRequests', () => ({captureSessionScope: () => 'scope', sessionScopeIsCurrent: () => true}));
jest.mock('../../../utils/auth/authBox', () => ({requestPassword: () => Promise.resolve('pw')}));
jest.mock('../../../utils/seedCrypt', () => ({
  // "enc:" + text stands for the encrypted text; anything else does not decrypt.
  decryptkey: (pw, text) => (typeof text === 'string' && text.startsWith('enc:') ? text.slice(4) : false),
  encryptkey: (pw, text) => Promise.resolve(`enc:${text}`),
}));
jest.mock('../../../utils/nativeStore/attestationDataStorage', () => ({
  updateAttestationDataForUser: async (accountHash, update) => {
    const next = await update(mockFile.current);
    mockWritten.push(next);
    mockFile.current = next;
    return next;
  },
  storeAttestationDataForUser: jest.fn(),
  deleteAttestationDataForUser: jest.fn(),
  loadAttestationDataForUser: jest.fn(),
  clearCorruptedAttestationDataForUser: jest.fn(),
}));
import {saveCredential} from '../credentialStore';
import {ATTESTATIONS_PROVISIONED} from '../../../utils/constants/attestations';

describe('saving an accepted credential', () => {
  beforeEach(() => {
    mockWritten.length = 0;
  });

  it('adds the new entry to the stored ones', async () => {
    mockFile.current = {[ATTESTATIONS_PROVISIONED]: `enc:${JSON.stringify({old: {name: 'Old'}})}`};
    await saveCredential({fresh: {name: 'New'}}, 'acc');
    expect(JSON.parse(mockFile.current[ATTESTATIONS_PROVISIONED].slice(4))).toEqual({old: {name: 'Old'}, fresh: {name: 'New'}});
  });

  it.each([
    ['does not decrypt', 'not-decryptable'],
    ['is not JSON', 'enc:{not json'],
    ['is not an object', 'enc:"text"'],
  ])('writes nothing when the stored data %s', async (_, stored) => {
    mockFile.current = {[ATTESTATIONS_PROVISIONED]: stored};
    await expect(saveCredential({fresh: {name: 'New'}}, 'acc')).rejects.toMatchObject({code: 'ATTESTATIONS_UNREADABLE'});
    expect(mockWritten).toHaveLength(0);
    expect(mockFile.current[ATTESTATIONS_PROVISIONED]).toBe(stored);
  });
});
