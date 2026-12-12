// The time limit of the wait after Sign (deliverShareResponse): the credential-lab prove-18 request
// with a POST response address and a stored HumanPass. Mocked at the boundary only: the signing and
// verify calls (network and keys), the encryption (native module), the POST (axios) and the clock.
import {GenericRequest, ResponseURI} from 'verus-typescript-primitives';
import {decodeHostedPacket, hostedBytes} from '../credentialOffer';
import {buildStoreEntry, listCredentials} from '../credentialStore';
import {describeCredential} from '../credentialFormat';

const passFixture = require('./fixtures/humanpass-none.json');
const askFixture = require('./fixtures/prove-18-none.json');

const mockSign = jest.fn();
const mockVerify = jest.fn();
const mockPost = jest.fn();
jest.mock('../../../utils/api/channels/vrpc/callCreators', () => ({signGenericResponse: (...a) => mockSign(...a)}));
jest.mock('../../../utils/api/channels/vrpc/requests/verifyGenericResponse', () => ({verifyGenericResponse: (...a) => mockVerify(...a)}));
jest.mock('axios', () => ({__esModule: true, default: {post: (...a) => mockPost(...a)}}));
// The request asks for an encrypted response: a ciphertext of the right length.
const mockEncrypt = jest.fn((address, hex) => Promise.resolve({encryptedData: 'ab'.repeat(hex.length / 2 + 16), ephemeralPublicKey: 'cd'.repeat(32)}));
jest.mock('react-native-verus', () => ({Tools: {encryptVerusData: (...a) => mockEncrypt(...a)}}));
jest.mock('../../../utils/CoinData/CoinDirectory', () => ({
  CoinDirectory: {getBasicCoinObj: () => ({id: 'VRSCTEST', system_id: 'iJhCezBExJHvtyH3fGhNnt2NhU4Ztkf2yq'})},
}));

import {buildShareResponse, deliverShareResponse, SEND_TIME_LIMIT_MS} from '../shareResponse';

const SYSTEM = 'iJhCezBExJHvtyH3fGhNnt2NhU4Ztkf2yq';
const TOO_LONG = 'This took too long. Nothing was sent. Try again.';

const requestTo = (uri, type) => {
  const request = GenericRequest.fromWalletDeeplinkUri(askFixture.deeplink);
  request.responseURIs = [ResponseURI.fromUriString(uri, type)];
  request.setFlags();
  return request;
};
const postRequest = () => requestTo('https://example.test/answer', ResponseURI.TYPE_POST);
const UNKNOWN = ' did not answer in time. The response may have arrived. Send it again only if it did not arrive.';
// deadline: the one set at Sign, when steps ran before the delivery (the sheet's issuer check).
const run = (request, deadline) => {
  const {mmrDescriptor, signatureData} = decodeHostedPacket(hostedBytes(passFixture.dataHex));
  const [item] = listCredentials(buildStoreEntry({mmrDescriptor, signatureData, card: describeCredential(mmrDescriptor), now: 1}));
  const response = buildShareResponse({request, storedHex: item.entry.data, systemID: SYSTEM, identityID: passFixture.recipient});
  return deliverShareResponse({request, response, sessionScope: 'scope', assertActive: () => {}, ...(deadline ? {deadline} : {})});
};
// A promise and the function that settles it, for a step that ends when the test says so.
const later = () => {
  let resolve;
  const promise = new Promise(r => (resolve = r));
  return {promise, resolve};
};
// The outcome of a run so far: pending, or what it settled with.
const watch = promise => {
  const state = {settled: false};
  promise.then(
    value => Object.assign(state, {settled: true, value}),
    error => Object.assign(state, {settled: true, error}),
  );
  return state;
};
const flush = async () => {
  for (let i = 0; i < 20; i++) await Promise.resolve();
};

