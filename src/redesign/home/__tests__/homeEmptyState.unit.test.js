// Home with the demo switch off (DEMO_HOME = false, Max 2026-12-12): an account with no real content
// sees the designed Home (the "Requests & Credentials" empty state and the "Profile created" row; no
// welcome card since Max's decision of 2026-12-17), never the sample rows.
jest.setTimeout(60000);

import React from 'react';
import {Text} from 'react-native';
import TestRenderer, {act} from 'react-test-renderer';
import {Provider} from 'react-redux';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {P1, hashOf, seedAccounts, signInAs, store} from '../../../tests/helpers/accountFixtures';
import {DEMO_ACTIVITY, DEMO_HOME} from '../demoHome';
import {recordWalletMade} from '../../state/welcomeState';

// The dev-build mainnet guard (devNetworkGuard.js) is tested on its own; these tests use mainnet profiles.
jest.mock('../../credentials/devNetworkGuard', () => ({...jest.requireActual('../../credentials/devNetworkGuard'), blocksMainnetInDev: () => false}));
jest.mock('@react-navigation/native', () => {
  const actual = jest.requireActual('@react-navigation/native');
  const {useEffect, useState} = jest.requireActual('react');
  // Focus is switchable (mockFocus.set(false) = another screen or sheet over Home).
  return {
    ...actual,
    useFocusEffect: effect => {
      const [on, setOn] = useState(mockFocus.on);
      useEffect(() => {
        mockFocus.subs.add(setOn);
        return () => mockFocus.subs.delete(setOn);
      }, []);
      useEffect(() => (on ? effect() : undefined), [effect, on]);
    },
  };
});
const mockFocus = {
  on: true,
  subs: new Set(),
  set(v) {
    mockFocus.on = v;
    mockFocus.subs.forEach(f => f(v));
  },
};
beforeEach(() => {
  mockFocus.on = true;
  mockFocus.subs.clear();
});
jest.mock('react-native-safe-area-context', () => ({
  ...jest.requireActual('react-native-safe-area-context'),
  useSafeAreaInsets: () => ({top: 0, bottom: 0, left: 0, right: 0}),
}));

// The sheets draw nothing here; their props are kept for the identity sheet tests.
let mockSheets = [];
jest.mock('../../components/Sheet', () => ({
  __esModule: true,
  default: props => {
    mockSheets.push(props);
    return null;
  },
  BackdropSourceContext: jest.requireActual('react').createContext(null),
}));
jest.mock('@shopify/react-native-skia', () => {
  const {View} = jest.requireActual('react-native');
  const Stub = ({children}) => <View>{children}</View>;
  return {Canvas: Stub, Circle: Stub, SweepGradient: Stub, vec: () => ({})};
});
jest.mock('@callstack/liquid-glass', () => {
  const {View} = jest.requireActual('react-native');
  return {LiquidGlassView: View, isLiquidGlassSupported: false};
});

// The identity check status (Valu server): no answer unless a test sets one.
const mockAttestation = jest.fn(async () => {
  throw new Error('offline');
});
jest.mock('../../../utils/services/ValuProvider', () => ({
  __esModule: true,
  default: {
    checkAttestationStatus: (...a) => mockAttestation(...a),
    getValuAttestationStatus: (...a) => mockGetAttestation(...a),
    getSumsubSdkToken: jest.fn(),
  },
}));
// POST /get-attestation (the HumanPass offer, S7) and the offer check of the Receive sheet.
const mockGetAttestation = jest.fn(async () => ({success: false, error: 'Applicant has no valid date of birth'}));
const mockCheckOffer = jest.fn();
jest.mock('../../credentials/ReceiveCredential', () => ({
  __esModule: true,
  default: () => null,
  checkOfferRequest: (...a) => mockCheckOffer(...a),
}));
const mockLaunch = jest.fn();
// The NetInfo check of sumsubSdk.js (isPhoneOffline).
let mockPhoneOffline = false;
beforeEach(() => {
  mockPhoneOffline = false;
});
jest.mock('../../../utils/sumsub/sumsubSdk', () => ({
  SUMSUB_OUTCOME: {APPROVED: 'approved', PENDING: 'pending', REJECTED: 'rejected', INCOMPLETE: 'incomplete', ERROR: 'error'},
  isSumsubOffline: () => false,
  isPhoneOffline: async () => mockPhoneOffline,
  launchSumsubSdk: (...a) => mockLaunch(...a),
}));

// The chain search of a restored profile's Valu ID (state/valuIdSearch.js, tested on its own): its
// state as a test sets it; no search runs here.
let mockSearch = null;
const mockRetrySearch = jest.fn();
const mockChooseValuId = jest.fn(async () => 'one');
jest.mock('../../state/valuIdSearch', () => ({
  useValuIdSearch: () => ({search: mockSearch, retry: (...a) => mockRetrySearch(...a)}),
  useValuIdSearchState: () => mockSearch,
  valuIdSearchOf: () => null,
  chooseValuId: (...a) => mockChooseValuId(...a),
  searchBeforeOffer: (...a) => mockSearchBeforeOffer(...a),
}));
// The press on the offer row searches once first (tested on its own): 'go' or 'found'.
const mockSearchBeforeOffer = jest.fn(async () => 'go');
beforeEach(() => {
  mockSearch = null;
});

const HomeScreen = require('../HomeScreen').default;
const {dismissIdentityCard, markIdentityStarted, readIdentityStarted, resetIdentityHidden} = require('../../state/identityState');
const {resetIdentityCheckMemory} = require('../../credentials/useIdentityCheck');

const textOf = renderer =>
  renderer.root
    .findAllByType(Text)
    .map(node => [].concat(node.props.children).filter(c => typeof c === 'string').join(''))
    .join('\n');
const has = (renderer, testID) => renderer.root.findAll(node => node.props.testID === testID).length > 0;

let navigation;
// HomeShell's part: the kept requests of the profile are read before Home fetches a HumanPass offer.
function KeptRequests() {
  require('../../credentials/credentialRequests').useKeptRequests();
  return null;
}

const renderHome = async () => {
  navigation = {navigate: jest.fn(), isFocused: () => true};
  let renderer;
  await act(async () => {
    renderer = TestRenderer.create(
      // The app store of the tests has no subscribe: the state is set before Home renders.
      <Provider store={{getState: () => store.getState(), dispatch: action => store.dispatch(action), subscribe: () => () => {}}}>
        <KeptRequests />
        <HomeScreen navigation={navigation} />
      </Provider>,
    );
  });
  // The welcome and backup records and the stored credentials are read after mount.
  for (let i = 0; i < 5; i++) {
    await act(async () => {
      await new Promise(resolve => setTimeout(resolve, 20));
    });
  }
  return renderer;
};

