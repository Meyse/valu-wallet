// Onboarding identity check step (plan F Phase 1, C.5 option 1): Creating moves to it only after the
// wallet is saved and signed in; "Do it later" and every outcome go on to the wallet; onboarding
// never waits for the review. S0 is the intro (design "A Fan") and is local: no Valu request until
// the user presses Verify now (Max, 2026-12-15).
import React from 'react';
import {act, create} from 'react-test-renderer';

let mockStep;
let mockBlock;
let mockSheetScreen;
let mockGlow;
let mockSheets = [];
const mockLaunch = jest.fn();
const mockStatus = jest.fn();
const mockHold = jest.fn();
const mockCreate = jest.fn();
let mockOb;
const mockState = {
  authentication: {signedIn: true, sessionEpoch: 1, activeAccount: {accountHash: 'new', testnetOverrides: {}}, accounts: []},
};

// The dev-build mainnet guard (devNetworkGuard.js) is tested on its own; these tests use mainnet profiles.
let mockBlockMainnet = false;
jest.mock('../../credentials/devNetworkGuard', () => ({...jest.requireActual('../../credentials/devNetworkGuard'), blocksMainnetInDev: () => mockBlockMainnet}));
jest.mock('react-redux', () => ({
  useSelector: fn => fn(mockState),
  useStore: () => ({getState: () => mockState}),
  useDispatch: () => () => {},
}));
// Reanimated at its boundary: an animation is a marker {animating: to} in the shared value until it
// ends; a style reads the values when it is read (as on the UI thread).
const mockCancel = jest.fn();
const mockSpring = jest.fn();
jest.mock('react-native-reanimated', () => {
  const {View} = require('react-native');
  return {
    __esModule: true,
    default: {View},
    Easing: {linear: 'linear', bezier: () => 'bezier'},
    cancelAnimation: (...a) => mockCancel(...a),
    useSharedValue: v => require('react').useRef({value: v}).current,
    useAnimatedStyle: fn => new Proxy({}, {get: (_, key) => fn()[key]}),
    withRepeat: v => v,
    withTiming: to => ({animating: to}),
    withSpring: to => {
      mockSpring(to);
      return {animating: to};
    },
    withDelay: (ms, animation) => animation,
  };
});
// The system Reduce Motion setting (the live hook of components/stackMotion.js reads it): its value
// and the listeners of its change.
let mockReduceMotion = true;
const mockMotionListeners = new Set();
jest.mock('../../components/StepScreen', () => ({
  __esModule: true,
  default: props => {
    mockStep = props;
    return null;
  },
  StepBlock: props => {
    mockBlock = props;
    return null;
  },
}));
jest.mock('react-native-safe-area-context', () => ({useSafeAreaInsets: () => ({top: 24, bottom: 24, left: 0, right: 0})}));
// The tall sheet on Home (mode sheet): its props, and its content rendered.
jest.mock('../../credentials/SheetScreen', () => props => {
  mockSheetScreen = props;
  return props.children ?? null;
});
jest.mock('../../components/OnboardingBackground', () => props => {
  mockGlow = props;
  return null;
});
jest.mock('../../components/Sheet', () => props => {
  mockSheets.push(props);
  return null;
});
jest.mock('../../components/StepIcons', () => () => null);
jest.mock('../../components/Icon', () => () => null);
jest.mock('../../components/ValuButton', () => ({__esModule: true, default: () => null, TextLink: () => null}));
jest.mock('../../components/Layout', () => ({FadeView: ({children}) => children ?? null, LogoTile: () => null, useBottomGap: () => 0, useColumnWidth: () => 300}));
jest.mock('../../components/useAfterDismiss', () => ({useAfterDismiss: () => ({after: (k, fn) => fn(), dismissed: () => {}})}));
jest.mock('../../components/useSecureScreen', () => ({afterSecureScreens: fn => fn()}));
jest.mock('../../accounts/accountActions', () => ({lockWallet: () => {}}));
jest.mock('../../state/redesignState', () => ({setHoldOnboarding: (...a) => mockHold(...a)}));
const mockFreeName = jest.fn();
const mockShownName = jest.fn();
jest.mock('../createWallet', () => ({createWallet: (...a) => mockCreate(...a), freeProfileName: (...a) => mockFreeName(...a), restoredShownName: (...a) => mockShownName(...a), oneCreationAtATime: task => task()}));
// A5 (Add profile, recover): the lookup of a profile that holds the wallet, at its storage boundary.
let mockStored = [];
let mockPublicIds = [];
const mockShowAlready = jest.fn();
const mockAdopt = jest.fn(async () => {});
jest.mock('../../../utils/asyncStore/authDataStorage', () => ({readStoredAccounts: async () => mockStored}));
jest.mock('../../accounts/walletIdentity', () => ({publicIdsForSecret: async () => mockPublicIds}));
jest.mock('../../state/backupState', () => ({adoptCloudBackupIds: (...a) => mockAdopt(...a)}));
jest.mock('../../accounts/AccountsContext', () => ({useAccounts: () => ({showAlreadyHave: (...a) => mockShowAlready(...a)})}));
jest.mock('../OnboardingContext', () => ({useOnboarding: () => mockOb}));
jest.mock('../../logic/biometry', () => ({biometryName: () => 'Face ID'}));
jest.mock('../../../utils/crypto/hash', () => ({hashAccountId: x => x}));
jest.mock('../../../utils/services/ValuProvider', () => ({
  getSumsubSdkToken: jest.fn(),
  checkAttestationStatus: (...a) => mockStatus(...a),
}));
let mockProof = {};
jest.mock('../../../utils/auth/authBox', () => ({requestAttestationData: async () => mockProof}));

