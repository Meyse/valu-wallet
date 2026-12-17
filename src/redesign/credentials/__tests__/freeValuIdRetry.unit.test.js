// The claim tried again after the server's transient failure (staging, measured 2026-12-18): two
// claims at the same moment, the second answered with HTTP 200, no decision and {success: false,
// error: "The name commitment for <label>.ValuID.VRSCTEST@ failed: Unable to prepare offer tx:
// bad-txns-inputs-spent"}. Expected values come from the brief of 2026-12-18 (retry only that
// reply, same label, key and ID address, a fresh deep link and signature per try, at most 3
// retries, waits 1 s + random 0-4 s, 5 s + random 0-2 s, 15 s + random 0-2 s; a profile change stops).
jest.mock('verusid-ts-client', () => {
  class Plain {
    constructor(v) {
      Object.assign(this, v);
    }
  }
  const actual = jest.requireActual('verusid-ts-client');
  return {
    ...actual,
    primitives: {
      ...actual.primitives,
      LoginConsentProvisioningChallenge: class extends Plain {},
      LoginConsentProvisioningRequest: class extends Plain {},
      LoginConsentProvisioningResponse: class extends Plain {},
      LoginConsentRequest: {
        fromWalletDeeplinkUri: uri => ({challenge: {challenge_id: `challenge-of-${uri}`}, system_id: 'iSystem', signing_id: 'iValuSigner'}),
      },
      LOGIN_CONSENT_PROVISIONING_RESULT_STATE_FAILED: {vdxfid: 'iFailed'},
    },
  };
});

import {nameAndParentAddrToIAddr} from 'verus-typescript-primitives';
import {isTransientProvisionFailure} from '../freeValuId';
import {claimFreeValuIdRetrying, retryDelay} from '../freeValuIdRetry';

const VALUID_TESTNET = 'iBAkjbAzw9ruR4nRbud9UGzrPftmkpU4GQ';
const PENDING = 'i4MTVaYamSYTSEMRJaaHxKypmmCMack2LZ';
const LABEL = 'bob_4821';
const derived = nameAndParentAddrToIAddr(LABEL, VALUID_TESTNET);
// The measured reply, word for word.
const TRANSIENT = {success: false, error: `The name commitment for ${LABEL}.ValuID.VRSCTEST@ failed: Unable to prepare offer tx: bad-txns-inputs-spent`};
const ACCEPTED = {signing_id: 'iValuSigner', decision: {result: {state: PENDING, identity_address: derived}}};

const makeState = () => ({
  authentication: {
    sessionEpoch: 3,
    activeAccount: {accountHash: 'h1', testnetOverrides: {VRSC: 'VRSCTEST'}, keys: {VRSCTEST: {vrpc: {addresses: ['RAddressOfProfile']}}}},
  },
});

// replies: one per provisioning request, in order (an Error is thrown).
const setup = (replies, {onWait, verify = async () => true} = {}) => {
  const state = makeState();
  let link = 0;
  const waits = [];
  const valu = {
    getValuIdDeepLink: jest.fn(async () => ({success: true, data: `deeplink-${++link}`})),
    provisionIdentityRequest: jest.fn(async () => {
      const r = replies.shift();
      if (r instanceof Error) throw r;
      return r;
    }),
  };
  const sign = jest.fn(async (coin, request) => ({signedFor: request.challenge.challenge_id, name: request.challenge.name, address: request.signing_address}));
  const onSend = jest.fn(async () => {});
  const run = claimFreeValuIdRetrying(
    LABEL,
    {getState: () => state, onSend},
    {
      wait: jest.fn(async ms => {
        waits.push(ms);
        if (onWait) onWait(state, waits.length);
      }),
      random: () => 0.5,
      claimDeps: {valu, sign, setRequested: jest.fn(async () => {}), updatePending: async () => {}, findCoin: id => ({id}), verify, uid: () => 'u'},
    },
  );
  return {run, valu, sign, onSend, waits, state};
};

