// One free Valu ID and one identity check per app (Max, 2026-12-19). Hide only: the app hides an
// offer, it never asks a server for these rules.
//   Rule 1: no Valu ID, no identity check (an ID being made counts as one).
//   Rule 2: one identity check per app: another profile's check hides "Verify your identity" here;
//           the profile that owns a check keeps its rows.
//   Rule 3: one free Valu ID per app: "Create your Valu ID" only while no profile has a Valu ID or
//           one being made. A profile made with Add profile gets the offer too.
// Per network: a VRSCTEST profile and a VRSC profile do not count for each other.
// And the flash: from the moment the claim starts (Continue on "Choose your Valu ID"), Home shows
// "Making your Valu ID", never the old "Create your Valu ID" row.
jest.mock('../../credentials/freeValuId', () => ({
  checkFreeId: jest.fn(() => new Promise(() => {})),
  claimFreeValuId: jest.fn(),
  idRegistration: jest.fn(),
  freeIdFqn: label => `${label}.valuid@`,
  freeIdAddress: label => `iDerived-${label}`,
}));
jest.mock('../../../actions/actions/services/dispatchers/verusid/verusid', () => ({linkVerusId: jest.fn(), deleteProvisionedIds: jest.fn()}));
jest.mock('../../../actions/actions/channels/verusid/dispatchers/VerusidWalletReduxManager', () => ({updatePendingVerusIds: jest.fn()}));
jest.mock('../../../actions/actions/notifications/dispatchers/notifications', () => ({dispatchRemoveNotification: jest.fn()}));
jest.mock('../../../utils/auth/authBox', () => ({requestServiceStoredData: jest.fn()}));
jest.mock('../../../utils/services/ValuProvider', () => ({checkAttestationStatus: jest.fn(() => Promise.reject(new Error('offline')))}));
jest.mock('../../../actions/actions/updates/sessionRequests', () => ({
  captureSessionScope: () => ({sessionScoped: true, accountHash: 'ab12cd34ef56', sessionEpoch: 1}),
  sessionScopeIsCurrent: () => true,
}));

import AsyncStorage from '@react-native-async-storage/async-storage';
import {appRules, identityRowAllowed, profileHasCheck, profileHasValuId, shownLook} from '../oneIdPerApp';
import {claimStartOf, startValuIdClaim} from '../valuIdClaim';
import {readValuId, resetProfileLookCache} from '../profileLook';
import {VALU_ID_ROW, homeValuIdRow} from '../../credentials/valuIdRow';
import {IDENTITY} from '../../credentials/proofOfPersonhoodStatus';

const TEST = 'VRSCTEST';
const MAIN = 'VRSC';
const making = {fqn: 'ann_1234.valuid@', status: 'registering', identityAddress: 'iAnn', network: TEST};
const made = {...making, status: 'registered'};
// What the phone knows of another profile.
const other = (network, {hasId = false, hasCheck = false} = {}) => ({network, hasId, hasCheck});

describe('what the phone knows of a profile', () => {
  it('has a Valu ID: a saved ID made or being made, a claim that started, or one its search found', () => {
    expect(profileHasValuId({valuId: made})).toBe(true);
    expect(profileHasValuId({valuId: making})).toBe(true);
    expect(profileHasValuId({valuId: {...making, status: 'claiming'}})).toBe(true);
    expect(profileHasValuId({claim: {...making, status: 'claiming'}})).toBe(true);
    // Found on the chain but not saved, several found, or the server says it is made or being made.
    expect(profileHasValuId({search: {status: 'one', unsaved: true}})).toBe(true);
    expect(profileHasValuId({search: {status: 'several'}})).toBe(true);
    expect(profileHasValuId({search: {status: 'making'}})).toBe(true);
    expect(profileHasValuId({search: {status: 'has'}})).toBe(true);
    expect(profileHasValuId({search: {status: 'searching', prev: {status: 'making'}}})).toBe(true);
  });

  it('has no Valu ID: none saved, none being made, none found (a refused or failed claim is none)', () => {
    expect(profileHasValuId({})).toBe(false);
    expect(profileHasValuId({search: {status: 'none'}})).toBe(false);
    expect(profileHasValuId({search: {status: 'unknown'}})).toBe(false);
    expect(profileHasValuId({search: {status: 'searching'}})).toBe(false);
    expect(profileHasValuId({valuId: {...making, status: 'failed'}})).toBe(false);
    expect(profileHasValuId({valuId: {...making, status: 'refused'}})).toBe(false);
  });

  it('has an identity check: a check shown in this run past "not started", else Verify now was pressed', () => {
    expect(profileHasCheck({lastState: IDENTITY.DONE})).toBe(true);
    expect(profileHasCheck({lastState: IDENTITY.APPROVED})).toBe(true);
    expect(profileHasCheck({lastState: IDENTITY.IN_REVIEW})).toBe(true);
    expect(profileHasCheck({lastState: IDENTITY.STARTED})).toBe(true);
    expect(profileHasCheck({started: true})).toBe(true);
    expect(profileHasCheck({})).toBe(false);
    // Pressed, but the server says no check was made.
    expect(profileHasCheck({lastState: IDENTITY.NOT_STARTED, started: true})).toBe(false);
  });

  it('the stored marks of the restore search (state/oneIdMarks.js) count after a restart', () => {
    expect(profileHasValuId({marked: true})).toBe(true);
    expect(profileHasValuId({marked: false})).toBe(false);
    expect(profileHasCheck({marked: true})).toBe(true);
    // A state read in this run wins.
    expect(profileHasCheck({lastState: IDENTITY.NOT_STARTED, marked: true})).toBe(false);
  });
});