// The NetInfo check of sumsubSdk.js (isPhoneOffline).
let mockPhoneOffline = false;
beforeEach(() => {
  mockPhoneOffline = false;
});
jest.mock('../../../utils/sumsub/sumsubSdk', () => ({
  SUMSUB_OUTCOME: {APPROVED: 'approved', PENDING: 'pending', REJECTED: 'rejected', INCOMPLETE: 'incomplete', ERROR: 'error'},
  isSumsubOffline: e => e?.offline === true,
  isPhoneOffline: async () => mockPhoneOffline,
  launchSumsubSdk: (...a) => mockLaunch(...a),
}));

// The chain search of a restored profile's Valu ID (state/valuIdSearch.js, tested on its own).
const mockStartSearch = jest.fn();
let mockSearchState = null;
jest.mock('../../state/valuIdSearch', () => ({
  startValuIdSearch: (...a) => mockStartSearch(...a),
  useValuIdSearchState: () => mockSearchState,
  valuIdSearchOf: () => null,
  SEARCH_LIMIT_MS: 20000,
  readySheetValuId: (search, valuId) => jest.requireActual('../../state/valuIdSearch').readySheetValuId(search, valuId),
}));

// The claim of the chosen Valu ID (state/valuIdClaim.js, tested on its own): its record is a
// fixture in storage (one Valu ID per app, Max 2026-12-19: the check needs a Valu ID).
const mockClaim = jest.fn();
// The claim's start as the rules see it (valuIdClaim.js useClaimStart): null unless a test makes
// mockClaim set it.
let mockClaimStart = null;
jest.mock('../../state/valuIdClaim', () => ({startValuIdClaim: (...a) => mockClaim(...a), claimStartOf: () => null, useClaimStart: () => mockClaimStart}));
const MAKING_ID = {fqn: 'bob_1234.valuid@', label: 'bob_1234', identityAddress: 'iBob', network: 'VRSC', status: 'registering', claimedAt: 1, sent: true};

import Creating from '../screens/Creating';
import VerifyIdentity from '../screens/VerifyIdentity';
import {resetIdentityCheckMemory} from '../../credentials/useIdentityCheck';
import {resetProfileLookCache} from '../../state/profileLook';

const sheet = testID => [...mockSheets].reverse().find(s => s.testID === testID);
// Listeners are kept: a test can emit the card's transitionEnd (the intro motion waits for it).
const navigationMock = () => {
  const listeners = new Map();
  return {
    ...navigationBase(),
    addListener: jest.fn((type, fn) => {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(fn);
      return () => listeners.get(type).delete(fn);
    }),
    emit: (type, data) => [...(listeners.get(type) ?? [])].forEach(fn => fn({data, preventDefault: () => {}})),
  };
};
const navigationBase = () => ({
  replace: jest.fn(),
  dispatch: jest.fn(),
  popTo: jest.fn(),
  popToTop: jest.fn(),
  getParent: () => ({popTo: jest.fn(), goBack: jest.fn()}),
  isFocused: () => true,
});

const later = () => mockStep.actions.props.children[1];
const primary = () => (Array.isArray(mockStep.actions.props.children) ? mockStep.actions.props.children[0] : mockStep.actions);

let tree;
async function openStep() {
  const navigation = navigationMock();
  await act(async () => {
    tree = create(<VerifyIdentity navigation={navigation} />);
  });
  return navigation;
}