describe('the wait after Sign has a time limit', () => {
  beforeEach(() => {
    jest.useFakeTimers({doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask']});
    mockSign.mockReset();
    mockSign.mockImplementation((coin, response) => Promise.resolve(response));
    mockVerify.mockReset();
    mockVerify.mockImplementation(() => Promise.resolve(true));
    mockPost.mockReset();
    mockPost.mockImplementation(() => Promise.resolve({status: 200}));
    mockEncrypt.mockClear();
  });
  afterEach(() => jest.useRealTimers());

  it('gives the delivery only the time left of the deadline set at Sign', async () => {
    const signing = later();
    mockSign.mockImplementation(() => signing.promise);
    // 35 s of the limit went to the steps before the delivery.
    const state = watch(run(postRequest(), Date.now() + 10000));
    await flush();
    jest.advanceTimersByTime(9999);
    await flush();
    expect(state.settled).toBe(false);
    jest.advanceTimersByTime(1);
    await flush();
    expect(state.error.message).toBe(TOO_LONG);
    signing.resolve(mockSign.mock.calls[0][1]);
    await flush();
    expect(mockPost).not.toHaveBeenCalled();
  });

  it('does no work when the delivery starts after the deadline set at Sign', async () => {
    const timersBefore = jest.getTimerCount();
    const state = watch(run(postRequest(), Date.now()));
    await flush();
    expect(state.error.message).toBe(TOO_LONG);
    expect(mockEncrypt).not.toHaveBeenCalled();
    expect(mockSign).not.toHaveBeenCalled();
    expect(mockPost).not.toHaveBeenCalled();
    expect(jest.getTimerCount()).toBe(timersBefore);
  });

  it('sends once when the run ends in time, also a slow run of 32 s (seen in a device test)', async () => {
    const signing = later();
    mockSign.mockImplementation(() => signing.promise);
    const request = postRequest();
    const timersBefore = jest.getTimerCount();
    const state = watch(run(request));
    await flush();
    jest.advanceTimersByTime(32000);
    signing.resolve(mockSign.mock.calls[0][1]);
    await flush();
    expect(state).toMatchObject({settled: true, value: 'post'});
    expect(mockPost).toHaveBeenCalledTimes(1);
    expect(mockPost.mock.calls[0][0]).toBe('https://example.test/answer');
    // The limit's timer is cleared at the end, at once: no timer is left waiting.
    expect(jest.getTimerCount()).toBe(timersBefore);
    // A timer that fires after the end changes nothing.
    jest.advanceTimersByTime(60000);
    await flush();
    expect(state).toMatchObject({settled: true, value: 'post'});
  });

  it('clears the limit at once when the run fails in time', async () => {
    mockVerify.mockImplementation(() => Promise.resolve(false));
    const timersBefore = jest.getTimerCount();
    const state = watch(run(postRequest()));
    await flush();
    expect(state.error.message).toMatch(/did not verify/);
    expect(jest.getTimerCount()).toBe(timersBefore);
    expect(mockPost).not.toHaveBeenCalled();
  });

  it('sends nothing when the run resumes after the limit before the late timer fired (POST)', async () => {
    const signing = later();
    mockSign.mockImplementation(() => signing.promise);
    const state = watch(run(postRequest()));
    await flush();
    // The clock passes the limit, but the timer has not fired (a busy or paused JS thread).
    jest.setSystemTime(Date.now() + SEND_TIME_LIMIT_MS + 1);
    signing.resolve(mockSign.mock.calls[0][1]);
    await flush();
    expect(mockPost).not.toHaveBeenCalled();
    expect(state.settled).toBe(true);
    expect(state.error.message).toBe(TOO_LONG);
  });

  it('sends nothing when the run resumes after the limit before the late timer fired (redirect)', async () => {
    const {Linking} = require('react-native');
    const openURL = jest.spyOn(Linking, 'openURL').mockImplementation(() => Promise.resolve());
    try {
      const verifying = later();
      mockVerify.mockImplementation(() => verifying.promise);
      const state = watch(run(requestTo('https://example.test/back', ResponseURI.TYPE_REDIRECT)));
      await flush();
      jest.setSystemTime(Date.now() + SEND_TIME_LIMIT_MS + 1);
      verifying.resolve(true);
      await flush();
      expect(openURL).not.toHaveBeenCalled();
      expect(state.error.message).toBe(TOO_LONG);
    } finally {
      openURL.mockRestore();
    }
  });

  it('names only the host name when the POST address holds user information', async () => {
    mockPost.mockImplementation(() => new Promise(() => {}));
    const state = watch(run(requestTo('https://alice:secret@example.test:8443/answer?token=t1', ResponseURI.TYPE_POST)));
    await flush();
    expect(mockPost).toHaveBeenCalledTimes(1);
    jest.advanceTimersByTime(SEND_TIME_LIMIT_MS);
    await flush();
    expect(state.error.message).toBe(`example.test${UNKNOWN}`);
  });

  it('says "The requester" when the redirect address has no host, never the address', async () => {
    const {Linking} = require('react-native');
    const openURL = jest.spyOn(Linking, 'openURL').mockImplementation(() => new Promise(() => {}));
    try {
      const state = watch(run(requestTo('requesterapp:answer/alice', ResponseURI.TYPE_REDIRECT)));
      await flush();
      expect(openURL).toHaveBeenCalledTimes(1);
      jest.advanceTimersByTime(SEND_TIME_LIMIT_MS);
      await flush();
      expect(state.error.message).toBe(`The requester${UNKNOWN}`);
    } finally {
      openURL.mockRestore();
    }
  });

  it('fails at the limit when signing does not end, and nothing is sent', async () => {
    mockSign.mockImplementation(() => new Promise(() => {}));
    const state = watch(run(postRequest()));
    await flush();
    // The limit is 45 s.
    jest.advanceTimersByTime(44999);
    await flush();
    expect(state.settled).toBe(false);
    jest.advanceTimersByTime(1);
    await flush();
    expect(state.settled).toBe(true);
    expect(state.error.message).toBe(TOO_LONG);
    expect(mockPost).not.toHaveBeenCalled();
  });

  it('drops a late signature: the late run sends nothing and the result stays the failure', async () => {
    const signing = later();
    mockSign.mockImplementation(() => signing.promise);
    const state = watch(run(postRequest()));
    await flush();
    jest.advanceTimersByTime(SEND_TIME_LIMIT_MS);
    await flush();
    expect(state.error.message).toBe(TOO_LONG);
    signing.resolve(mockSign.mock.calls[0][1]);
    await flush();
    expect(mockVerify).not.toHaveBeenCalled();
    expect(mockPost).not.toHaveBeenCalled();
    expect(state.error.message).toBe(TOO_LONG);
    expect(state.value).toBeUndefined();
  });

  it('drops a late verify result: nothing is sent', async () => {
    const verifying = later();
    mockVerify.mockImplementation(() => verifying.promise);
    const state = watch(run(postRequest()));
    await flush();
    jest.advanceTimersByTime(SEND_TIME_LIMIT_MS);
    verifying.resolve(true);
    await flush();
    expect(state.error.message).toBe(TOO_LONG);
    expect(mockPost).not.toHaveBeenCalled();
  });

  it('does not say failed when the POST had started: it cancels the POST and says the result is not known', async () => {
    mockPost.mockImplementation(() => new Promise(() => {}));
    const state = watch(run(postRequest()));
    await flush();
    expect(mockPost).toHaveBeenCalledTimes(1);
    const {signal} = mockPost.mock.calls[0][2];
    expect(signal.aborted).toBe(false);
    jest.advanceTimersByTime(SEND_TIME_LIMIT_MS);
    await flush();
    expect(signal.aborted).toBe(true);
    expect(state.error.message).toBe(`example.test${UNKNOWN}`);
    expect(state.error.message).not.toMatch(/Nothing was sent/);
  });

  it('sends once on Try again after a time-out, and the timed-out run still sends nothing', async () => {
    const first = later();
    mockSign.mockImplementationOnce(() => first.promise);
    const request = postRequest();
    const failed = watch(run(request));
    await flush();
    jest.advanceTimersByTime(SEND_TIME_LIMIT_MS);
    await flush();
    expect(failed.error.message).toBe(TOO_LONG);
    // Try again: this run signs at once and sends.
    const retried = watch(run(request));
    await flush();
    expect(retried).toMatchObject({settled: true, value: 'post'});
    expect(mockPost).toHaveBeenCalledTimes(1);
    // The first run's signature arrives late: it is dropped, no second send.
    first.resolve(mockSign.mock.calls[0][1]);
    await flush();
    expect(mockPost).toHaveBeenCalledTimes(1);
  });
});
