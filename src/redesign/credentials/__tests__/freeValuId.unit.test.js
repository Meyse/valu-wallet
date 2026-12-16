// The free ValuID (credentials/freeValuId.js; server facts of 2026-12-15): the label rule, the
// four secure random digits, one message for banned and taken, and the requests of a claim in order.
jest.mock('verusid-ts-client', () => {
  class LoginConsentProvisioningChallenge {
    constructor(v) {
      Object.assign(this, v);
    }
  }
  class LoginConsentProvisioningRequest {
    constructor(v) {
      Object.assign(this, v);
    }
  }
  class LoginConsentProvisioningResponse {
    constructor(v) {
      Object.assign(this, v);
    }
  }
  const actual = jest.requireActual('verusid-ts-client');
  return {
    ...actual,
    primitives: {
      ...actual.primitives,
      LoginConsentProvisioningChallenge,
      LoginConsentProvisioningRequest,
      LoginConsentProvisioningResponse,
      LoginConsentRequest: {
        fromWalletDeeplinkUri: uri => ({challenge: {challenge_id: `challenge-of-${uri}`}, system_id: 'iSystem', signing_id: 'iValuSigner'}),
      },
      LOGIN_CONSENT_PROVISIONING_RESULT_STATE_FAILED: {vdxfid: 'iFailed'},
    },
  };
});

import {nameAndParentAddrToIAddr} from 'verus-typescript-primitives';
import {blocksMainnetInDev} from '../devNetworkGuard';
import {
  checkFreeId,
  checkFreeIdPublic,
  claimFreeValuId,
  freeIdAddress,
  freeIdFqn,
  freeIdLabel,
  freeIdNameLongEnough,
  freeIdNamePart,
  ID_REFUSALS,
  idRegistration,
  isIdRegistered,
  randomIdDigits,
  refusalOf,
} from '../freeValuId';

const PENDING = 'i4MTVaYamSYTSEMRJaaHxKypmmCMack2LZ';
const VALUID_TESTNET = 'iBAkjbAzw9ruR4nRbud9UGzrPftmkpU4GQ';

describe('free ID label: [a-z0-9_-], "_" and four digits, at most 33 characters', () => {
  it('spaces become "_", case is lowered', () => {
    expect(freeIdLabel('Bob Stones', '4821')).toBe('bob_stones_4821');
    expect(freeIdLabel('  Bob   Stones  ', '4821')).toBe('bob_stones_4821');
    expect(freeIdFqn('bob_stones_4821')).toBe('bob_stones_4821.valuid@');
  });

  it('symbols and letters outside A-Z are left out; "-" and "_" stay', () => {
    expect(freeIdLabel('Zoë O\'Neil-Smith!', '1000')).toBe('zo_oneil-smith_1000');
    expect(freeIdLabel('a.b@c', '9999')).toBe('abc_9999');
  });

  it('a long name is cut so the whole label is 33 characters at most, the digits stay whole', () => {
    const label = freeIdLabel('Penelope Alexandra Kourias-Montgomery', '4821');
    expect(label.length).toBeLessThanOrEqual(33);
    expect(label).toMatch(/_4821$/);
    expect(label).toBe('penelope_alexandra_kourias-m_4821');
    expect(label.length).toBe(33);
    expect(/^[A-Za-z0-9_-]+$/.test(label)).toBe(true);
    // No "_" or "-" left hanging before the digits after the cut.
    expect(freeIdLabel(`${'a'.repeat(27)} b`, '4821')).toBe(`${'a'.repeat(27)}_4821`);
  });

  it('no ID from a name with no letter or number, or without four digits', () => {
    expect(freeIdLabel('', '4821')).toBeNull();
    expect(freeIdLabel('☕ !!', '4821')).toBeNull();
    expect(freeIdLabel('___', '4821')).toBeNull();
    expect(freeIdLabel('Bob', null)).toBeNull();
    expect(freeIdLabel('Bob', '0123')).toBeNull();
    expect(freeIdLabel('Bob', '12345')).toBeNull();
  });

  it('the digits are always four, 1000 to 9999, from the secure random source', async () => {
    const seq = [
      [0xff, 0xff], // 65535: over 63000, drawn again
      [0, 0],
      [0xf6, 0x17], // 62999
    ];
    const bytes = jest.fn(async () => Buffer.from(seq.shift()));
    expect(await randomIdDigits(bytes)).toBe('1000');
    expect(await randomIdDigits(bytes)).toBe(String(1000 + (62999 % 9000)));
    expect(bytes).toHaveBeenCalledWith(2);
  });
});