beforeEach(async () => {
  jest.clearAllMocks();
  const {AccessibilityInfo} = require('react-native');
  mockReduceMotion = true;
  mockMotionListeners.clear();
  jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockImplementation(async () => mockReduceMotion);
  jest.spyOn(AccessibilityInfo, 'addEventListener').mockImplementation((name, fn) => {
    if (name === 'reduceMotionChanged') mockMotionListeners.add(fn);
    return {remove: () => mockMotionListeners.delete(fn)};
  });

  resetIdentityCheckMemory();
  // A new phone: no stored identity memory (the sign-in flag is stored per profile).
  await require('@react-native-async-storage/async-storage').clear();
  resetProfileLookCache();
  // The profile chose a Valu ID; it is being made.
  await require('@react-native-async-storage/async-storage').setItem('valu.redesign.valuid.new', JSON.stringify(MAKING_ID));
  mockProof = {};
  mockSheets = [];
  mockStep = null;
  mockBlock = null;
  mockSheetScreen = null;
  mockGlow = null;
  mockOb = {
    mode: 'onboarding',
    path: 'create',
    biometry: {biometry: true},
    creationStarted: {current: false},
    reset: jest.fn(),
    sheetReturn: {current: null},
    valuIdChoice: {label: 'bob_1234', name: 'bob'},
  };
  mockState.authentication.accounts = [];
  mockFreeName.mockResolvedValue('Profile 1');
  mockClaimStart = null;
  mockSearchState = null;
  mockState.authentication.activeAccount.accountHash = 'new';
  mockStored = [];
  mockPublicIds = [];
  mockStatus.mockResolvedValue({reply: {success: true, data: {status: undefined, review: null}}});
});

afterEach(() => {
  if (tree) act(() => tree.unmount());
  tree = null;
});