describe('the rules', () => {
  it('Rule 1: no Valu ID, no identity check (not started, not finished, try again)', () => {
    const rules = appRules({network: TEST, hasId: false}, []);
    expect(identityRowAllowed(IDENTITY.NOT_STARTED, rules)).toBe(false);
    expect(identityRowAllowed(IDENTITY.STARTED, rules)).toBe(false);
    expect(identityRowAllowed(IDENTITY.RETRY, rules)).toBe(false);
    // The status of a check it has stays.
    expect(identityRowAllowed(IDENTITY.IN_REVIEW, rules)).toBe(true);
    expect(identityRowAllowed(IDENTITY.APPROVED, rules)).toBe(true);
    expect(identityRowAllowed(IDENTITY.REJECTED, rules)).toBe(true);
  });

  it('Rule 1: an ID being made counts as one', () => {
    const rules = appRules({network: TEST, hasId: profileHasValuId({valuId: making})}, []);
    expect(identityRowAllowed(IDENTITY.NOT_STARTED, rules)).toBe(true);
  });

  it('Rule 2: another profile of the network with a check hides "Verify your identity"; an own check keeps its rows', () => {
    const rules = appRules({network: TEST, hasId: true}, [other(TEST, {hasId: true, hasCheck: true})]);
    expect(identityRowAllowed(IDENTITY.NOT_STARTED, rules)).toBe(false);
    expect(identityRowAllowed(IDENTITY.STARTED, rules)).toBe(true);
    expect(identityRowAllowed(IDENTITY.RETRY, rules)).toBe(true);
    expect(identityRowAllowed(IDENTITY.IN_REVIEW, rules)).toBe(true);
    // The owner of the check (the others have none).
    const owner = appRules({network: TEST, hasId: true}, [other(TEST, {hasId: true})]);
    expect(identityRowAllowed(IDENTITY.NOT_STARTED, owner)).toBe(true);
  });

  it('Rule 2, per network: a check on the other network does not count', () => {
    const rules = appRules({network: TEST, hasId: true}, [other(MAIN, {hasId: true, hasCheck: true})]);
    expect(identityRowAllowed(IDENTITY.NOT_STARTED, rules)).toBe(true);
  });

  it('Rule 3: "Create your Valu ID" only while no profile of the network has a Valu ID or one being made', () => {
    expect(appRules({network: TEST, hasId: false}, []).offerValuId).toBe(true);
    expect(appRules({network: TEST, hasId: false}, [other(TEST)]).offerValuId).toBe(true);
    expect(appRules({network: TEST, hasId: false}, [other(TEST, {hasId: true})]).offerValuId).toBe(false);
    // Per network.
    expect(appRules({network: TEST, hasId: false}, [other(MAIN, {hasId: true})]).offerValuId).toBe(true);
    expect(appRules({network: MAIN, hasId: false}, [other(TEST, {hasId: true})]).offerValuId).toBe(true);
  });

  it('while the other profiles are not read yet, nothing is offered (hide only)', () => {
    // A profile with no Valu ID (the one that could get the offer): no offer on the first render.
    const first = appRules({network: TEST, hasId: false}, null);
    expect(first.offerValuId).toBe(false);
    const offer = {name: null, icon: null, photo: null, valuId: null, idOffer: true, idOfferFrom: 'search'};
    expect(homeValuIdRow(shownLook(offer, {welcomeKind: 'restored', rules: first}), 0, null, {status: 'none'})).toBeNull();
    expect(homeValuIdRow(shownLook(null, {welcomeKind: 'created', rules: first}))).toBeNull();
    // Read, and no other profile has one: the offer.
    expect(homeValuIdRow(shownLook(offer, {welcomeKind: 'restored', rules: appRules({network: TEST, hasId: false}, [])}), 0, null, {status: 'none'})?.state).toBe(VALU_ID_ROW.OFFER);
    // A profile with a Valu ID: no "Verify your identity" until read; its own check goes on.
    const rules = appRules({network: TEST, hasId: true}, null);
    expect(identityRowAllowed(IDENTITY.NOT_STARTED, rules)).toBe(false);
    expect(identityRowAllowed(IDENTITY.STARTED, rules)).toBe(true);
  });
});