describe('availability and claim', () => {
  it('banned and taken give one plain message (the server says available: false for both)', async () => {
    await expect(checkFreeId('patricia_1234', {checkAvailable: async () => ({success: true, data: {available: false}})})).rejects.toMatchObject({
      refusal: 'unavailable',
      message: ID_REFUSALS.unavailable,
    });
    await expect(checkFreeId('bob_1234', {checkAvailable: async () => ({success: true, data: {available: true}})})).resolves.toBeUndefined();
    // A server text never shows.
    await expect(checkFreeId('bob_1234', {checkAvailable: async () => ({success: false, error: 'Internal: db down'})})).rejects.toMatchObject({
      message: ID_REFUSALS.failed,
    });
  });

  const state = {
    authentication: {
      sessionEpoch: 3,
      activeAccount: {accountHash: 'h1', testnetOverrides: {VRSC: 'VRSCTEST'}, keys: {VRSCTEST: {vrpc: {addresses: ['RAddressOfProfile']}}}},
    },
  };

  it('sends the label, signs the challenge with the profile address, verifies the reply and keeps the ID pending', async () => {
    const calls = [];
    const valu = {
      getValuIdDeepLink: jest.fn(async body => {
        calls.push(['/valu-id-deeplink', body]);
        return {success: true, data: 'deeplink'};
      }),
      provisionIdentityRequest: jest.fn(async signed => {
        calls.push(['/provision-identity-request', signed]);
        return {signing_id: 'iValuSigner', decision: {result: {state: PENDING, identity_address: nameAndParentAddrToIAddr('bob_stones_4821', VALUID_TESTNET), info_uri: 'https://x'}}};
      }),
    };
    const sign = jest.fn(async (coin, request) => ({signed: request}));
    const setRequested = jest.fn(async () => {});
    const result = await claimFreeValuId(
      'bob_stones_4821',
      {getState: () => state},
      {valu, sign, setRequested, verify: async () => true, updatePending: async () => {}, findCoin: id => ({id, system_id: 'iSystem'})},
    );
    const iNew = nameAndParentAddrToIAddr('bob_stones_4821', VALUID_TESTNET);
    expect(result).toEqual({fqn: 'bob_stones_4821.valuid@', label: 'bob_stones_4821', identityAddress: iNew, network: 'VRSCTEST'});
    expect(calls.map(c => c[0])).toEqual(['/valu-id-deeplink', '/provision-identity-request']);
    expect(calls[0][1]).toEqual({identityName: 'bob_stones_4821', isNew: true});
    const request = sign.mock.calls[0][1];
    expect(request.signing_address).toBe('RAddressOfProfile');
    expect(request.challenge).toMatchObject({challenge_id: 'challenge-of-deeplink', name: 'bob_stones_4821', system_id: 'iSystem'});
    // The pending record carries the uid of its notification (the ready notification and its removal).
    expect(setRequested).toHaveBeenCalledWith(iNew, expect.objectContaining({fqn: 'bob_stones_4821.valuid@', notificationUid: expect.any(Number)}), 'VRSCTEST', expect.anything());
    // Each signed request is bound to the profile and session of the claim, with a guard.
    expect(valu.provisionIdentityRequest.mock.calls[0][1]).toMatchObject({valuSessionScope: expect.objectContaining({sessionScoped: true}), valuGuard: expect.any(Function)});
    expect(valu.getValuIdDeepLink.mock.calls[0][1]).toMatchObject({valuGuard: expect.any(Function)});
  });

  it('a reply from another signer is no ID', async () => {
    const valu = {
      getValuIdDeepLink: async () => ({success: true, data: 'deeplink'}),
      provisionIdentityRequest: async () => ({signing_id: 'iSomeoneElse', decision: {result: {state: PENDING, identity_address: 'iNewId'}}}),
    };
    const deps = {valu, sign: async () => ({}), setRequested: jest.fn(), updatePending: async () => {}, findCoin: id => ({id})};
    await expect(claimFreeValuId('bob_4821', {getState: () => state}, {...deps, verify: async () => false})).rejects.toMatchObject({refusal: 'failed'});
    await expect(claimFreeValuId('bob_4821', {getState: () => state}, {...deps, verify: async () => true})).rejects.toMatchObject({refusal: 'failed'});
    expect(deps.setRequested).not.toHaveBeenCalled();
  });

  // The server fix (valuapi cff4cef) is live: every network requires Valu's signature on the reply.
  // A reply that does not verify is no ID, but the request went out: the outcome is unknown (the
  // caller keeps the ID pending and the chain decides), never a plain refusal that allows a new claim.
  it('an accepted reply whose signature does not verify (or whose check throws) is no ID, with an unknown outcome, on every network', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const valu = {
      getValuIdDeepLink: async () => ({success: true, data: 'deeplink'}),
      provisionIdentityRequest: async () => ({
        signing_id: 'iValuSigner',
        decision: {
          request: {signing_address: 'RAddressOfProfile', challenge: {challenge_id: 'challenge-of-deeplink'}},
          result: {state: PENDING, identity_address: nameAndParentAddrToIAddr('bob_4821', VALUID_TESTNET), fully_qualified_name: 'bob_4821.ValuID.VRSCTEST@'},
        },
      }),
    };
    for (const verify of [async () => false, async () => Promise.reject(new Error('rpc down'))]) {
      const setRequested = jest.fn(async () => {});
      await expect(
        claimFreeValuId('bob_4821', {getState: () => state}, {valu, sign: async () => ({}), verify, setRequested, updatePending: async () => {}, findCoin: id => ({id})}),
      ).rejects.toMatchObject({refusal: 'failed', outcomeUnknown: true});
      expect(setRequested).not.toHaveBeenCalled();
    }
    warn.mockRestore();
  });

  it('after the request went out: no answer or a server error leaves the outcome unknown; a 4xx or an explicit refusal is a refusal', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const withReply = provisionIdentityRequest => ({
      valu: {getValuIdDeepLink: async () => ({success: true, data: 'deeplink'}), provisionIdentityRequest},
      sign: async () => ({}),
      setRequested: jest.fn(),
      findCoin: id => ({id}),
    });
    const timeout = Object.assign(new Error('timeout of 15000ms exceeded'), {status: undefined});
    await expect(claimFreeValuId('bob_4821', {getState: () => state}, withReply(async () => Promise.reject(timeout)))).rejects.toMatchObject({outcomeUnknown: true});
    const outage = Object.assign(new Error('x'), {status: 502});
    await expect(claimFreeValuId('bob_4821', {getState: () => state}, withReply(async () => Promise.reject(outage)))).rejects.toMatchObject({outcomeUnknown: true});
    const bad = Object.assign(new Error('Invalid or expired provisioning request.'), {status: 400});
    const e400 = await claimFreeValuId('bob_4821', {getState: () => state}, withReply(async () => Promise.reject(bad))).catch(e => e);
    expect(e400.outcomeUnknown).toBeUndefined();
    const no = await claimFreeValuId('bob_4821', {getState: () => state}, withReply(async () => ({success: false, error: 'The VerusID bob is already taken. Choose a different name.'}))).catch(e => e);
    expect(no).toMatchObject({refusal: 'unavailable'});
    expect(no.outcomeUnknown).toBeUndefined();
    warn.mockRestore();
  });

  it('a reply that names an ID address other than this request is no ID; only pending or complete count', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const replyWith = (address, state = PENDING) => ({
      getValuIdDeepLink: async () => ({success: true, data: 'deeplink'}),
      provisionIdentityRequest: async () => ({signing_id: 'iValuSigner', decision: {result: {state, identity_address: address, fully_qualified_name: 'other_1.ValuID.VRSCTEST@'}}}),
    });
    const deps = valu => ({valu, sign: async () => ({}), verify: async () => true, setRequested: jest.fn(), updatePending: async () => {}, findCoin: id => ({id})});
    const derived = nameAndParentAddrToIAddr('bob_4821', VALUID_TESTNET);
    await expect(claimFreeValuId('bob_4821', {getState: () => state}, deps(replyWith(derived)))).rejects.toMatchObject({refusal: 'failed'});
    // Needs more information (or an unknown state): no registration runs.
    const more = {
      getValuIdDeepLink: async () => ({success: true, data: 'deeplink'}),
      provisionIdentityRequest: async () => ({signing_id: 'iValuSigner', decision: {result: {state: 'iKPocacGnQePtXEfcqBadmmrQA35pbLPhT', identity_address: derived}}}),
    };
    await expect(claimFreeValuId('bob_4821', {getState: () => state}, deps(more))).rejects.toMatchObject({refusal: 'failed'});
    warn.mockRestore();
  });

  it('a dev build sends no claim for a mainnet profile; a release build does', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const mainnet = {authentication: {...state.authentication, activeAccount: {accountHash: 'h1', testnetOverrides: {}, keys: {VRSC: {vrpc: {addresses: ['RMain']}}}}}};
    const valu = {getValuIdDeepLink: jest.fn(async () => ({success: false, error: 'stop here'})), provisionIdentityRequest: jest.fn()};
    await expect(claimFreeValuId('bob_4821', {getState: () => mainnet}, {valu, dev: true, findCoin: id => ({id})})).rejects.toMatchObject({refusal: 'devMainnet'});
    expect(valu.getValuIdDeepLink).not.toHaveBeenCalled();
    await expect(claimFreeValuId('bob_4821', {getState: () => mainnet}, {valu, dev: false, findCoin: id => ({id})})).rejects.toMatchObject({refusal: 'failed'});
    expect(valu.getValuIdDeepLink).toHaveBeenCalledTimes(1);
    // A testnet profile in a dev build claims as before.
    expect(blocksMainnetInDev(state.authentication.activeAccount, true)).toBe(false);
    expect(blocksMainnetInDev(mainnet.authentication.activeAccount, false)).toBe(false);
    warn.mockRestore();
  });

  it('the dev log and the error keep the server error text for QA, without a token', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const valu = {
      getValuIdDeepLink: async () => ({success: true, data: 'deeplink'}),
      provisionIdentityRequest: async () => ({success: false, error: 'A VerusID registration is already running. token=abc123', code: 'RATE_LIMITED', apiSecret: 'never'}),
    };
    await expect(
      claimFreeValuId('bob_4821', {getState: () => state}, {valu, sign: async () => ({}), setRequested: jest.fn(), findCoin: id => ({id})}),
    ).rejects.toMatchObject({refusal: 'busy', message: ID_REFUSALS.busy, serverError: 'A VerusID registration is already running. token [hidden]'});
    const line = warn.mock.calls.map(c => c.join(' ')).find(l => l.includes('provision-identity-request'));
    expect(line).toContain('busy');
    expect(line).toContain('RATE_LIMITED');
    expect(line).toContain('already running');
    expect(line).not.toContain('abc123');
    expect(line).not.toContain('never');
    const {reasonOf} = require('../freeValuId');
    expect(reasonOf({local: 'no result'}).local).toBe('no result');
    expect(reasonOf({message: 'Bearer abc.def'})).toEqual({status: null, code: null, local: null});
    warn.mockRestore();
  });

  it('a profile change before the claim sends nothing more', async () => {
    let epoch = 3;
    const getState = () => ({authentication: {...state.authentication, sessionEpoch: epoch}});
    const valu = {
      getValuIdDeepLink: async () => {
        epoch = 4;
        return {success: true, data: 'deeplink'};
      },
      provisionIdentityRequest: jest.fn(),
    };
    await expect(
      claimFreeValuId('bob_4821', {getState}, {valu, sign: async () => ({}), verify: async () => true, findCoin: id => ({id})}),
    ).rejects.toMatchObject({code: 'SESSION_CHANGED'});
    expect(valu.provisionIdentityRequest).not.toHaveBeenCalled();
  });

  it('a claim started for another profile (a switch during the check) sends nothing', async () => {
    const valu = {getValuIdDeepLink: jest.fn(), provisionIdentityRequest: jest.fn()};
    const startedFor = {sessionScoped: true, accountHash: 'h0', sessionEpoch: 2};
    await expect(
      claimFreeValuId('bob_4821', {getState: () => state, sessionScope: startedFor}, {valu, sign: jest.fn(), findCoin: id => ({id})}),
    ).rejects.toMatchObject({code: 'SESSION_CHANGED'});
    expect(valu.getValuIdDeepLink).not.toHaveBeenCalled();
  });

  it('a signed reply that answers another request (challenge or address) is no ID', async () => {
    const valu = {
      getValuIdDeepLink: async () => ({success: true, data: 'deeplink'}),
      provisionIdentityRequest: async () => ({
        signing_id: 'iValuSigner',
        decision: {request: {signing_address: 'RSomeoneElse', challenge: {challenge_id: 'challenge-of-deeplink'}}, result: {state: PENDING, identity_address: 'iOtherId'}},
      }),
    };
    const setRequested = jest.fn();
    await expect(
      claimFreeValuId('bob_4821', {getState: () => state}, {valu, sign: async () => ({}), verify: async () => true, setRequested, findCoin: id => ({id})}),
    ).rejects.toMatchObject({refusal: 'failed'});
    expect(setRequested).not.toHaveBeenCalled();
  });

  it('a server outage (HTTP 503) is not a refusal of the name', () => {
    expect(refusalOf({status: 503, message: 'Service temporarily unavailable'})).toBe('failed');
    expect(refusalOf({message: 'Name not available'})).toBe('unavailable');
    // The VRSCTEST refusals (server facts, testnetProvisioning.js).
    expect(refusalOf({error: 'This name is being registered right now. Choose a different name.'})).toBe('unavailable');
    expect(refusalOf({error: 'The VerusID bob.ValuID.VRSCTEST@ is already taken. Choose a different name.'})).toBe('unavailable');
    expect(refusalOf({error: 'The VerusID service is busy. Try again in a minute.'})).toBe('busy');
    expect(refusalOf({error: 'This account already registered the VerusID bob.ValuID.VRSCTEST@.'})).toBe('busy');
  });

  it('registered only when the chain has that name at that address in ValuID@, active, controlled by the profile alone', async () => {
    const id = {identityAddress: 'iNewId', network: 'VRSCTEST', label: 'bob_4821'};
    const chain = (identity, status = 'active') => ({findCoin: () => ({system_id: 'iSystem'}), getIdentity: async () => ({result: {identity, status}})});
    const good = {name: 'Bob_4821', identityaddress: 'iNewId', parent: VALUID_TESTNET, minimumsignatures: 1, primaryaddresses: ['RMine']};
    expect(await isIdRegistered(id, 'RMine', chain(good))).toBe(true);
    expect(await isIdRegistered(id, 'RMine', chain({...good, parent: 'iOtherParent'}))).toBe(false);
    expect(await isIdRegistered(id, 'RMine', chain({...good, minimumsignatures: 2, primaryaddresses: ['RMine', 'ROther']}))).toBe(false);
    expect(await isIdRegistered(id, 'RMine', chain({...good, identityaddress: 'iElse'}))).toBe(false);
    expect(await isIdRegistered(id, 'RMine', chain(good, 'revoked'))).toBe(false);
    expect(await isIdRegistered(id, 'RMine', chain({...good, name: 'other'}))).toBe(false);
    expect(await isIdRegistered(id, 'RMine', chain({...good, primaryaddresses: ['RNotMine']}))).toBe(false);
    expect(await isIdRegistered(id, 'RMine', {findCoin: () => ({}), getIdentity: async () => ({error: {message: 'not found'}})})).toBe(false);
  });

  it('the chain answer has three outcomes: only a conclusive "absent" may expire a pending ID', async () => {
    const id = {identityAddress: 'iNewId', network: 'VRSCTEST', label: 'bob_4821'};
    const good = {name: 'bob_4821', identityaddress: 'iNewId', parent: VALUID_TESTNET, minimumsignatures: 1, primaryaddresses: ['RMine']};
    const with_ = getIdentity => ({findCoin: () => ({system_id: 'iSystem'}), getIdentity});
    expect(await idRegistration(id, 'RMine', with_(async () => ({result: {identity: good, status: 'active'}})))).toBe('registered');
    expect(await idRegistration(id, 'RMine', with_(async () => ({error: {code: -5, message: 'Identity not found'}})))).toBe('absent');
    expect(await idRegistration(id, 'RMine', with_(async () => ({result: {identity: {...good, primaryaddresses: ['RElse']}, status: 'active'}})))).toBe('absent');
    expect(await idRegistration(id, 'RMine', with_(async () => ({error: {code: -1, message: 'Network Error'}})))).toBe('unknown');
    expect(await idRegistration(id, 'RMine', with_(async () => Promise.reject(new Error('offline'))))).toBe('unknown');
  });
});