describe('Creating -> identity check', () => {
  it('moves to the check only after the wallet is saved and signed in; the hold stays on', async () => {
    let done;
    mockCreate.mockReturnValue(new Promise(resolve => (done = resolve)));
    const navigation = navigationMock();
    await act(async () => {
      tree = create(<Creating navigation={navigation} />);
    });
    expect(navigation.replace).not.toHaveBeenCalled();
    await act(async () => done('new'));
    expect(navigation.replace).toHaveBeenCalledWith('VerifyIdentity');
    expect(mockHold).toHaveBeenCalledWith(true);
    expect(mockHold).not.toHaveBeenCalledWith(false);
  });

  it('a failed creation never reaches the check', async () => {
    mockCreate.mockRejectedValue(new Error('failed'));
    const navigation = navigationMock();
    await act(async () => {
      tree = create(<Creating navigation={navigation} />);
    });
    expect(navigation.replace).not.toHaveBeenCalled();
  });

  it('names the profile itself: no name step, the name comes from freeProfileName ("Profile 1")', async () => {
    mockCreate.mockResolvedValue('new');
    const navigation = navigationMock();
    await act(async () => {
      tree = create(<Creating navigation={navigation} />);
    });
    expect(mockCreate).toHaveBeenCalledTimes(1);
    expect(mockCreate.mock.calls[0][0].profileName).toBe('Profile 1');
    expect(navigation.replace).toHaveBeenCalledWith('VerifyIdentity');
  });

  it('a cloud restore: the backup name (made unique) goes to createWallet as the shown name; the key stays "Profile 1"', async () => {
    mockOb = {...mockOb, path: 'import', secret: 'test secret', cloudName: 'Savings'};
    mockShownName.mockResolvedValue('Savings 2');
    mockCreate.mockResolvedValue('new');
    const navigation = navigationMock();
    await act(async () => {
      tree = create(<Creating navigation={navigation} />);
    });
    expect(mockShownName).toHaveBeenCalledWith('Savings');
    expect(mockCreate.mock.calls[0][0]).toMatchObject({profileName: 'Profile 1', shownName: 'Savings 2'});
  });

  it('a recovered profile (any way): the Valu ID search starts once it exists and is open; a new profile: no search', async () => {
    mockCreate.mockResolvedValue('Profile 1');
    // hashAccountId is the identity here: the new profile's hash is its name.
    mockState.authentication.activeAccount.accountHash = 'Profile 1';
    for (const [ob, searched] of [
      [{path: 'import', secret: 's', cloudBackupId: 'file'}, true],
      [{path: 'import', secret: 's'}, true],
      [{path: 'create'}, false],
    ]) {
      mockStartSearch.mockClear();
      mockOb = {...mockOb, ...ob, creationStarted: {current: false}};
      const navigation = navigationMock();
      await act(async () => {
        tree = create(<Creating navigation={navigation} />);
      });
      expect(mockStartSearch).toHaveBeenCalledTimes(searched ? 1 : 0);
      if (searched) expect(mockStartSearch).toHaveBeenCalledWith({getState: expect.any(Function)});
      act(() => tree.unmount());
    }
    // Another profile open after the creation: no search for it.
    mockStartSearch.mockClear();
    mockState.authentication.activeAccount.accountHash = 'other';
    mockOb = {...mockOb, path: 'import', secret: 's', creationStarted: {current: false}};
    await act(async () => {
      tree = create(<Creating navigation={navigationMock()} />);
    });
    expect(mockStartSearch).not.toHaveBeenCalled();
  });

  it('no name in the backup, or another way to recover: no shown name (the auto name shows)', async () => {
    mockCreate.mockResolvedValue('new');
    for (const ob of [{path: 'import', secret: 's', cloudName: null}, {path: 'create'}]) {
      mockCreate.mockClear();
      mockOb = {...mockOb, ...ob, creationStarted: {current: false}};
      const navigation = navigationMock();
      await act(async () => {
        tree = create(<Creating navigation={navigation} />);
      });
      expect(mockCreate.mock.calls[0][0].shownName).toBeNull();
      act(() => tree.unmount());
    }
    expect(mockShownName).not.toHaveBeenCalled();
  });

  it('a name another creation took first: the next free name is picked and the creation goes on (no name step)', async () => {
    mockFreeName.mockResolvedValueOnce('Profile 1').mockResolvedValueOnce('Profile 2');
    mockCreate
      .mockRejectedValueOnce(Object.assign(new Error('taken'), {code: 'DUPLICATE_ACCOUNT'}))
      .mockResolvedValueOnce('new');
    const navigation = navigationMock();
    await act(async () => {
      tree = create(<Creating navigation={navigation} />);
    });
    expect(mockCreate.mock.calls.map(c => c[0].profileName)).toEqual(['Profile 1', 'Profile 2']);
    expect(navigation.popTo).not.toHaveBeenCalled();
    expect(navigation.replace).toHaveBeenCalledWith('VerifyIdentity');
  });

  it('a name taken on every try: stops after three and shows "Profile not created"', async () => {
    mockCreate.mockRejectedValue(Object.assign(new Error('taken'), {code: 'DUPLICATE_ACCOUNT'}));
    const navigation = navigationMock();
    await act(async () => {
      tree = create(<Creating navigation={navigation} />);
    });
    expect(mockCreate).toHaveBeenCalledTimes(3);
    expect(navigation.replace).not.toHaveBeenCalled();
    expect(tree.root.findAllByProps({children: 'Profile not created'}).length).toBeGreaterThan(0);
  });

  it('Add profile, recover: a profile on the phone holds this wallet: it opens instead, nothing is made (A5)', async () => {
    mockOb = {...mockOb, mode: 'add', path: 'import', secret: 'test secret', cloudBackupId: 'file-A', cloudWalletId: 'w'};
    mockPublicIds = ['pub-1'];
    mockStored = [{id: 'Main', accountHash: 'held', publicId: 'pub-1'}];
    const navigation = navigationMock();
    const parent = {popTo: jest.fn(), goBack: jest.fn()};
    navigation.getParent = () => parent;
    await act(async () => {
      tree = create(<Creating navigation={navigation} />);
    });
    expect(mockCreate).not.toHaveBeenCalled();
    expect(mockFreeName).not.toHaveBeenCalled();
    expect(mockAdopt).toHaveBeenCalledWith('held', {cloudBackupId: 'file-A', cloudWalletId: 'w'});
    expect(mockOb.reset).toHaveBeenCalled();
    expect(parent.goBack).toHaveBeenCalled();
    expect(mockShowAlready).toHaveBeenCalledWith(mockStored[0]);
  });

  it('Add account has no check step: it goes to Home', async () => {
    mockOb.mode = 'add';
    mockCreate.mockResolvedValue('new');
    const navigation = navigationMock();
    const parent = {popTo: jest.fn(), goBack: jest.fn()};
    navigation.getParent = () => parent;
    await act(async () => {
      tree = create(<Creating navigation={navigation} />);
    });
    expect(navigation.replace).not.toHaveBeenCalled();
    expect(parent.popTo).toHaveBeenCalledWith('RedesignTabs', {screen: 'Home'});
  });
});