describe('the Valu ID row on Home', () => {
  const offerRules = appRules({network: TEST, hasId: false}, []);
  const takenRules = appRules({network: TEST, hasId: false}, [other(TEST, {hasId: true})]);

  it('Rule 3: a profile made with Add profile (no ID record, no offer) gets "Create your Valu ID"', () => {
    const row = homeValuIdRow(shownLook(null, {welcomeKind: 'created', rules: offerRules}));
    expect(row?.state).toBe(VALU_ID_ROW.OFFER);
    expect(row?.title).toBe('Create your Valu ID');
    // Not while another profile of the network has a Valu ID.
    expect(homeValuIdRow(shownLook(null, {welcomeKind: 'created', rules: takenRules}))).toBeNull();
  });

  it('Rule 3: the offer of Skip or of the restore search goes while another profile has an ID, and comes back when that one is removed', () => {
    const look = {name: null, icon: null, photo: null, valuId: null, idOffer: true, idOfferFrom: 'search'};
    expect(homeValuIdRow(shownLook(look, {welcomeKind: 'restored', rules: takenRules}), 0, null, {status: 'none'})).toBeNull();
    // The ID owner removed: the others have none.
    expect(homeValuIdRow(shownLook(look, {welcomeKind: 'restored', rules: offerRules}), 0, null, {status: 'none'})?.state).toBe(VALU_ID_ROW.OFFER);
  });

  it('Rule 3 hides only the offer: a restored profile with its own Valu ID still shows it', () => {
    const rules = appRules({network: TEST, hasId: true}, [other(TEST, {hasId: true})]);
    const found = {...made, found: true};
    expect(homeValuIdRow(shownLook({valuId: found, idOffer: false}, {welcomeKind: 'restored', rules}))?.title).toBe('Valu ID found');
    // Its search found one being made (no record yet).
    expect(homeValuIdRow(shownLook(null, {welcomeKind: 'restored', rules}), 0, null, {status: 'making'})?.title).toBe('Making your Valu ID');
  });

  it('an old profile (no welcome record) with no ID gets no offer, as before', () => {
    expect(homeValuIdRow(shownLook(null, {welcomeKind: null, rules: offerRules}))).toBeNull();
  });
});