// Codex re-review of 216b79a3, findings 1, 2, 3, 4 and 6 (and the "request sent" mark of 9).
describe('claim reply and chain check after the re-review', () => {
  const state = {
    authentication: {
      sessionEpoch: 3,
      activeAccount: {accountHash: 'h1', testnetOverrides: {VRSC: 'VRSCTEST'}, keys: {VRSCTEST: {vrpc: {addresses: ['RAddressOfProfile']}}}},
    },
  };
  const derived = nameAndParentAddrToIAddr('bob_4821', VALUID_TESTNET);
  const claimWith = (reply, extra = {}) => {
    const setRequested = jest.fn(async () => {});
    const valu = {getValuIdDeepLink: async () => ({success: true, data: 'deeplink'}), provisionIdentityRequest: jest.fn(async () => reply)};
    const run = claimFreeValuId('bob_4821', {getState: () => state, ...(extra.ctx ?? {})}, {valu, sign: async () => ({}), setRequested, updatePending: async () => {}, findCoin: id => ({id}), verify: async () => true, ...extra.deps});
    return {run, setRequested, valu};
  };
  let warn;
  beforeEach(() => {
    warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
  });
  afterEach(() => warn.mockRestore());

  it('finding 1: only active, minimumsignatures 1, primaryaddresses exactly [profile], parent ValuID@ is registered', async () => {
    const id = {identityAddress: 'iNewId', network: 'VRSCTEST', label: 'bob_4821'};
    const good = {name: 'bob_4821', identityaddress: 'iNewId', parent: VALUID_TESTNET, minimumsignatures: 1, primaryaddresses: ['RMine']};
    const chain = result => ({findCoin: () => ({system_id: 'iSystem'}), getIdentity: async () => ({result})});
    expect(await idRegistration(id, 'RMine', chain({identity: good, status: 'active'}))).toBe('registered');
    // 1-of-2 where one primary address is the profile's.
    expect(await idRegistration(id, 'RMine', chain({identity: {...good, primaryaddresses: ['RMine', 'ROther']}, status: 'active'}))).toBe('absent');
    expect(await idRegistration(id, 'RMine', chain({identity: {...good, primaryaddresses: ['ROther', 'RMine']}, status: 'active'}))).toBe('absent');
    // Missing status, minimumsignatures or parent: never registered (an incomplete answer is unknown).
    expect(await idRegistration(id, 'RMine', chain({identity: good}))).toBe('unknown');
    const {minimumsignatures, ...noMin} = good;
    expect(minimumsignatures).toBe(1);
    expect(await idRegistration(id, 'RMine', chain({identity: noMin, status: 'active'}))).toBe('unknown');
    const {parent, ...noParent} = good;
    expect(parent).toBe(VALUID_TESTNET);
    expect(await idRegistration(id, 'RMine', chain({identity: noParent, status: 'active'}))).toBe('unknown');
    // The mainnet ValuID@ parent on a testnet ID.
    expect(await idRegistration(id, 'RMine', chain({identity: {...good, parent: 'iQ2TqQot9W7mLrcCRJKnAZmaPTTY6sx4S4'}, status: 'active'}))).toBe('absent');
  });

  it('finding 2: a FAILED reply whose signature does not verify changes nothing (unknown outcome); a verified one is a refusal', async () => {
    const failed = {signing_id: 'iValuSigner', decision: {result: {state: 'iFailed', error_desc: 'Name not available'}}};
    const a = claimWith(failed, {deps: {verify: async () => false}});
    const e = await a.run.catch(x => x);
    expect(e).toMatchObject({refusal: 'failed', outcomeUnknown: true});
    expect(warn.mock.calls.map(c => c.join(' ')).join('\n')).toContain('signature does not verify');
    const b = claimWith(failed);
    const v = await b.run.catch(x => x);
    expect(v).toMatchObject({refusal: 'unavailable'});
    expect(v.outcomeUnknown).toBeUndefined();
  });

  it('finding 3: an empty 2xx answer after the request went out is an unknown outcome, never a refusal', async () => {
    for (const empty of [undefined, null, '', {}]) {
      const {run, setRequested} = claimWith(empty);
      await expect(run).rejects.toMatchObject({outcomeUnknown: true});
      expect(setRequested).not.toHaveBeenCalled();
    }
  });

  it('finding 4: only "Identity not found" is absent; any other RPC error or a reply without an identity is unknown', async () => {
    const id = {identityAddress: 'iNewId', network: 'VRSCTEST', label: 'bob_4821'};
    const with_ = getIdentity => ({findCoin: () => ({system_id: 'iSystem'}), getIdentity});
    expect(await idRegistration(id, 'RMine', with_(async () => ({error: {code: -5, message: 'Identity not found'}})))).toBe('absent');
    expect(await idRegistration(id, 'RMine', with_(async () => ({error: {code: -5, message: 'Invalid address'}})))).toBe('unknown');
    expect(await idRegistration(id, 'RMine', with_(async () => ({error: {code: -32601, message: 'Method not found'}})))).toBe('unknown');
    expect(await idRegistration(id, 'RMine', with_(async () => ({result: {}})))).toBe('unknown');
  });

  it('finding 6: a signed reply with the expected name but another ID address is not used (the derived address stays tracked)', async () => {
    const reply = {signing_id: 'iValuSigner', decision: {result: {state: PENDING, identity_address: 'iSomeOtherAddress', fully_qualified_name: 'bob_4821.ValuID.VRSCTEST@'}}};
    const {run, setRequested} = claimWith(reply);
    await expect(run).rejects.toMatchObject({refusal: 'failed', outcomeUnknown: true});
    expect(setRequested).not.toHaveBeenCalled();
    const ok = claimWith({...reply, decision: {result: {...reply.decision.result, identity_address: derived}}});
    await expect(ok.run).resolves.toMatchObject({identityAddress: derived});
  });

  it('finding 9: the "request sent" mark is written before the provisioning request; if it does not save, nothing is sent', async () => {
    const order = [];
    const reply = {signing_id: 'iValuSigner', decision: {result: {state: PENDING, identity_address: derived}}};
    const a = claimWith(reply, {ctx: {onSend: async () => order.push('sent mark')}});
    a.valu.provisionIdentityRequest.mockImplementation(async () => {
      order.push('POST');
      return reply;
    });
    await a.run;
    expect(order).toEqual(['sent mark', 'POST']);
    const b = claimWith(reply, {ctx: {onSend: async () => Promise.reject(new Error('disk full'))}});
    const e = await b.run.catch(x => x);
    expect(e).toMatchObject({refusal: 'failed'});
    expect(e.outcomeUnknown).toBeUndefined();
    expect(b.valu.provisionIdentityRequest).not.toHaveBeenCalled();
  });
});