describe('Verify your identity step', () => {
  it('S0: the intro, Verify now and Do it later; Do it later goes on to Customize your profile ("I\'m new to Valu")', async () => {
    const navigation = await openStep();
    // The intro has no step rows (design "A Fan").
    expect(mockStep.title).toBe('Get your HumanPass');
    expect(mockStep.body).toBe('Check your ID once. Then prove you are a real person without showing it. It is free.');
    // No step list on onboarding steps (Max 2026-12-16).
    expect(mockStep.done).toBeUndefined();
    expect(mockStep.next).toBeUndefined();
    // A short phone: the buttons are a pinned bottom group, never below the screen edge.
    expect(mockStep.pinActions).toBe(true);
    expect(primary().props.label).toBe('Verify now');
    expect(later().props.label).toBe('Do it later');
    await act(async () => later().props.onPress());
    // The wallet is made: the next step replaces this one (no way back), and onboarding goes on.
    expect(navigation.replace).toHaveBeenCalledWith('CustomizeProfile');
    expect(sheet('ready-sheet').visible).toBe(false);
    expect(mockHold).not.toHaveBeenCalled();
    expect(mockLaunch).not.toHaveBeenCalled();
  });

  // Max, 2026-12-18: on Home the intro is a tall sheet (was a full-screen page, mode "home").
  it('Home sheet: the same intro in the tall sheet (no title shown, the onboarding glow behind it); Do it later, the X and Back close it once', async () => {
    mockOb = null;
    const navigation = navigationMock();
    navigation.goBack = jest.fn();
    await act(async () => {
      tree = create(<VerifyIdentity navigation={navigation} mode="sheet" />);
    });
    // Not the onboarding step: the sheet form of the Valu ID sheet.
    expect(mockStep).toBeNull();
    expect(mockSheetScreen).toMatchObject({title: 'Identity check', iosTitle: false, androidTitle: false, fill: true});
    // The same block and buttons as the step.
    expect(mockBlock.title).toBe('Get your HumanPass');
    expect(mockBlock.body).toBe('Check your ID once. Then prove you are a real person without showing it. It is free.');
    const [verify, doLater] = mockSheetScreen.footer.props.children.props.children;
    expect(verify.props.label).toBe('Verify now');
    expect(doLater.props.label).toBe('Do it later');
    // The glow: the one onboarding background, with the scene of this step in onboarding.
    const {SCENES} = require('../../components/gradientMorph');
    act(() => {
      create(mockSheetScreen.background);
    });
    expect(mockGlow.scene.value).toBe(SCENES.icon);
    // The hexagon is drawn inside the glow, so it leaves no grey cloud past the glow's soft edge.
    expect(mockGlow.hexInGlow).toBe(true);
    // Do it later closes the sheet (Home); a second tap while it leaves does nothing.
    await act(async () => doLater.props.onPress());
    await act(async () => mockSheetScreen.onClose());
    expect(navigation.goBack).toHaveBeenCalledTimes(1);
    expect(navigation.replace).not.toHaveBeenCalled();
    expect(mockHold).not.toHaveBeenCalled();
    // A drag down or Back is not blocked (the onboarding mode blocks it).
    const prevent = jest.fn();
    const listener = navigation.addListener.mock.calls.find(c => c[0] === 'beforeRemove')[1];
    listener({preventDefault: prevent});
    expect(prevent).not.toHaveBeenCalled();
  });

  it('recover: Do it later ends onboarding through the ready sheet, as before', async () => {
    mockOb.path = 'import';
    const navigation = await openStep();
    await act(async () => later().props.onPress());
    expect(navigation.replace).not.toHaveBeenCalled();
    expect(sheet('ready-sheet').visible).toBe(true);
    expect(mockHold).not.toHaveBeenCalled();
    await act(async () => sheet('ready-sheet').buttons[0].onPress());
    expect(mockHold).toHaveBeenCalledWith(false);
  });

  it('recover: the ready sheet shows "Your Valu ID" and the ID only when the search has already found exactly one', async () => {
    mockOb.path = 'import';
    // Found by the search, not stored yet.
    await require('@react-native-async-storage/async-storage').removeItem('valu.redesign.valuid.new');
    mockSearchState = {status: 'one', ids: [{fqn: 'bob_4821.valuid@'}]};
    await openStep();
    await act(async () => later().props.onPress());
    const ready = sheet('ready-sheet');
    expect(ready).toMatchObject({visible: true, title: 'Your profile is ready', body: 'You can now receive and send funds.'});
    expect(ready.children.props.accessibilityLabel).toBe('Your Valu ID, bob_4821.valuid@');
    expect(ready.buttons.map(b => b.label)).toEqual(['Go to Home']);
  });

  it.each([
    ['searching', {status: 'searching', ids: []}],
    ['several', {status: 'several', ids: [{fqn: 'a_1.valuid@'}, {fqn: 'b_2.valuid@'}]}],
    ['none', {status: 'none', ids: []}],
    ['unknown', {status: 'unknown', ids: []}],
    ['no search', null],
  ])('recover: the ready sheet is as before while the search is %s (it never waits for it)', async (_, search) => {
    mockOb.path = 'import';
    mockSearchState = search;
    await openStep();
    await act(async () => later().props.onPress());
    expect(sheet('ready-sheet').visible).toBe(true);
    expect(sheet('ready-sheet').children).toBeNull();
  });

  it('Do it later while the token loads: the SDK screens do not open', async () => {
    const navigation = await openStep();
    let shouldLaunch;
    let finish;
    mockLaunch.mockImplementation((get, payload, options) => {
      shouldLaunch = options.shouldLaunch;
      return new Promise(resolve => (finish = resolve));
    });
    // Verify now reads the status first (no check on the server), then asks for the token.
    await act(async () => {
      primary().props.onPress();
    });
    expect(shouldLaunch()).toBe(true);
    await act(async () => later().props.onPress());
    expect(shouldLaunch()).toBe(false);
    await act(async () => finish({outcome: 'incomplete'}));
    expect(navigation.replace).toHaveBeenCalledWith('CustomizeProfile');
  });

  it('Do it later while the token loads: a failed token opens no sheet, a late token records nothing', async () => {
    const navigation = await openStep();
    let fail;
    mockLaunch.mockImplementationOnce(() => new Promise((resolve, reject) => (fail = reject)));
    await act(async () => {
      primary().props.onPress();
    });
    await act(async () => later().props.onPress());
    await act(async () => fail(new Error('Payment not received')));
    expect(sheet('identity-error-sheet').visible).toBe(false);
    expect(navigation.replace).toHaveBeenCalledWith('CustomizeProfile');
    // The token came after "Do it later": launchSumsubSdk skips the SDK and says incomplete.
    let done;
    mockLaunch.mockImplementationOnce(() => new Promise(resolve => (done = resolve)));
    await act(async () => {
      primary().props.onPress();
    });
    await act(async () => done({outcome: 'incomplete'}));
    expect(mockStep.body).toBe('Check your ID once. Then prove you are a real person without showing it. It is free.');
  });

  // Replaces "Verify waits for the first status read": the first read is local now (Max: sign in
  // to Valu only when needed), so the step opens ready, with no Valu request.
  it('S0 is local: no Valu request on open; Verify now records the profile, and the read after the SDK goes to Valu', async () => {
    const {readIdentityStarted} = require('../../state/identityState');
    await openStep();
    expect(mockStatus).not.toHaveBeenCalled();
    expect(primary().props.loading).toBe(false);
    expect(await readIdentityStarted('new')).toBe(false);
    mockLaunch.mockResolvedValue({outcome: 'incomplete', status: 'Incomplete'});
    await act(async () => primary().props.onPress());
    expect(await readIdentityStarted('new')).toBe(true);
    // The read before the SDK (a check started elsewhere would show instead) and the one after it.
    expect(mockStatus).toHaveBeenCalledTimes(2);
  });

  it('a dev build on a mainnet profile: Verify now opens no Sumsub screens and says to use a testnet profile', async () => {
    mockBlockMainnet = true;
    try {
      await openStep();
      await act(async () => primary().props.onPress());
      expect(mockLaunch).not.toHaveBeenCalled();
      expect(mockSheets.some(p => p.visible && p.title === 'Testnet only in this build')).toBe(true);
      // Nothing signed on mainnet: no status read and the check is not marked started (Codex review).
      expect(mockStatus).not.toHaveBeenCalled();
      expect(await require('../../state/identityState').readIdentityStarted('new')).toBe(false);
    } finally {
      mockBlockMainnet = false;
    }
  });

  it('Android back does nothing on the step (it is the only route; the wallet is made)', async () => {
    const {BackHandler} = require('react-native');
    const handlers = [];
    const spy = jest.spyOn(BackHandler, 'addEventListener').mockImplementation((name, fn) => {
      handlers.push(fn);
      return {remove: () => {}};
    });
    await openStep();
    expect(handlers.length).toBeGreaterThan(0);
    expect(handlers.every(fn => fn() === true)).toBe(true);
    expect(mockHold).not.toHaveBeenCalled();
    spy.mockRestore();
  });

  it('S2: submitted, the step says so and goes on at once (no wait for the review)', async () => {
    const navigation = await openStep();
    mockLaunch.mockResolvedValue({outcome: 'pending', status: 'Pending'});
    await act(async () => primary().props.onPress());
    expect(mockStep.body).toBe('We are checking your ID. This takes a few minutes. You can go on.');
    expect(primary().props.label).toBe('Continue');
    const reads = mockStatus.mock.calls.length;
    await act(async () => primary().props.onPress());
    expect(navigation.replace).toHaveBeenCalledWith('CustomizeProfile');
    // No polling: no read after the one when the SDK closed.
    await act(async () => new Promise(r => setTimeout(r, 50)));
    expect(mockStatus.mock.calls.length).toBe(reads);
  });

  it('S1 and S4: Continue check / Try again, always with Do it later', async () => {
    await openStep();
    mockLaunch.mockResolvedValue({outcome: 'incomplete', status: 'Incomplete'});
    await act(async () => primary().props.onPress());
    expect(mockStep.body).toBe('You did not finish the check. You can go on and finish it later.');
    expect(primary().props.label).toBe('Continue check');
    expect(later().props.label).toBe('Do it later');
    mockLaunch.mockResolvedValue({outcome: 'rejected', status: 'TemporarilyDeclined'});
    await act(async () => primary().props.onPress());
    expect(primary().props.label).toBe('Try again');
    expect(later().props.label).toBe('Do it later');
  });

  it('S10: the check could not start: the error sheet, and the step can still go on', async () => {
    const navigation = await openStep();
    mockLaunch.mockRejectedValue(new Error('Payment not received'));
    await act(async () => primary().props.onPress());
    const error = sheet('identity-error-sheet');
    expect(error.visible).toBe(true);
    expect(error.title).toBe('The identity check could not start');
    // One white Try again; the handle (onClose) closes it.
    expect(error.buttons.map(b => b.label)).toEqual(['Try again']);
    await act(async () => error.onClose());
    expect(sheet('identity-error-sheet').visible).toBe(false);
    await act(async () => later().props.onPress());
    expect(navigation.replace).toHaveBeenCalledWith('CustomizeProfile');
  });

  // Changed with the sign-in gate: an imported wallet is not read from Valu on open any more (a
  // check on the server shows once the user presses Verify now; the SDK resumes it). The proof in
  // the wallet is local and still counts.
  it('an imported wallet: S0 with no Valu request; with the proof in the wallet the step says verified and goes on', async () => {
    mockOb.path = 'import';
    mockStatus.mockResolvedValue({
      reply: {success: true, data: {status: 'VALU_POL_READY', review: {reviewStatus: 'completed', reviewAnswer: 'GREEN'}, identity: {linked: true}}},
    });
    await openStep();
    expect(mockStatus).not.toHaveBeenCalled();
    expect(primary().props.label).toBe('Verify now');
    act(() => tree.unmount());

    mockProof = {a: {name: 'Valu Proof of Personhood'}};
    await openStep();
    expect(mockStep.body).toBe('Your identity is verified.');
    expect(primary().props.label).toBe('Continue');
    expect(mockStatus).not.toHaveBeenCalled();
  });
});