describe('free ValuID: the server\'s transient failure is tried again with the same name', () => {
  let warn;
  beforeEach(() => {
    warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
  });
  afterEach(() => warn.mockRestore());

  it('the measured reply is transient; refusals, decisions and other failures are not', () => {
    expect(isTransientProvisionFailure(TRANSIENT)).toBe(true);
    expect(isTransientProvisionFailure({success: false, error: 'Unable to prepare offer tx'})).toBe(true);
    expect(isTransientProvisionFailure({success: false, error: 'bad-txns-inputs-spent'})).toBe(true);
    // A label with a refusal word in it does not hide the transient failure.
    expect(isTransientProvisionFailure({success: false, error: 'The name commitment for taken_busy_1234.ValuID.VRSCTEST@ failed: bad-txns-inputs-spent'})).toBe(true);
    expect(isTransientProvisionFailure({success: false, error: 'The VerusID bob is already taken. Choose a different name.'})).toBe(false);
    expect(isTransientProvisionFailure({success: false, error: 'Name not available'})).toBe(false);
    expect(isTransientProvisionFailure({success: false, error: 'A VerusID registration is already running.'})).toBe(false);
    expect(isTransientProvisionFailure({success: false, error: 'This name is being registered right now. Unable to prepare offer tx'})).toBe(false);
    expect(isTransientProvisionFailure({success: false, error: 'Name not allowed: bad-txns-inputs-spent'})).toBe(false);
    expect(isTransientProvisionFailure({...TRANSIENT, decision: {}})).toBe(false);
    expect(isTransientProvisionFailure({...TRANSIENT, success: true})).toBe(false);
    expect(isTransientProvisionFailure({success: false, error: 'Something else failed'})).toBe(false);
    // A refusal in the reply's code or message is never transient.
    expect(isTransientProvisionFailure({...TRANSIENT, code: 'BUSY'})).toBe(false);
    expect(isTransientProvisionFailure({...TRANSIENT, message: 'Name not available'})).toBe(false);
  });

  it('the transient reply is tried again; the second try succeeds with the same label and ID address, a fresh deep link and signature', async () => {
    const t = setup([TRANSIENT, ACCEPTED]);
    await expect(t.run).resolves.toMatchObject({label: LABEL, identityAddress: derived, fqn: `${LABEL}.valuid@`});
    expect(t.valu.provisionIdentityRequest).toHaveBeenCalledTimes(2);
    expect(t.valu.getValuIdDeepLink).toHaveBeenCalledTimes(2);
    expect(t.valu.getValuIdDeepLink.mock.calls.map(c => c[0])).toEqual([
      {identityName: LABEL, isNew: true},
      {identityName: LABEL, isNew: true},
    ]);
    // Each try signs its own challenge, same name, same key.
    const signed = t.valu.provisionIdentityRequest.mock.calls.map(c => c[0]);
    expect(signed).toEqual([
      {signedFor: 'challenge-of-deeplink-1', name: LABEL, address: 'RAddressOfProfile'},
      {signedFor: 'challenge-of-deeplink-2', name: LABEL, address: 'RAddressOfProfile'},
    ]);
    // The sent mark before each request.
    expect(t.onSend).toHaveBeenCalledTimes(2);
    expect(t.waits).toHaveLength(1);
  });

  it('a real refusal is not tried again', async () => {
    const t = setup([{success: false, error: 'The VerusID bob is already taken. Choose a different name.'}, ACCEPTED]);
    await expect(t.run).rejects.toMatchObject({refusal: 'unavailable'});
    expect(t.valu.provisionIdentityRequest).toHaveBeenCalledTimes(1);
    expect(t.waits).toEqual([]);
    for (const error of ['A VerusID registration is already running.', 'This name is being registered right now.', 'Name not allowed']) {
      const r = setup([{success: false, error}, ACCEPTED]);
      await expect(r.run).rejects.toMatchObject({refusal: expect.any(String)});
      expect(r.valu.provisionIdentityRequest).toHaveBeenCalledTimes(1);
    }
  });

  it('a 4xx answer is not tried again', async () => {
    const t = setup([Object.assign(new Error(TRANSIENT.error), {status: 400}), ACCEPTED]);
    await expect(t.run).rejects.toMatchObject({refusal: 'failed'});
    expect(t.valu.provisionIdentityRequest).toHaveBeenCalledTimes(1);
  });

  it('an unknown outcome (unverified decision, timeout, server error, empty reply) is not tried again', async () => {
    const timeout = Object.assign(new Error('timeout of 15000ms exceeded'), {status: undefined});
    const outage = Object.assign(new Error(TRANSIENT.error), {status: 502});
    // A decision whose signature does not verify: the server may be registering the ID.
    const unverified = setup([ACCEPTED, ACCEPTED], {verify: async () => false});
    await expect(unverified.run).rejects.toMatchObject({outcomeUnknown: true});
    expect(unverified.valu.provisionIdentityRequest).toHaveBeenCalledTimes(1);
    expect(unverified.waits).toEqual([]);
    for (const first of [timeout, outage, {}]) {
      const t = setup([first, ACCEPTED]);
      await expect(t.run).rejects.toMatchObject({outcomeUnknown: true});
      expect(t.valu.provisionIdentityRequest).toHaveBeenCalledTimes(1);
      expect(t.waits).toEqual([]);
    }
  });

  it('three failed retries end in the refusal "failed" (four requests in all)', async () => {
    const t = setup([TRANSIENT, TRANSIENT, TRANSIENT, TRANSIENT, ACCEPTED]);
    const e = await t.run.catch(x => x);
    expect(e).toMatchObject({refusal: 'failed', transient: true});
    expect(e.outcomeUnknown).toBeUndefined();
    expect(t.valu.provisionIdentityRequest).toHaveBeenCalledTimes(4);
    expect(t.waits).toHaveLength(3);
  });

  it('waits: 1 s plus a random 0 to 4 s, then 5 s and 15 s each plus a random 0 to 2 s', async () => {
    const t = setup([TRANSIENT, TRANSIENT, TRANSIENT, TRANSIENT]);
    await t.run.catch(() => {});
    // random 0.5 -> 1000 + 0.5 x 4000, 5000 + 0.5 x 2000, 15000 + 0.5 x 2000
    expect(t.waits).toEqual([3000, 6000, 16000]);
    expect(retryDelay(0, () => 0)).toBe(1000);
    expect(retryDelay(0, () => 0.999999)).toBeCloseTo(5000, 0);
    expect(retryDelay(0, () => 0.999999)).toBeLessThan(5000);
    expect(retryDelay(1, () => 0)).toBe(5000);
    expect(retryDelay(1, () => 0.999999)).toBeLessThan(7000);
    expect(retryDelay(1, () => 0.75)).toBe(6500);
    expect(retryDelay(2, () => 0)).toBe(15000);
    expect(retryDelay(2, () => 0.999999)).toBeLessThan(17000);
    expect(retryDelay(2, () => 0.75)).toBe(16500);
    // A random source out of range or not a number is clamped (never a negative or a longer wait).
    expect(retryDelay(0, () => -3)).toBe(1000);
    expect(retryDelay(0, () => 9)).toBe(5000);
    expect(retryDelay(0, () => NaN)).toBe(1000);
  });

  it('a profile change during a wait stops: nothing more is sent', async () => {
    const t = setup([TRANSIENT, ACCEPTED], {
      onWait: state => {
        state.authentication.activeAccount = {...state.authentication.activeAccount, accountHash: 'h2'};
      },
    });
    await expect(t.run).rejects.toMatchObject({code: 'SESSION_CHANGED', notSent: true});
    expect(t.valu.provisionIdentityRequest).toHaveBeenCalledTimes(1);
    expect(t.valu.getValuIdDeepLink).toHaveBeenCalledTimes(1);
    // A lock or reopen of the same profile (a new session) stops it as well.
    const s = setup([TRANSIENT, ACCEPTED], {
      onWait: state => {
        state.authentication.sessionEpoch = 4;
      },
    });
    await expect(s.run).rejects.toMatchObject({code: 'SESSION_CHANGED', notSent: true});
    expect(s.valu.provisionIdentityRequest).toHaveBeenCalledTimes(1);
  });

  it('a profile removal in progress, another network or another signing address during a wait stops: nothing more is sent', async () => {
    const changes = [
      // Removed from the profile list (the session changes later).
      state => {
        state.authentication.accounts = [{accountHash: 'h2'}];
      },
      // Another signing address of the same profile and session.
      state => {
        state.authentication.activeAccount = {...state.authentication.activeAccount, keys: {VRSCTEST: {vrpc: {addresses: ['RAnotherAddress']}}}};
      },
      // Another network of the same profile and session.
      state => {
        state.authentication.activeAccount = {...state.authentication.activeAccount, testnetOverrides: {}};
      },
    ];
    for (const change of changes) {
      const t = setup([TRANSIENT, ACCEPTED], {onWait: change});
      await expect(t.run).rejects.toMatchObject({code: 'SESSION_CHANGED', notSent: true});
      expect(t.valu.provisionIdentityRequest).toHaveBeenCalledTimes(1);
      expect(t.valu.getValuIdDeepLink).toHaveBeenCalledTimes(1);
    }
    // A listed profile goes on.
    const listed = setup([TRANSIENT, ACCEPTED], {
      onWait: state => {
        state.authentication.accounts = [{accountHash: 'h1'}, {accountHash: 'h2'}];
      },
    });
    await expect(listed.run).resolves.toMatchObject({identityAddress: derived});
  });
});