// The profile's Valu ID, made and shown before (no Valu ID row on Home).
const mockHasValuId = async hash => {
  const {resetProfileLookCache, writeValuId} = require('../../state/profileLook');
  resetProfileLookCache();
  await writeValuId(hash, {fqn: 'main_1234.valuid@', label: 'main_1234', identityAddress: 'iMain', network: 'VRSC', status: 'registered', linked: true, seen: true});
};
// The ID record of a test does not stay for the next one.
afterEach(async () => {
  await require('../../state/profileLook').writeValuId(hashOf('Main wallet'), null);
  require('../../state/profileLook').resetProfileLookCache();
});

const expectNoSamples = renderer => {
  const text = textOf(renderer);
  for (const row of DEMO_ACTIVITY) expect(text).not.toContain(row.title);
};

describe('Home without the demo rows', () => {
  beforeEach(async () => {
    mockAttestation.mockReset();
    mockAttestation.mockRejectedValue(new Error('offline'));
    await seedAccounts([{name: 'Main wallet', password: P1}]);
    await signInAs('Main wallet', P1);
    // These tests are about the welcome card and the empty state. A profile that skipped the check
    // has the S0 identity row in the same slot (local state, design A3): hidden here with "Not now".
    resetIdentityHidden();
    await dismissIdentityCard(hashOf('Main wallet'), 'notStarted');
    // The profile has its Valu ID (shown before: no Valu ID row).
    await mockHasValuId(hashOf('Main wallet'));
  });

  it('the switch is off', () => {
    expect(DEMO_HOME).toBe(false);
  });

  it('a new wallet: no welcome card; the "Requests & Credentials" empty state and the "Profile created" row, no sample rows', async () => {
    await recordWalletMade(hashOf('Main wallet'), 'created');
    const renderer = await renderHome();

    expect(has(renderer, 'home-welcome')).toBe(false);
    expect(textOf(renderer)).not.toContain('Welcome to Valu Wallet');
    expect(has(renderer, 'home-requests-empty')).toBe(true);
    expect(textOf(renderer)).toContain('Profile created');
    expectNoSamples(renderer);
    act(() => renderer.unmount());
  });

  it('a cloud restore: "Profile restored" with the backup date, not "Profile created"', async () => {
    await recordWalletMade(hashOf('Main wallet'), 'restored', {backupAt: Date.parse('2026-12-12T12:00:00Z')});
    const renderer = await renderHome();

    const text = textOf(renderer);
    expect(text).toContain('Profile restored');
    expect(text).toContain('From your cloud backup of');
    expect(text).toContain('Just now');
    expect(text).not.toContain('Profile created');
    expectNoSamples(renderer);
    act(() => renderer.unmount());
  });

  it('a cloud restore with no known date: the short second line', async () => {
    await recordWalletMade(hashOf('Main wallet'), 'restored');
    const renderer = await renderHome();

    expect(textOf(renderer)).toContain('From your cloud backup');
    expect(textOf(renderer)).not.toContain('From your cloud backup of');
    act(() => renderer.unmount());
  });

  it('a record from a build with the welcome card (dismissed): the same Home', async () => {
    await recordWalletMade(hashOf('Main wallet'), 'created');
    const key = `valu.redesign.welcome.${hashOf('Main wallet')}`;
    await AsyncStorage.setItem(key, JSON.stringify({...JSON.parse(await AsyncStorage.getItem(key)), dismissed: true}));
    const renderer = await renderHome();

    expect(has(renderer, 'home-welcome')).toBe(false);
    expect(has(renderer, 'home-requests-empty')).toBe(true);
    expect(textOf(renderer)).toContain('Profile created');
    expectNoSamples(renderer);
    act(() => renderer.unmount());
  });

  it('an account with no welcome record (made before the redesign): the empty state and "No activity yet."', async () => {
    const renderer = await renderHome();

    expect(has(renderer, 'home-requests-empty')).toBe(true);
    expect(textOf(renderer)).toContain('No activity yet.');
    expectNoSamples(renderer);
    act(() => renderer.unmount());
  });
});

const NOT_STARTED_REPLY = {reply: {success: true, data: {status: null, review: null}}};