// Codex re-review of ec5ee369 (the fixes above).
describe('claim reply and chain check, second re-review', () => {
  const state = {
    authentication: {
      sessionEpoch: 3,
      activeAccount: {accountHash: 'h1', testnetOverrides: {VRSC: 'VRSCTEST'}, keys: {VRSCTEST: {vrpc: {addresses: ['RAddressOfProfile']}}}},
    },
  };
  const derived = nameAndParentAddrToIAddr('bob_4821', VALUID_TESTNET);
  const claimWith = (reply, extra = {}) => {
    const setRequested = extra.setRequested ?? jest.fn(async () => {});
    const valu = {getValuIdDeepLink: async () => ({success: true, data: 'deeplink'}), provisionIdentityRequest: jest.fn(async () => reply)};
    const run = claimFreeValuId('bob_4821', {getState: () => state, ...(extra.ctx ?? {})}, {valu, sign: async () => ({}), setRequested, updatePending: async () => {}, findCoin: id => ({id}), verify: async () => true, ...extra.deps});
    return {run, setRequested, valu};
  };
  let warn;
  beforeEach(() => {
    warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
  });
  afterEach(() => warn.mockRestore());

  it('a decision that also carries error or success: false is verified first: unverified is an unknown outcome', async () => {
    const reply = {signing_id: 'iValuSigner', success: false, error: 'Name not available', decision: {result: {state: 'iFailed'}}};
    await expect(claimWith(reply, {deps: {verify: async () => false}}).run).rejects.toMatchObject({outcomeUnknown: true});
    // A plain API refusal (no decision) is still a refusal.
    const plain = await claimWith({success: false, error: 'Name not available'}).run.catch(e => e);
    expect(plain).toMatchObject({refusal: 'unavailable'});
    expect(plain.outcomeUnknown).toBeUndefined();
  });

  it('a stop by the session guard before the request leaves is marked notSent', async () => {
    const stopped = Object.assign(new Error('The profile changed.'), {code: 'SESSION_CHANGED'});
    const a = claimWith(null);
    a.valu.provisionIdentityRequest.mockRejectedValue(stopped);
    await expect(a.run).rejects.toMatchObject({code: 'SESSION_CHANGED', notSent: true});
  });

  it('a verified acceptance whose wallet pending entry does not save is still a confirmed claim', async () => {
    const reply = {signing_id: 'iValuSigner', decision: {result: {state: PENDING, identity_address: derived}}};
    const setRequested = jest.fn(async () => Promise.reject(new Error('disk full')));
    await expect(claimWith(reply, {setRequested}).run).resolves.toMatchObject({identityAddress: derived, label: 'bob_4821'});
  });

  it('"Method getidentity not found" is not an absence', async () => {
    const id = {identityAddress: 'iNewId', network: 'VRSCTEST', label: 'bob_4821'};
    const with_ = getIdentity => ({findCoin: () => ({system_id: 'iSystem'}), getIdentity});
    expect(await idRegistration(id, 'RMine', with_(async () => ({error: {code: -32601, message: 'Method getidentity not found'}})))).toBe('unknown');
    expect(await idRegistration(id, 'RMine', with_(async () => ({error: {code: -5, message: 'Identity not found'}})))).toBe('absent');
  });
});