// Review 2026-12-15: the live system setting (useReduceMotion), not only the value at launch.
// One identity check per app, none without a Valu ID (Max, 2026-12-19; state/oneIdPerApp.js).
describe('the identity check step and the rules of one Valu ID per app', () => {
  const storage = () => require('@react-native-async-storage/async-storage');

  it('Rule 1: Skip of "Choose your Valu ID": Creating goes on to Customize your profile, no identity check step', async () => {
    mockOb = {...mockOb, valuIdChoice: null};
    mockCreate.mockResolvedValue('new');
    const navigation = navigationMock();
    await act(async () => {
      tree = create(<Creating navigation={navigation} />);
    });
    expect(navigation.replace).toHaveBeenCalledWith('CustomizeProfile');
    expect(navigation.replace).not.toHaveBeenCalledWith('VerifyIdentity');
  });

  // Review 2026-12-19: the fixture's stored ID could hide a Creating that starts no claim. Here
  // nothing is stored: only the claim Creating starts gives the profile its Valu ID, so the step
  // offers Verify now; without the claim start it would go on by itself (Rule 1).
  it('Rule 1: the chosen Valu ID counts from the claim Creating starts (no record stored yet): Verify now', async () => {
    await storage().removeItem('valu.redesign.valuid.new');
    mockClaim.mockImplementation(label => {
      mockClaimStart = {fqn: `${label}.valuid@`, label, identityAddress: 'iBob', network: 'VRSC', status: 'claiming', claimedAt: 1};
    });
    mockCreate.mockResolvedValue('new');
    const creating = navigationMock();
    await act(async () => {
      tree = create(<Creating navigation={creating} />);
    });
    expect(mockClaim).toHaveBeenCalledWith('bob_1234', expect.anything());
    expect(creating.replace).toHaveBeenCalledWith('VerifyIdentity');
    act(() => tree.unmount());
    const navigation = await openStep();
    expect(navigation.replace).not.toHaveBeenCalled();
    expect(primary().props.label).toBe('Verify now');
    expect(primary().props.loading).toBe(false);
    expect(sheet('ready-sheet').visible).toBe(false);
  });

  it('Rule 1: a recovered profile waits for its search (Verify now busy); none found: the step goes on by itself to the ready sheet', async () => {
    mockOb.path = 'import';
    await storage().removeItem('valu.redesign.valuid.new');
    mockSearchState = {status: 'searching', ids: []};
    await openStep();
    expect(primary().props.loading).toBe(true);
    expect(sheet('ready-sheet').visible).toBe(false);
    mockSearchState = {status: 'none', ids: []};
    await act(async () => tree.update(<VerifyIdentity navigation={navigationMock()} />));
    expect(sheet('ready-sheet').visible).toBe(true);
    expect(mockLaunch).not.toHaveBeenCalled();
  });

  it('Rule 1: a recovered profile whose search found its ID: Verify now as before', async () => {
    mockOb.path = 'import';
    await storage().removeItem('valu.redesign.valuid.new');
    mockSearchState = {status: 'one', ids: [{fqn: 'bob_4821.valuid@'}]};
    await openStep();
    expect(primary().props.label).toBe('Verify now');
    expect(primary().props.loading).toBe(false);
    expect(sheet('ready-sheet').visible).toBe(false);
  });

  it('Rule 2: another profile of the same network pressed Verify now: no check here, the step goes on; another network does not count', async () => {
    await storage().setItem('valu.redesign.identity.first', JSON.stringify({started: true}));
    mockState.authentication.accounts = [{accountHash: 'first', testnetOverrides: {VRSC: 'VRSCTEST'}}, {accountHash: 'new', testnetOverrides: {}}];
    let navigation = await openStep();
    expect(navigation.replace).not.toHaveBeenCalled();
    expect(primary().props.label).toBe('Verify now');
    act(() => tree.unmount());

    mockState.authentication.accounts = [{accountHash: 'first', testnetOverrides: {}}, {accountHash: 'new', testnetOverrides: {}}];
    navigation = await openStep();
    expect(navigation.replace).toHaveBeenCalledWith('CustomizeProfile');
    expect(mockLaunch).not.toHaveBeenCalled();
  });
});