describe('Home identity row (one thing in the slot) and its sheet', () => {
  const press = async (renderer, testID) => {
    const node = renderer.root.find(n => n.props.testID === testID && typeof n.props.onPress === 'function');
    await act(async () => node.props.onPress());
  };
  const sheet = testID => [...mockSheets].reverse().find(p => p.testID === testID);
  const hash = () => hashOf('Main wallet');

  beforeEach(async () => {
    resetIdentityHidden();
    resetIdentityCheckMemory();
    mockSheets = [];
    mockAttestation.mockReset();
    mockLaunch.mockReset();
    await seedAccounts([{name: 'Main wallet', password: P1}]);
    await signInAs('Main wallet', P1);
    await recordWalletMade(hashOf('Main wallet'), 'created');
    // The profile has its Valu ID (shown before: no Valu ID row). Rule 1 of state/oneIdPerApp.js:
    // only a profile with a Valu ID gets the identity check.
    await mockHasValuId(hashOf('Main wallet'));
  });

  // Max, 2026-12-18: a state that starts a check opens the tall sheet "Get your HumanPass" (it
  // replaces the small "Verify now" / "Not now" sheet; the row's close button still hides the row).
  // The check itself runs in that sheet (VerifyIdentity, mode sheet; useIdentityCheck), so the
  // Home tests of Verify now in the small sheet went (identityCheck.unit and verifyIdentityStep
  // cover the check).
  it('a skipped check: the S0 row from local state, with no Valu request; one tap raises the tall sheet "Get your HumanPass", no small sheet', async () => {
    const renderer = await renderHome();
    expect(mockAttestation).not.toHaveBeenCalled();
    expect(has(renderer, 'home-identity-row')).toBe(true);
    expect(has(renderer, 'home-welcome')).toBe(false);
    const row = renderer.root.find(n => n.props.testID === 'home-identity-row' && n.props.accessibilityRole === 'button');
    expect(row.props.accessibilityLabel).toBe('Verify your identity, Free. It takes a few minutes.');
    expect(row.props.accessibilityHint).toBe('Opens details');

    await press(renderer, 'home-identity-row');
    expect(navigation.navigate).toHaveBeenCalledWith('RedesignVerifyIdentitySheet');
    expect(sheet('home-identity-sheet')?.visible).not.toBe(true);
    expect(sheet('home-needs-valu-id-sheet')?.visible).not.toBe(true);
    // Home starts no check itself: the sheet does.
    expect(mockLaunch).not.toHaveBeenCalled();
    expect(mockAttestation).not.toHaveBeenCalled();
    act(() => renderer.unmount());
  });

  // One Valu ID and one identity check per app (Max, 2026-12-19; state/oneIdPerApp.js).
  describe('one Valu ID and one identity check per app', () => {
    const {setAccounts} = require('../../../actions/actionCreators');
    const {writeValuId} = require('../../state/profileLook');
    const {writeOneIdMarks} = require('../../state/oneIdMarks');
    // A second profile on the phone; testnet: on VRSCTEST (Main wallet is on VRSC).
    const addSecond = async ({testnet = false} = {}) => {
      await seedAccounts([
        {name: 'Main wallet', password: P1},
        {name: 'Second', password: P1},
      ]);
      await signInAs('Main wallet', P1);
      const users = store.getState().authentication.accounts;
      store.dispatch(setAccounts(users.map(u => (u.id === 'Second' && testnet ? {...u, testnetOverrides: {VRSC: 'VRSCTEST'}} : u))));
      await recordWalletMade(hash(), 'created');
      // Main wallet: no Valu ID (a test gives it one).
      await writeValuId(hash(), null);
    };
    const valuRowLabel = renderer => renderer.root.findAll(n => n.props.testID === 'home-valu-id-row' && n.props.accessibilityRole === 'button')[0]?.props.accessibilityLabel ?? null;
    afterEach(async () => {
      await writeValuId(hashOf('Second'), null);
      await writeOneIdMarks(hashOf('Second'), {hasId: false, hasCheck: false});
    });

    it('Rule 1 and Rule 3: a profile made with Add profile (no Valu ID): no "Verify your identity"; "Create your Valu ID" instead', async () => {
      await writeValuId(hash(), null);
      require('../../state/profileLook').resetProfileLookCache();
      const renderer = await renderHome();
      expect(has(renderer, 'home-identity-row')).toBe(false);
      expect(valuRowLabel(renderer)).toBe('Create your Valu ID, Free. No more passwords.');
      act(() => renderer.unmount());
    });

    it('Rule 1: no Valu ID, but a check of its own in review: the status row stays', async () => {
      await writeValuId(hash(), null);
      require('../../state/profileLook').resetProfileLookCache();
      await markIdentityStarted(hash());
      mockAttestation.mockResolvedValue({
        reply: {success: true, data: {status: 'VALU_POL_PENDING', review: {reviewStatus: 'pending', reviewAnswer: null, reviewRejectType: null, reasonCode: null}}},
      });
      const renderer = await renderHome();
      expect(textOf(renderer)).toContain('Identity check in review');
      act(() => renderer.unmount());
    });

    it('Rule 2: another profile of the network pressed Verify now: no "Verify your identity" here; the other network does not count', async () => {
      await addSecond();
      await mockHasValuId(hash());
      await markIdentityStarted(hashOf('Second'));
      let renderer = await renderHome();
      expect(has(renderer, 'home-identity-row')).toBe(false);
      act(() => renderer.unmount());

      await addSecond({testnet: true});
      await mockHasValuId(hash());
      await markIdentityStarted(hashOf('Second'));
      renderer = await renderHome();
      expect(has(renderer, 'home-identity-row')).toBe(true);
      act(() => renderer.unmount());
    });

    it('Rule 3: another profile of the network has a Valu ID (or one being made): no "Create your Valu ID"; removed: the offer comes back', async () => {
      await addSecond();
      await writeValuId(hashOf('Second'), {fqn: 'sec_1.valuid@', label: 'sec_1', identityAddress: 'iSec', network: 'VRSC', status: 'registering', claimedAt: Date.now()});
      let renderer = await renderHome();
      expect(valuRowLabel(renderer)).toBeNull();
      expect(has(renderer, 'home-identity-row')).toBe(false);
      act(() => renderer.unmount());

      // On VRSCTEST it does not count.
      await addSecond({testnet: true});
      await writeValuId(hashOf('Second'), {fqn: 'sec_1.valuid@', label: 'sec_1', identityAddress: 'iSec', network: 'VRSCTEST', status: 'registered', seen: true});
      renderer = await renderHome();
      expect(valuRowLabel(renderer)).toBe('Create your Valu ID, Free. No more passwords.');
      act(() => renderer.unmount());

      // The ID owner removed (its record and its place in the list).
      await addSecond();
      await writeValuId(hashOf('Second'), {fqn: 'sec_1.valuid@', label: 'sec_1', identityAddress: 'iSec', network: 'VRSC', status: 'registered', seen: true});
      await require('../../state/profileLook').clearProfileLook(hashOf('Second'));
      store.dispatch(setAccounts(store.getState().authentication.accounts.filter(u => u.id !== 'Second')));
      renderer = await renderHome();
      expect(valuRowLabel(renderer)).toBe('Create your Valu ID, Free. No more passwords.');
      act(() => renderer.unmount());
    });
    // Review 2026-12-19: what only the restore search knew (memory) is kept as a mark per profile
    // (state/oneIdMarks.js), so it still counts after an app restart (no search state in memory).
    it('Rule 3 after a restart: another profile whose search found an ID or heard "making" or "has" (a stored mark, nothing in memory): no "Create your Valu ID"', async () => {
      await addSecond();
      await writeOneIdMarks(hashOf('Second'), {hasId: true});
      let renderer = await renderHome();
      expect(valuRowLabel(renderer)).toBeNull();
      act(() => renderer.unmount());
      // A real "none" removed the mark: the offer is back.
      await writeOneIdMarks(hashOf('Second'), {hasId: false});
      renderer = await renderHome();
      expect(valuRowLabel(renderer)).toBe('Create your Valu ID, Free. No more passwords.');
      act(() => renderer.unmount());
    });

    it('Rule 2 after a restart: another profile whose server read showed a check (a stored mark, also a HumanPass made on another phone): no "Verify your identity"', async () => {
      await addSecond();
      await mockHasValuId(hash());
      await writeOneIdMarks(hashOf('Second'), {hasCheck: true});
      let renderer = await renderHome();
      expect(has(renderer, 'home-identity-row')).toBe(false);
      act(() => renderer.unmount());
      await writeOneIdMarks(hashOf('Second'), {hasCheck: false});
      renderer = await renderHome();
      expect(has(renderer, 'home-identity-row')).toBe(true);
      act(() => renderer.unmount());
    });

    it('a refused claim while another profile of the network has a Valu ID: the status stays, no "Choose another Valu ID"', async () => {
      const refused = {fqn: 'bob_1234.valuid@', label: 'bob_1234', identityAddress: 'iBob', network: 'VRSC', status: 'refused', refusal: 'unavailable', claimedAt: Date.now() - 60000};
      const openSheet = async () => {
        mockSheets = [];
        const renderer = await renderHome();
        const row = renderer.root.findAll(n => n.props.testID === 'home-valu-id-row' && typeof n.props.onPress === 'function')[0];
        await act(async () => row.props.onPress());
        return renderer;
      };
      const valuSheet = () => [...mockSheets].reverse().find(p => p.testID === 'home-valu-id-sheet');
      // Alone on the network: "Choose another Valu ID".
      await addSecond({testnet: true});
      await writeValuId(hash(), refused);
      await writeValuId(hashOf('Second'), {fqn: 'sec_1.valuid@', label: 'sec_1', identityAddress: 'iSec', network: 'VRSCTEST', status: 'registered', seen: true});
      let renderer = await openSheet();
      expect(valuSheet().visible).toBe(true);
      expect(valuSheet().buttons.map(b => b.label)).toEqual(['Choose another Valu ID']);
      act(() => renderer.unmount());
      // Another profile of the same network has one: the status, no button.
      await addSecond();
      await writeValuId(hash(), refused);
      await writeValuId(hashOf('Second'), {fqn: 'sec_1.valuid@', label: 'sec_1', identityAddress: 'iSec', network: 'VRSC', status: 'registered', seen: true});
      renderer = await openSheet();
      expect(valuSheet().visible).toBe(true);
      expect(valuSheet().title).toBeTruthy();
      expect(valuSheet().buttons).toEqual([]);
      act(() => renderer.unmount());
    });
  });

  it('in review: the row says so; the sheet has no button (the app reads by itself)', async () => {
    await markIdentityStarted(hash());
    mockAttestation.mockResolvedValue({
      reply: {success: true, data: {status: 'VALU_POL_PENDING', review: {reviewStatus: 'pending', reviewAnswer: null, reviewRejectType: null, reasonCode: null}}},
    });
    const renderer = await renderHome();
    expect(textOf(renderer)).toContain('Identity check in review');
    expect(textOf(renderer)).toContain('We tell you here when it is done.');
    await press(renderer, 'home-identity-row');
    expect(sheet('home-identity-sheet').visible).toBe(true);
    expect(sheet('home-identity-sheet').buttons).toEqual([]);
    act(() => renderer.unmount());
  });

  it('the small sheet "in review" is open and the status turns to try again (app back from the background): the sheet closes; "Try again" is not offered there; the next row tap raises the tall sheet', async () => {
    const {AppState} = require('react-native');
    let onAppState;
    // Assigned and put back by hand: mockRestore would also reset the setup's own jest.fn.
    const realListen = AppState.addEventListener;
    AppState.addEventListener = (type, fn) => {
      if (type === 'change') onAppState = fn;
      return {remove: () => {}};
    };
    await markIdentityStarted(hash());
    mockAttestation.mockResolvedValue({
      reply: {success: true, data: {status: 'VALU_POL_PENDING', review: {reviewStatus: 'pending', reviewAnswer: null, reviewRejectType: null, reasonCode: null}}},
    });
    const renderer = await renderHome();
    await press(renderer, 'home-identity-row');
    expect(sheet('home-identity-sheet').visible).toBe(true);

    mockAttestation.mockResolvedValue({
      reply: {success: true, data: {review: {reviewStatus: 'completed', reviewAnswer: 'RED', reviewRejectType: 'RETRY', reasonCode: 'selfie'}}},
    });
    const now = Date.now();
    const clock = jest.spyOn(Date, 'now').mockReturnValue(now + 60000);
    await act(async () => onAppState('active'));
    await act(async () => {
      await new Promise(resolve => setTimeout(resolve, 20));
    });
    clock.mockRestore();
    expect(textOf(renderer)).toContain('Check your ID again');
    expect(sheet('home-identity-sheet').visible).toBe(false);
    expect(mockLaunch).not.toHaveBeenCalled();
    await press(renderer, 'home-identity-row');
    expect(navigation.navigate).toHaveBeenCalledWith('RedesignVerifyIdentitySheet');
    expect(sheet('home-identity-sheet').visible).toBe(false);
    AppState.addEventListener = realListen;
    act(() => renderer.unmount());
  });

  it('S4: the row raises the tall sheet too (its "Try again" starts the check there)', async () => {
    await markIdentityStarted(hash());
    mockAttestation.mockResolvedValue({
      reply: {success: true, data: {review: {reviewStatus: 'completed', reviewAnswer: 'RED', reviewRejectType: 'RETRY', reasonCode: 'selfie'}}},
    });
    const renderer = await renderHome();
    expect(textOf(renderer)).toContain('Check your ID again');
    await press(renderer, 'home-identity-row');
    expect(navigation.navigate).toHaveBeenCalledWith('RedesignVerifyIdentitySheet');
    expect(sheet('home-identity-sheet')?.visible).not.toBe(true);
    expect(mockLaunch).not.toHaveBeenCalled();
    act(() => renderer.unmount());
  });

  it('a profile that pressed Verify now: no row when the status cannot be read', async () => {
    await markIdentityStarted(hash());
    mockAttestation.mockRejectedValue(new Error('offline'));
    const renderer = await renderHome();
    expect(has(renderer, 'home-identity-row')).toBe(false);
    expect(has(renderer, 'home-requests-empty')).toBe(true);
    act(() => renderer.unmount());
  });

  describe('S7 (proof ready): the HumanPass offer', () => {
    const {resetHumanPassMemory} = require('../../credentials/humanPassOffer');
    const {clearRequests} = require('../../credentials/credentialRequests');
    const {describeCredential} = require('../../credentials/credentialFormat');
    const {decodeHostedPacket, hostedBytes} = require('../../credentials/credentialOffer');
    const humanPass = require('../../credentials/__tests__/fixtures/humanpass-none.json');
    beforeEach(async () => {
      resetIdentityCheckMemory();
      resetHumanPassMemory();
      clearRequests();
      mockGetAttestation.mockClear();
      mockCheckOffer.mockReset();
      await markIdentityStarted(hash());
      mockAttestation.mockResolvedValue({reply: {success: true, data: {status: 'VALU_POL_READY', identity: {linked: true}}}});
    });

    it('asks once for the HumanPass; a failed fetch keeps "Identity verified" and shows no server text; the next visit sends nothing', async () => {
      let renderer = await renderHome();
      expect(mockGetAttestation).toHaveBeenCalledTimes(1);
      const [body, options] = mockGetAttestation.mock.calls[0];
      expect(body).toEqual({credential: 'humanpass'});
      expect(options.valuSessionScope).toEqual({sessionScoped: true, accountHash: hash(), sessionEpoch: expect.any(Number)});
      expect(textOf(renderer)).toContain('Identity verified');
      expect(textOf(renderer)).toContain('We are making your HumanPass.');
      expect(textOf(renderer)).not.toContain('date of birth');
      act(() => renderer.unmount());
      // Back to Home within the retry gap: no second record on the server.
      renderer = await renderHome();
      expect(mockGetAttestation).toHaveBeenCalledTimes(1);
      act(() => renderer.unmount());
    });

    // Max, 2026-12-18: the HumanPass that Home fetched is stored by itself (no Receive sheet, no
    // Accept); Home shows "Your HumanPass is ready" once. Before: an open request row.
    const {VALU_HUMANPASS_ISSUER} = require('../../credentials/humanPassOffer');
    const checkedPass = identityID => {
      const {mmrDescriptor, signatureData} = decodeHostedPacket(hostedBytes(humanPass.dataHex));
      signatureData.identityID = identityID;
      const card = {...describeCredential(mmrDescriptor), name: 'HumanPass', issuer: {iAddress: identityID, name: 'ValuLogin@'}};
      return {phase: 'ready', result: {card, mmrDescriptor, signatureData}};
    };
    const storedNames = async () => {
      const {requestAttestationData} = require('../../../utils/auth/authBox');
      return Object.values(await requestAttestationData('attestations_provisioned')).map(e => [e.name, e.autoStored === true]);
    };

    it('stores the pass of the pinned Valu identity by itself: no request row; the ready row shows once, opens the pass; Activity "Pass received"', async () => {
      mockGetAttestation.mockResolvedValue({data: humanPass.deeplink});
      mockCheckOffer.mockResolvedValue(checkedPass(VALU_HUMANPASS_ISSUER.VRSC));
      let renderer = await renderHome();
      expect(mockGetAttestation).toHaveBeenCalledTimes(1);
      expect(await storedNames()).toEqual([['HumanPass', true]]);
      // No request row and no identity row: the ready row in its slot.
      expect(has(renderer, 'home-requests')).toBe(false);
      expect(has(renderer, 'home-identity-row')).toBe(false);
      const row = () => renderer.root.find(n => n.props.testID === 'home-pass-ready-row' && n.props.accessibilityRole === 'button');
      expect(row().props.accessibilityLabel).toBe('Your HumanPass is ready, It is in Credentials.');
      expect(row().props.accessibilityHint).toBe('Opens your HumanPass');
      expect(has(renderer, 'home-pass-ready-row-close')).toBe(true);
      expect(textOf(renderer)).toContain('Pass received');
      expect(textOf(renderer)).not.toContain('Pass Accepted');
      // A tap opens the pass itself (the screen of its Activity row).
      act(() => row().props.onPress());
      expect(navigation.navigate).toHaveBeenCalledWith('RedesignCredentialDetail', {id: expect.stringMatching(/^[0-9a-f]{64}$/)});
      act(() => renderer.unmount());
      // Shown once: the next visit has no ready row and sends nothing.
      renderer = await renderHome();
      expect(has(renderer, 'home-pass-ready-row')).toBe(false);
      expect(mockGetAttestation).toHaveBeenCalledTimes(1);
      act(() => renderer.unmount());
    });

    it('a pass signed by the Valu identity of the other network: nothing stored, no row; "Identity verified" stays', async () => {
      mockGetAttestation.mockResolvedValue({data: humanPass.deeplink});
      mockCheckOffer.mockResolvedValue(checkedPass(VALU_HUMANPASS_ISSUER.VRSCTEST));
      const renderer = await renderHome();
      expect(mockCheckOffer).toHaveBeenCalledTimes(1);
      expect(await storedNames()).toEqual([]);
      expect(has(renderer, 'home-requests')).toBe(false);
      expect(has(renderer, 'home-pass-ready-row')).toBe(false);
      expect(textOf(renderer)).toContain('We are making your HumanPass.');
      act(() => renderer.unmount());
    });
  });

  // The small sheet with Verify now is left only for the debug preview of a state
  // (identityPreview.js; a real S0 raises the tall sheet).
  it('debug preview S0: the small sheet keeps Verify now; while the check starts the row does not open its sheet again; it stays focusable and says busy', async () => {
    const {nextIdentityPreview, identityPreview, PREVIEW_STATES} = require('../../credentials/identityPreview');
    act(() => nextIdentityPreview());
    expect(identityPreview().state).toBe('notStarted');
    mockAttestation.mockResolvedValue(NOT_STARTED_REPLY);
    let finish;
    mockLaunch.mockImplementation(() => new Promise(resolve => (finish = resolve)));
    const renderer = await renderHome();
    const row = () => renderer.root.find(n => n.props.testID === 'home-identity-row' && n.props.accessibilityRole === 'button');
    expect(row().props.accessibilityState).toEqual({busy: false});
    await press(renderer, 'home-identity-row');
    await act(async () => sheet('home-identity-sheet').buttons[0].onPress());
    expect(sheet('home-identity-sheet').visible).toBe(false);

    // The sheet still slides out: a tap on the row does not open it again.
    expect(row().props.accessibilityState).toEqual({busy: true});
    expect(row().props.accessibilityLabel).toBe('Verify your identity, Free. It takes a few minutes.');
    expect(row().props.onPress).toBeUndefined();
    expect(has(renderer, 'home-identity-row-busy')).toBe(true);
    await act(async () => row().props.onPress?.());
    expect(sheet('home-identity-sheet').visible).toBe(false);

    // The sheet is gone, the token loads (the SDK screens are not open yet): still busy.
    await act(async () => sheet('home-identity-sheet').onDismiss());
    expect(mockLaunch).toHaveBeenCalledTimes(1);
    expect(row().props.accessibilityState).toEqual({busy: true});
    await act(async () => row().props.onPress?.());
    expect(sheet('home-identity-sheet').visible).toBe(false);

    // The check settled: the row opens its sheet again.
    await act(async () => finish({outcome: 'incomplete', status: 'Incomplete'}));
    expect(row().props.accessibilityState).toEqual({busy: false});
    expect(has(renderer, 'home-identity-row-busy')).toBe(false);
    await press(renderer, 'home-identity-row');
    expect(sheet('home-identity-sheet').visible).toBe(true);
    expect(navigation.navigate).not.toHaveBeenCalledWith('RedesignVerifyIdentitySheet');
    act(() => renderer.unmount());
    // The preview off again (memory only).
    act(() => PREVIEW_STATES.slice(1).forEach(() => nextIdentityPreview()));
    expect(identityPreview()).toBeNull();
  });

  it('S5 rejected for good: the only button is a quiet "Hide" text button; it hides the row for this profile for good', async () => {
    const {clearIdentityRecord} = require('../../state/identityState');
    await markIdentityStarted(hash());
    mockAttestation.mockResolvedValue({
      reply: {success: true, data: {review: {reviewStatus: 'completed', reviewAnswer: 'RED', reviewRejectType: 'FINAL', reasonCode: null}}},
    });
    let renderer = await renderHome();
    expect(textOf(renderer)).toContain('We could not verify your identity');
    await press(renderer, 'home-identity-row');
    const open = sheet('home-identity-sheet');
    expect(open.buttons.map(b => [b.label, b.variant])).toEqual([['Hide', 'text']]);
    await act(async () => open.buttons[0].onPress());
    expect(sheet('home-identity-sheet').visible).toBe(false);
    expect(has(renderer, 'home-identity-row')).toBe(false);
    act(() => renderer.unmount());

    // A new app start: still hidden (stored for this profile).
    resetIdentityHidden();
    resetIdentityCheckMemory();
    renderer = await renderHome();
    expect(textOf(renderer)).not.toContain('We could not verify your identity');
    expect(has(renderer, 'home-identity-row')).toBe(false);
    act(() => renderer.unmount());

    // The identity memory of the profile is cleared (removal, name reuse): the row comes back.
    await clearIdentityRecord(hash());
    await markIdentityStarted(hash());
    renderer = await renderHome();
    expect(has(renderer, 'home-identity-row')).toBe(true);
    act(() => renderer.unmount());
  });
});