describe('Create your Valu ID, before the wallet exists (Max 2026-12-15)', () => {
  it('the public name check needs no account: allowed goes on, disallowed is "not available"', async () => {
    const get = jest.fn().mockResolvedValue({success: true, data: {name: 'bob_4821', status: 'ALLOWED', allowed: true}});
    await expect(checkFreeIdPublic('bob_4821', 'VRSCTEST', {get})).resolves.toBeUndefined();
    expect(get).toHaveBeenCalledWith('bob_4821');
    const no = jest.fn().mockResolvedValue({success: true, data: {status: 'DISALLOWED', allowed: false, message: 'banned words'}});
    await expect(checkFreeIdPublic('admin_4821', 'VRSCTEST', {get: no})).rejects.toMatchObject({refusal: 'unavailable', message: ID_REFUSALS.unavailable});
  });

  it('no reply is "offline"; a server error is "failed", never "not available"', async () => {
    const offline = jest.fn().mockRejectedValue(new Error('Network Error'));
    await expect(checkFreeIdPublic('bob_4821', 'VRSCTEST', {get: offline})).rejects.toMatchObject({refusal: 'offline'});
    const down = jest.fn().mockRejectedValue(Object.assign(new Error('x'), {response: {status: 503, data: {error: 'unavailable'}}}));
    await expect(checkFreeIdPublic('bob_4821', 'VRSCTEST', {get: down})).rejects.toMatchObject({refusal: 'failed'});
  });

  it('the name part needs 3 characters; the ID address is known before the claim', () => {
    expect(freeIdNameLongEnough('Al')).toBe(false);
    expect(freeIdNameLongEnough('A l')).toBe(false);
    expect(freeIdNameLongEnough('Ali')).toBe(true);
    expect(freeIdNameLongEnough('!!!')).toBe(false);
    expect(freeIdNamePart('bob_stones_4821')).toBe('bob_stones');
    expect(freeIdAddress('bob_4821', 'VRSCTEST')).toBe(nameAndParentAddrToIAddr('bob_4821', VALUID_TESTNET));
    expect(freeIdAddress('bob_4821', 'NOPE')).toBeNull();
  });

});