describe('the fan motion of the intro and Reduce Motion', () => {
  // The props of the pass-card graphic in the step's icon (StepScreen draws nothing here).
  const fan = () => mockStep.icon.props.children.props;
  const style = kind => fan().cardStyle(kind);
  const atEnd = kind => {
    const {FAN_CARDS} = jest.requireActual('../../credentials/PassFan');
    const {transform} = style(kind);
    const [x, y, turn] = transform;
    if (kind === 'humanPass') {
      expect(transform[0].scale).toBeCloseTo(1);
      return;
    }
    expect(x.translateX).toBeCloseTo(0);
    expect(y.translateY).toBeCloseTo(0);
    expect(turn.rotate).toBe(`${FAN_CARDS[kind].rotate}deg`);
  };
  const setReduceMotion = async on => {
    mockReduceMotion = on;
    await act(async () => mockMotionListeners.forEach(fn => fn(on)));
  };

  it('plays the fan out once the screen has ended its transition in; Reduce Motion turned on then puts every card at its end at once', async () => {
    mockReduceMotion = false;
    const navigation = await openStep();
    expect(fan().CardView).toBeTruthy();
    // Device round 2026-12-15: the motion ended before the screen could be seen. It waits for the
    // card's opening transitionEnd.
    expect(mockSpring).not.toHaveBeenCalled();
    await act(async () => navigation.emit('transitionEnd', {closing: false}));
    // The motion runs: each card is on its way.
    expect(mockSpring).toHaveBeenCalledTimes(3);

    await setReduceMotion(true);
    expect(mockCancel).toHaveBeenCalledTimes(3);
    ['left', 'right', 'humanPass'].forEach(atEnd);

    // Turned off again: the motion does not play again.
    mockSpring.mockClear();
    await setReduceMotion(false);
    expect(mockSpring).not.toHaveBeenCalled();
    ['left', 'right', 'humanPass'].forEach(atEnd);
  });

  it('with Reduce Motion on at open: the end state once the setting is read', async () => {
    mockReduceMotion = true;
    await openStep();
    ['left', 'right', 'humanPass'].forEach(atEnd);
    // Nothing moves after that.
    mockSpring.mockClear();
    await act(async () => {});
    expect(mockSpring).not.toHaveBeenCalled();
    ['left', 'right', 'humanPass'].forEach(atEnd);
  });
});