// Done status rows (Max, 2026-12-16): the ready Valu ID row goes once it was shown on Home (stored
// at the first showing, kept for that visit), or at once by its close button; "Valu ID ready"
// stays in Activity. "Verify your identity" closes as "Not now". In-progress rows have no close.
describe('Home rows: close button and auto-clear', () => {
  const {readProfileLook, resetProfileLookCache, writeValuId} = require('../../state/profileLook');
  const FQN = 'bob_stones_4821.valuid@';
  const hash = () => hashOf('Main wallet');
  const closeOf = (renderer, testID) => renderer.root.findAll(n => n.props.testID === `${testID}-close` && typeof n.props.onPress === 'function')[0];
  // The close motion (fade, then fold: CLOSE_FADE_MS + CLOSE_FOLD_MS, 400 ms) runs on animation
  // frames. Under a full parallel test run the frames come late, so a fixed wait of 700 ms was
  // sometimes too short (1 in about 5 runs under load): wait for the end of the motion (the row's
  // onClose), at most 5 s.
  const pressClose = async (renderer, testID) => {
    const node = closeOf(renderer, testID);
    await act(async () => node.props.onPress());
    for (let waited = 0; waited < 5000 && has(renderer, testID); waited += 100) {
      await act(async () => {
        await new Promise(resolve => setTimeout(resolve, 100));
      });
    }
    await act(async () => {
      await new Promise(resolve => setTimeout(resolve, 50));
    });
  };

  beforeEach(async () => {
    resetIdentityHidden();
    resetIdentityCheckMemory();
    mockSheets = [];
    mockAttestation.mockReset();
    await seedAccounts([{name: 'Main wallet', password: P1}]);
    await signInAs('Main wallet', P1);
    await recordWalletMade(hash(), 'created');
    resetProfileLookCache();
  });
  const ready = extra =>
    writeValuId(hash(), {fqn: FQN, label: 'bob_stones_4821', identityAddress: 'iAddr', status: 'registered', claimedAt: Date.now() - 60000, readyAt: Date.now() - 30000, ...extra});

  it('ready: shown once, stored as seen, stays for this visit; the next visit has no row; Activity keeps "Valu ID ready"', async () => {
    await ready();
    let renderer = await renderHome();
    expect(has(renderer, 'home-valu-id-row')).toBe(true);
    expect(closeOf(renderer, 'home-valu-id-row').props.accessibilityLabel).toBe('Dismiss, Your Valu ID is ready');
    expect((await readProfileLook(hash())).valuId.seen).toBe(true);
    expect(textOf(renderer)).toContain('Valu ID ready');
    act(() => renderer.unmount());

    renderer = await renderHome();
    expect(has(renderer, 'home-valu-id-row')).toBe(false);
    expect(textOf(renderer)).toContain('Valu ID ready');
    act(() => renderer.unmount());
  });

  it('ready under the first-funds sheet: not stored as seen (not shown yet)', async () => {
    await ready();
    const backupState = require('../../state/backupState');
    const spy = jest.spyOn(backupState, 'backupPrompt').mockReturnValue('sheet');
    const renderer = await renderHome();
    expect([...mockSheets].reverse().find(p => p.testID === 'home-funds-sheet').visible).toBe(true);
    expect((await readProfileLook(hash())).valuId.seen).toBe(false);
    spy.mockRestore();
    act(() => renderer.unmount());
  });

  it('first funds while Home is not focused (a sheet or screen over it): not presented, not recorded; on focus: presented once', async () => {
    await ready();
    const backupState = require('../../state/backupState');
    const shown = jest.spyOn(backupState, 'markFundsSheetShown').mockImplementation(async () => {});
    // As the real one: the sheet once, then the card (the shown flag is in the Home state).
    const spy = jest.spyOn(backupState, 'backupPrompt').mockImplementation(() => (shown.mock.calls.length ? 'card' : 'sheet'));
    const sheet = testID => [...mockSheets].reverse().find(p => p.testID === testID);
    mockSheets = [];
    mockFocus.set(false);
    const renderer = await renderHome();
    expect(sheet('home-funds-sheet')?.visible).not.toBe(true);
    expect(shown).not.toHaveBeenCalled();
    await act(async () => mockFocus.set(true));
    expect(sheet('home-funds-sheet').visible).toBe(true);
    expect(shown).toHaveBeenCalledTimes(1);
    await act(async () => mockFocus.set(false));
    await act(async () => mockFocus.set(true));
    expect(shown).toHaveBeenCalledTimes(1);
    spy.mockRestore();
    shown.mockRestore();
    act(() => renderer.unmount());
  });

  it('ready: the close button removes the row at once and stores it', async () => {
    await ready();
    const renderer = await renderHome();
    await pressClose(renderer, 'home-valu-id-row');
    expect(has(renderer, 'home-valu-id-row')).toBe(false);
    expect((await readProfileLook(hash())).valuId.seen).toBe(true);
    expect(textOf(renderer)).toContain('Valu ID ready');
    act(() => renderer.unmount());
  });

  it('in progress: no close button, never stored as seen', async () => {
    await writeValuId(hash(), {fqn: FQN, label: 'bob_stones_4821', identityAddress: 'iAddr', status: 'registering', claimedAt: Date.now()});
    const renderer = await renderHome();
    expect(has(renderer, 'home-valu-id-row')).toBe(true);
    expect(closeOf(renderer, 'home-valu-id-row')).toBeUndefined();
    expect(textOf(renderer)).not.toContain('Valu ID ready');
    act(() => renderer.unmount());
  });

  describe('the chain search of a restored profile (state/valuIdSearch.js)', () => {
    const IDS = [
      {fqn: 'new_1111.valuid@', label: 'new_1111', identityAddress: 'iNew', network: 'VRSC', height: 300},
      {fqn: 'mid_2222.valuid@', label: 'mid_2222', identityAddress: 'iMid', network: 'VRSC', height: 200},
      {fqn: 'old_3333.valuid@', label: 'old_3333', identityAddress: 'iOld', network: 'VRSC', height: 100},
    ];
    const rowOf = renderer => renderer.root.findAll(n => n.props.testID === 'home-valu-id-row' && n.props.accessibilityRole === 'button')[0];
    const valuSheet = () => [...mockSheets].reverse().find(p => p.testID === 'home-valu-id-sheet');
    const order = renderer => renderer.root.findAll(n => ['home-valu-id-row', 'home-identity-row'].includes(n.props.testID) && n.props.accessibilityRole === 'button').map(n => n.props.testID).filter((id, i, all) => all.indexOf(id) === i);
    const press = async node => act(async () => node.props.onPress());

    it('searching: "Looking for your Valu ID" / "This takes a few seconds.", busy, no tap; no "Verify your identity" while no Valu ID is known (Rule 1, Max 2026-12-19)', async () => {
      mockSearch = {status: 'searching', ids: [], at: Date.now()};
      const renderer = await renderHome();
      const row = rowOf(renderer);
      expect(row.props.accessibilityLabel).toBe('Looking for your Valu ID, This takes a few seconds.');
      expect(row.props.accessibilityState).toEqual({busy: true, disabled: true});
      expect(row.props.onPress).toBeUndefined();
      expect(has(renderer, 'home-valu-id-row-busy')).toBe(true);
      expect(order(renderer)).toEqual(['home-valu-id-row']);
      act(() => renderer.unmount());
    });

    it('unknown: "Waiting for a connection."; a tap opens "No connection", "Try again" searches again', async () => {
      mockSearch = {status: 'unknown', ids: [], at: Date.now()};
      const renderer = await renderHome();
      const row = rowOf(renderer);
      expect(row.props.accessibilityLabel).toBe('Looking for your Valu ID, Waiting for a connection.');
      await press(row);
      const sheet = valuSheet();
      expect(sheet).toMatchObject({visible: true, title: 'No connection', body: 'We look for your Valu ID again when you are online.'});
      expect(sheet.buttons.map(b => b.label)).toEqual(['Try again']);
      await act(async () => sheet.buttons[0].onPress());
      expect(mockRetrySearch).toHaveBeenCalledTimes(1);
      expect(valuSheet().visible).toBe(false);
      act(() => renderer.unmount());
    });

    for (const [status, label] of [
      ['making', 'Making your Valu ID, It usually takes about 5 minutes.'],
      ['has', 'Your Valu ID is taking longer, No action needed.'],
    ]) {
      it(`server ${status}: "${label}" (no name); a tap opens the tall Valu ID sheet, no small sheet, no search first`, async () => {
        mockSearch = {status, ids: [], at: Date.now()};
        const renderer = await renderHome();
        const row = rowOf(renderer);
        expect(row.props.accessibilityLabel).toBe(label);
        navigation.navigate.mockClear();
        await press(row);
        expect(navigation.navigate).toHaveBeenCalledWith('RedesignValuIdSheet');
        expect(valuSheet()?.visible ?? false).toBe(false);
        expect(mockSearchBeforeOffer).not.toHaveBeenCalled();
        act(() => renderer.unmount());
      });
    }

    it('several: "Choose your Valu ID" / "We found 3. A profile uses one."; the pick list preselects the newest; "Use this ID" links the chosen one', async () => {
      mockSearch = {status: 'several', ids: IDS, at: Date.now()};
      mockChooseValuId.mockClear();
      const renderer = await renderHome();
      const row = rowOf(renderer);
      expect(row.props.accessibilityLabel).toBe('Choose your Valu ID, We found 3. A profile uses one.');
      expect(order(renderer)).toEqual(['home-valu-id-row', 'home-identity-row']);
      await press(row);
      let sheet = valuSheet();
      expect(sheet).toMatchObject({visible: true, title: 'Choose your Valu ID', body: 'We found 3 for this profile. A profile uses one. The others stay yours.', art: null});
      expect(sheet.buttons.map(b => b.label)).toEqual(['Use this ID', 'Not now']);
      expect(sheet.buttons[0].variant).toBe('accent');
      expect(sheet.children.props).toMatchObject({ids: IDS, selected: 'iNew'});
      // Another choice, then "Use this ID".
      await act(async () => sheet.children.props.onSelect('iOld'));
      sheet = valuSheet();
      expect(sheet.children.props.selected).toBe('iOld');
      await act(async () => sheet.buttons[0].onPress());
      expect(mockChooseValuId).toHaveBeenCalledWith(expect.objectContaining({getState: expect.any(Function)}), 'iOld');
      act(() => renderer.unmount());
    });

    it('several: "Not now" closes the list and keeps the row', async () => {
      mockSearch = {status: 'several', ids: IDS.slice(0, 2), at: Date.now()};
      mockChooseValuId.mockClear();
      const renderer = await renderHome();
      expect(rowOf(renderer).props.accessibilityLabel).toBe('Choose your Valu ID, We found 2. A profile uses one.');
      await press(rowOf(renderer));
      await act(async () => valuSheet().buttons[1].onPress());
      expect(valuSheet().visible).toBe(false);
      expect(mockChooseValuId).not.toHaveBeenCalled();
      expect(has(renderer, 'home-valu-id-row')).toBe(true);
      act(() => renderer.unmount());
    });

    it('one found: "Valu ID found" / the ID, closable, cleared once shown; Activity says "Valu ID found"; its sheet says "It now shows on your profile." with "Done"', async () => {
      mockSearch = {status: 'one', ids: IDS.slice(0, 1), at: Date.now()};
      await writeValuId(hash(), {fqn: 'new_1111.valuid@', label: 'new_1111', identityAddress: 'iNew', network: 'VRSC', status: 'registered', linked: true, found: true, readyAt: Date.now()});
      let renderer = await renderHome();
      const row = rowOf(renderer);
      expect(row.props.accessibilityLabel).toBe('Valu ID found, new_1111.valuid@');
      expect(closeOf(renderer, 'home-valu-id-row').props.accessibilityLabel).toBe('Dismiss, Valu ID found');
      expect(order(renderer)).toEqual(['home-valu-id-row', 'home-identity-row']);
      expect(textOf(renderer)).toContain('Valu ID found');
      expect(textOf(renderer)).not.toContain('Valu ID ready');
      await press(row);
      const sheet = valuSheet();
      expect(sheet).toMatchObject({visible: true, title: 'Valu ID found', body: 'It now shows on your profile.'});
      expect(sheet.buttons.map(b => b.label)).toEqual(['Done']);
      expect((await readProfileLook(hash())).valuId.seen).toBe(true);
      act(() => renderer.unmount());
      renderer = await renderHome();
      expect(has(renderer, 'home-valu-id-row')).toBe(false);
      expect(textOf(renderer)).toContain('Valu ID found');
      act(() => renderer.unmount());
    });

    it('none: the offer row of Skip ("Create your Valu ID" / "Free. No more passwords.") opens the tall Valu ID sheet', async () => {
      mockSearch = {status: 'none', ids: [], at: Date.now()};
      await require('../../state/profileLook').setValuIdOffer(hash(), {from: 'search'});
      const renderer = await renderHome();
      const row = rowOf(renderer);
      expect(row.props.accessibilityLabel).toBe('Create your Valu ID, Free. No more passwords.');
      await press(row);
      expect(mockSearchBeforeOffer).toHaveBeenCalledTimes(1);
      expect(navigation.navigate).toHaveBeenCalledWith('RedesignValuIdSheet');
      act(() => renderer.unmount());
    });

    it('none, the press: the row says "Looking for your Valu ID" (busy, no tap) while it searches; no ID found: the tall Valu ID sheet opens', async () => {
      mockSearch = {status: 'none', ids: [], at: Date.now() - 60000};
      await require('../../state/profileLook').setValuIdOffer(hash(), {from: 'search'});
      let release;
      mockSearchBeforeOffer.mockImplementationOnce(() => new Promise(r => (release = () => r('go'))));
      const renderer = await renderHome();
      navigation.navigate.mockClear();
      await press(rowOf(renderer));
      const waiting = rowOf(renderer);
      expect(waiting.props.accessibilityLabel).toBe('Looking for your Valu ID, This takes a few seconds.');
      expect(waiting.props.accessibilityState).toEqual({busy: true, disabled: true});
      expect(waiting.props.onPress).toBeUndefined();
      expect(navigation.navigate).not.toHaveBeenCalled();
      await act(async () => release());
      expect(rowOf(renderer).props.accessibilityLabel).toBe('Create your Valu ID, Free. No more passwords.');
      expect(navigation.navigate).toHaveBeenCalledWith('RedesignValuIdSheet');
      act(() => renderer.unmount());
    });

    it('none, the press: an ID found by that search is shown ("Valu ID found") and the Valu ID step does not open', async () => {
      mockSearch = {status: 'none', ids: [], at: Date.now() - 60000};
      await require('../../state/profileLook').setValuIdOffer(hash(), {from: 'search'});
      mockSearchBeforeOffer.mockImplementationOnce(async () => {
        await writeValuId(hash(), {fqn: 'late_9999.valuid@', label: 'late_9999', identityAddress: 'iLate', network: 'VRSC', status: 'registered', linked: true, found: true, readyAt: Date.now()});
        return 'found';
      });
      const renderer = await renderHome();
      navigation.navigate.mockClear();
      await press(rowOf(renderer));
      expect(navigation.navigate).not.toHaveBeenCalled();
      expect(rowOf(renderer).props.accessibilityLabel).toBe('Valu ID found, late_9999.valuid@');
      act(() => renderer.unmount());
    });

    it('none, the press: the user left Home while it searched: no screen opens', async () => {
      mockSearch = {status: 'none', ids: [], at: Date.now() - 60000};
      await require('../../state/profileLook').setValuIdOffer(hash(), {from: 'search'});
      let release;
      mockSearchBeforeOffer.mockImplementationOnce(() => new Promise(r => (release = () => r('go'))));
      const renderer = await renderHome();
      navigation.navigate.mockClear();
      await press(rowOf(renderer));
      navigation.isFocused = () => false;
      await act(async () => release());
      expect(navigation.navigate).not.toHaveBeenCalled();
      delete navigation.isFocused;
      act(() => renderer.unmount());
    });
  });

  it('"Verify your identity": the close button does what "Not now" does (until the next start)', async () => {
    await mockHasValuId(hash());
    let renderer = await renderHome();
    expect(has(renderer, 'home-identity-row')).toBe(true);
    const close = closeOf(renderer, 'home-identity-row');
    expect(close.props.accessibilityLabel).toBe('Dismiss, Verify your identity');
    expect(close.props.accessibilityHint).toMatch(/next time you open the app/);
    await pressClose(renderer, 'home-identity-row');
    expect(has(renderer, 'home-identity-row')).toBe(false);
    act(() => renderer.unmount());
    renderer = await renderHome();
    expect(has(renderer, 'home-identity-row')).toBe(false);
    act(() => renderer.unmount());
    resetIdentityHidden();
    renderer = await renderHome();
    expect(has(renderer, 'home-identity-row')).toBe(true);
    act(() => renderer.unmount());
  });
});