describe('the flash after Continue on "Choose your Valu ID"', () => {
  const HASH = 'ab12cd34ef56';
  const state = {
    authentication: {activeAccount: {id: 'Ann', accountHash: HASH, testnetOverrides: {VRSC: 'VRSCTEST'}, keys: {VRSCTEST: {vrpc: {addresses: ['RAnn']}}}}},
  };
  beforeEach(async () => {
    await AsyncStorage.clear();
    resetProfileLookCache();
  });

  it('Home shows "Making your Valu ID" from the moment the claim starts, before its record is stored', async () => {
    // A restored profile with no Valu ID: the search found none, Home offers "Create your Valu ID".
    const look = {name: null, icon: null, photo: null, valuId: null, idOffer: true, idOfferFrom: 'search'};
    const search = {status: 'none'};
    const rules = appRules({network: TEST, hasId: false}, []);
    expect(homeValuIdRow(shownLook(look, {welcomeKind: 'restored', rules}), 0, null, search)?.state).toBe(VALU_ID_ROW.OFFER);

    // Continue: the claim starts; nothing is stored yet.
    startValuIdClaim('ann_1234', {getState: () => state, now: () => 1000});
    const claim = claimStartOf(HASH);
    expect(await AsyncStorage.getItem(`valu.redesign.valuid.${HASH}`)).toBeNull();
    const now = profileHasValuId({valuId: look.valuId, claim, search});
    const row = homeValuIdRow(shownLook(look, {claim, welcomeKind: 'restored', rules: appRules({network: TEST, hasId: now}, [])}), 1000, null, search);
    expect(row?.state).toBe(VALU_ID_ROW.REGISTERING);
    expect(row?.title).toBe('Making your Valu ID');
    expect(row?.line).toBe('ann_1234.valuid@');

    // "Choose another Valu ID" after a refused claim: the new claim shows over the old record too.
    const refused = {...look, idOffer: false, valuId: {...making, status: 'refused', refusal: 'unavailable'}};
    expect(homeValuIdRow(shownLook(refused, {claim, welcomeKind: 'restored', rules}), 1000)?.title).toBe('Making your Valu ID');

    // Then the record says the same.
    await new Promise(r => setTimeout(r, 0));
    expect(await readValuId(HASH)).toMatchObject({status: 'claiming', fqn: 'ann_1234.valuid@', claimedAt: 1000});
  });
});

// Review 2026-12-19: unlock screen, Restore from backup, "I'm new to Valu" while other profiles are on
// this phone: Rule 3 leaves out "Choose your Valu ID" (and so, by Rule 1, the identity check step)
// when a profile of the new profile's network has a Valu ID (or the stored mark of its search).
describe('onboarding: "I\'m new to Valu" next to other profiles', () => {
  const React = require('react');
  const {act, create} = require('react-test-renderer');
  const {OnboardingProvider, useOnboarding} = require('../../onboarding/OnboardingContext');
  const {nextRoute, ROUTES} = require('../../logic/steps');
  const {writeValuId} = require('../profileLook');
  const {writeOneIdMarks} = require('../oneIdMarks');
  const first = {id: 'First', accountHash: 'f1rst', testnetOverrides: {}};
  const testFirst = {...first, testnetOverrides: {VRSC: 'VRSCTEST'}};
  let ob;
  const Probe = () => {
    ob = useOnboarding();
    return null;
  };
  const run = async (accounts, network, mode = 'onboarding') => {
    let tree;
    await act(async () => {
      tree = create(
        <OnboardingProvider background={{}} mode={mode} restoring getAccounts={() => accounts}>
          <Probe />
        </OnboardingProvider>,
      );
    });
    let skip;
    await act(async () => {
      skip = await ob.checkSkipValuId(network);
    });
    const after = nextRoute('create', ROUTES.faceId, ob.flow);
    act(() => tree.unmount());
    return {skip, after};
  };
  beforeEach(async () => {
    await AsyncStorage.clear();
    resetProfileLookCache();
  });

  it('a profile of the same network with a Valu ID: no "Choose your Valu ID"; another network or none: the step stays', async () => {
    await writeValuId('f1rst', {...made, network: MAIN});
    expect(await run([first], MAIN)).toEqual({skip: true, after: 'Creating'});
    expect(await run([first], TEST)).toEqual({skip: false, after: 'CreateValuId'});
    await writeValuId('f1rst', null);
    expect(await run([first], MAIN)).toEqual({skip: false, after: 'CreateValuId'});
    // A refused claim is no Valu ID.
    await writeValuId('f1rst', {...made, network: MAIN, status: 'refused', refusal: 'unavailable'});
    expect(await run([first], MAIN)).toEqual({skip: false, after: 'CreateValuId'});
  });

  it('the stored mark of a restored profile (found, or being made, after a restart) counts', async () => {
    await writeOneIdMarks('f1rst', {hasId: true});
    expect(await run([testFirst], TEST)).toEqual({skip: true, after: 'Creating'});
    expect(await run([testFirst], MAIN)).toEqual({skip: false, after: 'CreateValuId'});
  });

  it('no other profile (the first onboarding): the step stays', async () => {
    expect(await run([], MAIN)).toEqual({skip: false, after: 'CreateValuId'});
  });
});
