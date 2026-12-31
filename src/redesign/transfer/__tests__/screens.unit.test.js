// The pages of Send and Convert on the small chain: what a press does, what a result shows, and that one press
// gives at most one payment.
jest.mock('../../../utils/vrpc/vrpcInterface', () => require('../engine/testKit').mockVrpc);
jest.mock('../../../store', () => require('../engine/testKit').mockStoreModule);
jest.mock('../../../utils/auth/authBox', () => require('../engine/testKit').mockAuthBox);
jest.mock('../../../utils/api/routers/getConversionPaths', () => ({getConversionPaths: jest.fn(async () => require('../engine/testKit').PATHS)}));
jest.mock('@react-native-community/netinfo', () => ({__esModule: true, default: {fetch: jest.fn(async () => ({isConnected: true})), addEventListener: () => () => {}}}));
jest.mock('../engine/convertedCoin', () => ({addConvertedCoin: jest.fn(), completeConvertedCoins: jest.fn(), addWalletCoin: jest.fn()}));
jest.mock('@react-navigation/native-stack', () => ({createNativeStackNavigator: () => require('../screenKit').mockStack()}));
jest.mock('@react-navigation/stack', () => ({...jest.requireActual('@react-navigation/stack'), createStackNavigator: () => require('../screenKit').mockStack()}));
jest.mock('@react-navigation/native', () => ({
  ...jest.requireActual('@react-navigation/native'),
  useIsFocused: () => true,
  usePreventRemove: stop => {
    require('../screenKit').nav.removeStopped = stop;
  },
}));
jest.mock('../../components/Layout', () => {
  const {Pressable, Text} = require('react-native');
  return {
    ErrorText: ({children}) => (children ? <Text>{children}</Text> : null),
    useRevealOnFocus: () => () => {},
    TopIconButton: ({onPress, testID, label, children}) => (
      <Pressable onPress={onPress} testID={testID} accessibilityLabel={label}>
        {children}
      </Pressable>
    ),
    BACK_LEFT_ANDROID: 20, BACK_SIZE: 44, useTopBarTop: () => 62, BackButton: ({onPress, testID, label}) => <Pressable onPress={onPress} testID={testID} accessibilityLabel={label} />};
});
jest.mock('react-native-svg', () => {
  const {View} = require('react-native');
  const Stub = ({children}) => <View>{children}</View>;
  return {__esModule: true, default: Stub, SvgXml: ({xml, width, height}) => <View testID="svg" xml={xml} style={{width, height}} />, Svg: Stub, Defs: Stub, LinearGradient: Stub, Rect: Stub, Stop: Stub, Path: Stub, Circle: Stub, G: Stub, ClipPath: Stub};
});
jest.mock('react-native-reanimated', () => ({__esModule: true, default: {View: require('react-native').View}}));
jest.mock('../../accounts/AccountUi', () => ({GradientOutline: () => null}));
jest.mock('../../components/GlassSurface', () => ({__esModule: true, default: require('react-native').View, GLASS_SUPPORTED: false}));
jest.mock('react-native-safe-area-context', () => ({...jest.requireActual('react-native-safe-area-context'), useSafeAreaInsets: () => ({top: 54, bottom: 34, left: 0, right: 0})}));
jest.mock('../../components/Sheet', () => {
  const {Pressable, View} = require('react-native');
  const ReactLib = require('react');
  // A sheet that leaves reports it, as the system sheet does.
  const SheetFrame = ({visible, children, testID, onDismiss}) => {
    const was = ReactLib.useRef(visible);
    ReactLib.useEffect(() => {
      if (was.current && !visible) onDismiss?.();
      was.current = visible;
    }, [visible, onDismiss]);
    return visible ? <View testID={testID}>{children}</View> : null;
  };
  const Pass = ({children}) => <View>{children}</View>;
  // A question with its buttons (the password).
  const Question = ({visible, children, testID, buttons = []}) =>
    visible ? (
      <View testID={testID}>
        {children}
        {buttons.map(b => (
          <Pressable key={b.label} testID={b.testID} onPress={b.disabled ? undefined : b.onPress} />
        ))}
      </View>
    ) : null;
  return {__esModule: true, default: Question, SheetFrame, SheetDragArea: Pass, SheetScroll: Pass, BackdropSourceContext: ReactLib.createContext(null)};
});
const mockConfirm = jest.fn();
let mockPassword = false;
jest.mock('../../components/useConfirmUser', () => {
  const {useConfirmUser} = jest.requireActual('../../components/useConfirmUser');
  return {
    useConfirmUser: options => {
      const real = useConfirmUser(options);
      return mockPassword ? real : {confirm: mockConfirm, element: null, gone: async () => {}};
    },
  };
});
// The bridge send of a token, in place of the one of the small chain, when a test sets it.
const mockBridge = {send: null};
jest.mock('../../../utils/api/routers/send', () => {
  const real = jest.requireActual('../../../utils/api/routers/send');
  return {...real, send: (...a) => (mockBridge.send ? mockBridge.send(a[a.length - 1]) : real.send(...a))};
});
jest.mock('../../../utils/api/routers/sendConvertOrCrossChain', () => {
  const real = jest.requireActual('../../../utils/api/routers/sendConvertOrCrossChain');
  return {...real, sendConvertOrCrossChain: (...a) => (mockBridge.send ? mockBridge.send(a[a.length - 1]) : real.sendConvertOrCrossChain(...a))};
});
// A fee that the user chooses (Bitcoin), on the small chain, when a test sets its rates.
const mockRates = {now: null};
jest.mock('../engine/fees', () => {
  const real = jest.requireActual('../engine/fees');
  return {
    ...real,
    chosenFeeKind: a => (mockRates.now && a.source ? 'btc' : real.chosenFeeKind(a)),
    loadFeeQuote: async a => (mockRates.now ? {kind: 'btc', tiers: mockRates.now.map(feePerByte => ({feePerByte})), automatic: null} : real.loadFeeQuote(a)),
  };
});
// Other values on Review, when a test sets them (only to look at: such a review cannot be sent).
const mockShown = {patch: null};
jest.mock('../engine/review', () => {
  const real = jest.requireActual('../engine/review');
  return {
    ...real,
    prepareReview: async (...a) => {
      const result = await real.prepareReview(...a);
      return mockShown.patch && result.review ? {review: {...result.review, ...mockShown.patch}} : result;
    },
  };
});
jest.mock('../../components/safeCamera', () => ({
  CameraScope: ({scan, children}) => {
    require('../screenKit').nav.scan = value => scan.onCodeScanned([{value}]);
    return children({device: {}, hasPermission: true, scanner: {}});
  },
  SafeCamera: () => null,
  cameraPermissionStatus: () => 'granted',
}));
jest.mock('../../../utils/CoinData/Graphics', () => ({getSimpleLogo: () => ({Logo: null})}));
// What the phone's biometry is now.
let mockPhone;
jest.mock('../../../utils/keychain/keychain', () => ({...jest.requireActual('../../../utils/keychain/keychain'), getSupportedBiometryType: async () => mockPhone}));

import AsyncStorage from '@react-native-async-storage/async-storage';
import NetInfo from '@react-native-community/netinfo';
import {writeRequest} from 'verus-pay-utils';
import {toIAddress} from 'verus-typescript-primitives';
import {coinsList} from '../../../utils/CoinData/CoinsList';
import {ALICE, BASKET, chain, CHANNEL, define, definitionOf, getState, give, giveCard, MINE, mockVrpc, OTHER, paidBy, patchAuth, PATHS, patchState, PRIVATE, PRIVATE_SHOP, resetChain, SHOP, spendUnconfirmed, SYSTEM, tellStore, TOKEN} from '../engine/testKit';
import {getConversionPaths} from '../../../utils/api/routers/getConversionPaths';
import {clearSubmission, MODE} from '../engine';
import {getDone, publishDone} from '../done';
import {sheetIsHeld} from '../../requests/oneSheet';
import {nav, open, settle} from '../screenKit';

const RN = require('react-native');

let ui;
// The pages load here: on a busy machine that alone can take longer than one test may.
beforeAll(() => {
  require('../TransferSheet');
}, 60000);
beforeEach(async () => {
  jest.useFakeTimers();
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  jest.spyOn(RN, 'useWindowDimensions').mockReturnValue({width: 393, height: 852, scale: 3, fontScale: 1});
  mockBridge.send = null;
  mockRates.now = null;
  mockShown.patch = null;
  mockPhone = {biometry: false};
  getConversionPaths.mockImplementation(async () => PATHS);
  mockConfirm.mockReset().mockResolvedValue({status: 'confirmed', reason: null});
  NetInfo.fetch.mockResolvedValue({isConnected: true});
  resetChain({native: 10e8, token: 5e8});
  await AsyncStorage.clear();
  clearSubmission();
  publishDone(null);
});
afterEach(() => {
  ui?.close();
  ui = null;
  jest.useRealTimers();
  jest.restoreAllMocks();
});

// A busy machine: one test over the limit would take its tree away from the tests after it.
jest.setTimeout(20000);

const toReview = async (amount = '2', to = SHOP) => {
  ui = await open({mode: MODE.SEND, coinId: 'VRSCTEST'});
  await ui.type('transfer-to', to);
  await ui.press('transfer-continue');
  await ui.keys(amount);
  await ui.press('transfer-amount-continue');
  await settle(500);
};

describe('Send', () => {
  it('goes from the recipient to the amount to Review, and signs what Review shows', async () => {
    await toReview();
    expect(nav.current).toBe('TransferReview');
    expect(ui.text()).toContain('You send | 2 VRSCTEST');
    expect(ui.text('transfer-review-to')).toBe(SHOP);
    expect(ui.text()).toContain('0.0001 VRSCTEST');
    await ui.press('transfer-confirm');
    expect(chain.offered).toHaveLength(1);
    expect(paidBy(chain.offered[0])[SHOP]).toEqual({[SYSTEM]: 2e8});
    expect(getDone()).toMatchObject({kind: 'sent', review: {pay: {amount: '2'}, to: {address: SHOP}}});
    expect(nav.closed).toBe(1);
  });

  it('a profile that the phone lock opens shows the face on the last button when the phone has Face ID', async () => {
    const account = {...getState().authentication.activeAccount, deviceLock: true, biometry: false};
    patchAuth({activeAccount: account, accounts: [account]});
    mockPhone = {display_name: 'Face ID', biometry: true};
    await toReview();
    const button = ui.tree.root.findAll(n => n.props.testID === 'transfer-confirm' && typeof n.type === 'string')[0];
    const pictures = button.findAll(n => n.props.testID === 'svg' && typeof n.type === 'string');
    expect(pictures.map(p => p.props.xml)).toEqual([expect.stringContaining('M9 9.5V10.5')]);
    expect(ui.props('transfer-confirm').accessibilityLabel).toBe('Send');
  });

  it('two fast presses give one confirmation and one payment, and nothing leaves the page while it runs', async () => {
    await toReview();
    let answer;
    mockConfirm.mockImplementation(() => new Promise(resolve => (answer = resolve)));
    const button = ui.tree.root.findAll(n => n.props.testID === 'transfer-confirm' && typeof n.props.onPress === 'function')[0];
    await RNact(() => {
      button.props.onPress();
      button.props.onPress();
    });
    await settle(50);
    expect(nav.removeStopped).toBe(true);
    // Also no request link over it.
    expect(sheetIsHeld()).toBe(true);
    expect(ui.has('transfer-review-back')).toBe(false);
    expect(mockConfirm).toHaveBeenCalledTimes(1);
    await RNact(() => answer({status: 'confirmed', reason: null}));
    await settle(50);
    expect(chain.offered).toHaveLength(1);
    expect(nav.removeStopped).toBe(false);
    expect(sheetIsHeld()).toBe(false);
  });

  it('a closed Face ID or password sends nothing and keeps the page', async () => {
    await toReview();
    mockConfirm.mockResolvedValue({status: 'cancelled', reason: null});
    await ui.press('transfer-confirm');
    expect(chain.offered).toHaveLength(0);
    expect(nav.current).toBe('TransferReview');
    expect(ui.off('transfer-confirm')).toBe(false);
    mockConfirm.mockResolvedValue({status: 'failed', reason: 'lockout'});
    await ui.press('transfer-confirm');
    expect(ui.text('transfer-note')).toContain('passcode');
    expect(chain.offered).toHaveLength(0);
  });

  it('with no Face ID or fingerprint the Valu password signs, and a wrong one does not', async () => {
    mockPassword = true;
    try {
      await toReview();
      await ui.press('transfer-confirm');
      expect(ui.has('confirm-user-sheet')).toBe(true);
      expect(chain.offered).toHaveLength(0);
      // The sheet is glass: the button under it is not drawn, and takes no second press.
      const drawn = () => RN.StyleSheet.flatten(ui.props('transfer-confirm').style).opacity ?? 1;
      expect([drawn(), ui.off('transfer-confirm')]).toEqual([0, true]);
      await ui.press('confirm-user-cancel');
      expect([drawn(), ui.off('transfer-confirm')]).toEqual([1, false]);
      await ui.press('transfer-confirm');
      await ui.type('confirm-user-input', 'wrong');
      await ui.press('confirm-user-submit');
      await settle(5000);
      expect(ui.text('confirm-user-sheet')).toContain('not right');
      expect(chain.offered).toHaveLength(0);
      await ui.type('confirm-user-input', 'pw');
      await ui.press('confirm-user-submit');
      await settle(500);
      expect(chain.offered).toHaveLength(1);
      expect(getDone().kind).toBe('sent');
    } finally {
      mockPassword = false;
    }
  });

  it('a refused payment says that nothing was sent, and prepares a new one for the next press', async () => {
    await toReview();
    chain.onSend = () => ({result: null, error: {code: -26, message: '16: bad-txns-failed-precheck'}});
    await ui.press('transfer-confirm');
    await settle(200);
    expect(ui.text('transfer-note')).toBe('The network rejected this transaction. Nothing was sent.');
    expect(nav.closed).toBe(0);
    chain.onSend = null;
    await ui.press('transfer-confirm');
    expect(chain.offered).toHaveLength(2);
    expect(getDone().kind).toBe('sent');
  });

  it('an unclear payment has no second try: only the history', async () => {
    await toReview();
    chain.onSend = () => {
      throw new Error('timeout of 30000ms exceeded');
    };
    await ui.press('transfer-confirm');
    await settle(5000);
    expect(nav.current).toBe('TransferUnclear');
    expect(ui.text()).toContain('may have been sent');
    expect(ui.has('transfer-confirm')).toBe(false);
    await ui.press('transfer-history');
    expect(getDone()).toEqual({kind: 'history', coinId: 'VRSCTEST'});
    expect(nav.closed).toBe(1);
  });

  it('the same payment after an unclear one asks first', async () => {
    await toReview();
    chain.onSend = () => {
      throw new Error('timeout of 30000ms exceeded');
    };
    await ui.press('transfer-confirm');
    await settle(5000);
    ui.close();
    chain.onSend = null;
    await toReview();
    await ui.press('transfer-confirm');
    expect(ui.text('transfer-ask')).toContain('may have been sent already');
    expect(chain.offered).toHaveLength(1);
    await ui.press('transfer-ask-continue');
    await settle(500);
    expect(chain.offered).toHaveLength(2);
  });

  it('offline sends nothing and says so', async () => {
    await toReview();
    NetInfo.fetch.mockResolvedValue({isConnected: false});
    await ui.press('transfer-confirm');
    expect(ui.text('transfer-note')).toContain('Nothing was sent');
    expect(chain.offered).toHaveLength(0);
    expect(mockConfirm).not.toHaveBeenCalled();
  });

  it('a VerusID is looked up; a wrong one stops the page', async () => {
    ui = await open({mode: MODE.SEND});
    await ui.type('transfer-to', 'nobody.VRSCTEST@');
    expect(ui.text('transfer-to-error')).toContain('VerusID not found');
    expect(ui.off('transfer-continue')).toBe(true);
    await ui.type('transfer-to', 'alice.VRSCTEST@');
    expect(ui.off('transfer-continue')).toBe(false);
    await ui.press('transfer-continue');
    await ui.keys('1');
    await ui.press('transfer-amount-continue');
    await settle(500);
    await ui.press('transfer-review-address');
    expect(ui.text('transfer-to-details')).toContain(ALICE);
  });

  it('more than the balance cannot go on; MAX comes back lowered for the fee', async () => {
    ui = await open({mode: MODE.SEND, coinId: 'VRSCTEST'});
    await ui.type('transfer-to', SHOP);
    await ui.press('transfer-continue');
    await ui.keys('11');
    expect(ui.text('transfer-amount-error')).toContain('exceeds');
    expect(ui.off('transfer-amount-continue')).toBe(true);
    await ui.press('transfer-max');
    await ui.press('transfer-amount-continue');
    await settle(500);
    expect(ui.text()).toContain('9.9999 VRSCTEST');
    expect(ui.text()).toContain('10 Lowered for fees');
  });
});

describe('Convert', () => {
  const chooseGold = async () => {
    ui = await open({mode: MODE.CONVERT, coinId: 'VRSCTEST'});
    await ui.press('transfer-receive-coin');
    await ui.press(`transfer-target-${TOKEN}`);
    await ui.keys('2');
    await settle(1500);
  };

  it('shows the best estimate, and signs the route that Review shows to the own address', async () => {
    await chooseGold();
    expect(ui.text('transfer-receive-amount')).toBe('≈ 4');
    await ui.press('transfer-convert-continue');
    await settle(500);
    expect(ui.text()).toContain('≈ 4 gold');
    expect(ui.text()).toContain('You, Main address');
    await ui.press('transfer-confirm');
    expect(chain.offered).toHaveLength(1);
    expect(getDone().review).toMatchObject({kind: 'convert', route: {via: BASKET}, to: {address: MINE, own: true}});
  });

  it('Review says what leaves the wallet in all, and names a saved receiver with the VerusID', async () => {
    saved({address: ALICE, label: 'Alice'});
    mockShown.patch = {to: {address: ALICE, name: 'alice.VRSCTEST@', own: false, self: false, refunds: false}};
    await chooseGold();
    await ui.press('transfer-convert-continue');
    await settle(500);
    expect(ui.text('transfer-fact-total')).toBe('Total | 2.00035 VRSCTEST, $1.00');
    // Without the invisible places where the name may wrap.
    expect(ui.text('transfer-fact-to').replace(/\u200b/g, '')).toBe('To | Alice\nalice.VRSCTEST@');
    expect(spoken('transfer-fact-to')).toBe('To, Alice, alice.VRSCTEST@');
  });

  it('a price that falls before the confirmation shows the new amount and asks again', async () => {
    await chooseGold();
    await ui.press('transfer-convert-continue');
    await settle(500);
    chain.price[`${SYSTEM}>${TOKEN}>${BASKET}`] = 1.6;
    await settle(25000);
    await ui.press('transfer-confirm');
    expect(mockConfirm).not.toHaveBeenCalled();
    expect(chain.offered).toHaveLength(0);
    expect(ui.text()).toContain('≈ 3.2 gold');
    expect(ui.text('transfer-note')).toContain('changed');
    await ui.press('transfer-confirm');
    expect(chain.offered).toHaveLength(1);
  });
});

describe('an amount in money', () => {
  // 1 coin is $0.22852: "$0.23" stands for it, and $0.23 alone would be 1.0064 coins.
  const price = (rate = 0.22852) => patchState({ledger: {...getState().ledger, rates: {general: {VRSCTEST: rate == null ? {} : {USD: rate}}}}});
  const toAmount = async () => {
    price();
    ui = await open({mode: MODE.SEND, coinId: 'VRSCTEST'});
    await ui.type('transfer-to', SHOP);
    await ui.press('transfer-continue');
  };
  const field = id => ui.tree.root.findAll(n => n.props.testID === id && typeof n.props.onChangeText === 'function')[0].props.value;
  const signed = async () => {
    await settle(500);
    await ui.press('transfer-confirm');
    expect(chain.offered).toHaveLength(1);
    return getDone().review.pay.amount;
  };

  it('Send: a switch to money and back never changes the coins, and those are signed', async () => {
    await toAmount();
    await ui.keys('1');
    await ui.press('transfer-unit');
    expect(field('transfer-amount-field')).toBe('0.23');
    expect(ui.text('transfer-unit')).toBe('1 VRSCTEST');
    await ui.press('transfer-unit');
    expect(field('transfer-amount-field')).toBe('1');
    await ui.press('transfer-unit');
    await ui.press('transfer-amount-continue');
    await signed();
    expect(paidBy(chain.offered[0])[SHOP]).toEqual({[SYSTEM]: 1e8});
  });

  it('an edit ends the exact amount, also one that gives the same text', async () => {
    await toAmount();
    await ui.keys('1');
    await ui.press('transfer-unit');
    // The switch selected the text, so the first key replaces it.
    await ui.keys('0.23');
    expect(field('transfer-amount-field')).toBe('0.23');
    expect(ui.text('transfer-unit')).toMatch(/^1\.0064/);
  });

  it('MAX in money sends all of a token; a key that the field refuses is no edit', async () => {
    patchState({ledger: {...getState().ledger, rates: {general: {[TOKEN]: {USD: 0.333}}}}});
    ui = await open({mode: MODE.SEND, coinId: TOKEN});
    await ui.type('transfer-to', SHOP);
    await ui.press('transfer-continue');
    await ui.keys('1');
    await ui.press('transfer-unit');
    await ui.press('transfer-max');
    // 5 at $0.333 is $1.665.
    expect(field('transfer-amount-field')).toBe('1.66');
    await ui.keys('7');
    expect(field('transfer-amount-field')).toBe('1.66');
    expect(ui.text('transfer-unit')).toBe('5 gold');
    await ui.press('transfer-amount-continue');
    expect(await signed()).toBe('5');
  });

  it('Convert: the estimate and the payment are for the exact coins', async () => {
    price();
    ui = await open({mode: MODE.CONVERT, coinId: 'VRSCTEST'});
    await ui.press('transfer-receive-coin');
    await ui.press(`transfer-target-${TOKEN}`);
    await ui.keys('1');
    await ui.press('transfer-unit');
    await settle(1500);
    expect(field('transfer-convert-field')).toBe('0.23');
    expect(ui.text('transfer-receive-amount')).toBe('≈ 2');
    await ui.press('transfer-convert-continue');
    expect(await signed()).toBe('1');
  });
});

describe('an approval that went out without the coins', () => {
  const TEXT = 'The token approval went through and cost a network fee, but the VRSCTEST was not sent.';
  const approvalOnly = after => async ({onTokenApproval}) => {
    onTokenApproval({status: 'confirmed', txids: ['0xaa']});
    after?.();
    throw Object.assign(new Error('Network Error'), {ambiguousBroadcast: false});
  };

  it('says so, never "Nothing was sent", and the next press can send', async () => {
    await toReview();
    mockBridge.send = approvalOnly();
    await ui.press('transfer-confirm');
    await settle(500);
    expect(nav.current).toBe('TransferReview');
    expect(ui.text('transfer-note')).toBe(TEXT);
    expect(ui.text()).not.toMatch(/nothing was sent/i);
    mockBridge.send = null;
    await ui.press('transfer-confirm');
    expect(chain.offered).toHaveLength(1);
    expect(getDone().kind).toBe('sent');
  });

  it('stays in view when the next review cannot be prepared', async () => {
    await toReview();
    mockBridge.send = approvalOnly(() => (chain.offline = true));
    await ui.press('transfer-confirm');
    await settle(5000);
    expect(ui.text('transfer-failure')).toContain(TEXT);
    expect(ui.text()).not.toMatch(/nothing was sent/i);
    chain.offline = false;
    await ui.press('transfer-retry');
    await settle(500);
    expect(ui.off('transfer-confirm')).toBe(false);
  });

  it('a reopened sheet says it too, and closes', async () => {
    await toReview();
    let end;
    mockBridge.send = async tools => {
      await new Promise(resolve => (end = resolve));
      return approvalOnly()(tools);
    };
    await ui.press('transfer-confirm');
    ui.close();
    ui = await open({mode: MODE.SEND});
    await RNact(() => end());
    await settle(500);
    expect(ui.text('transfer-failure')).toContain(`VRSCTEST not sent | ${TEXT}`);
    expect(ui.text()).not.toMatch(/nothing was sent/i);
    await ui.press('transfer-close');
    expect(nav.closed).toBe(1);
  });
});

describe('a session that ends during a send', () => {
  // The store of these tests tells nobody of a change; the page hears the next step of the engine.
  const lock = () => patchAuth({sessionEpoch: getState().authentication.sessionEpoch + 1});
  const held = () => {
    const gate = {};
    gate.wait = new Promise(resolve => (gate.open = resolve));
    return gate;
  };

  it('on its way to the network: it may have been sent, and only the history can tell', async () => {
    await toReview();
    const gate = held();
    chain.onSend = async () => {
      lock();
      await gate.wait;
    };
    await ui.press('transfer-confirm');
    await RNact(() => gate.open());
    await settle(500);
    expect(nav.current).toBe('TransferUnclear');
    expect(ui.text()).toContain('It may have been sent');
    expect(ui.has('transfer-confirm')).toBe(false);
    await ui.press('transfer-history');
    expect(getDone()).toEqual({kind: 'history', coinId: 'VRSCTEST'});
  });

  it('before the confirmation: nothing was sent, and the page can go on', async () => {
    await toReview();
    mockConfirm.mockImplementationOnce(async () => {
      lock();
      return {status: 'confirmed', reason: null};
    });
    await ui.press('transfer-confirm');
    await settle(500);
    expect(ui.text('transfer-note')).toContain('Nothing was sent');
    expect(chain.offered).toHaveLength(0);
    await ui.press('transfer-confirm');
    expect(chain.offered).toHaveLength(1);
  });

  it('the next session is told to wait while the old send still ends, and then it can send', async () => {
    await toReview();
    const gate = held();
    chain.onSend = () => gate.wait;
    await ui.press('transfer-confirm');
    ui.close();
    lock();
    await toReview('1');
    await ui.press('transfer-confirm');
    expect(ui.text('transfer-note')).toContain('An earlier payment is still being sent, so this one was not sent.');
    expect(chain.offered).toHaveLength(1);
    expect(ui.off('transfer-confirm')).toBe(false);
    chain.onSend = null;
    await RNact(() => gate.open());
    await settle(50);
    await ui.press('transfer-confirm');
    expect(chain.offered).toHaveLength(2);
    expect(getDone().review.pay.amount).toBe('1');
  });

  it('a long send says that it still runs', async () => {
    await toReview();
    const gate = held();
    chain.onSend = () => gate.wait;
    await ui.press('transfer-confirm');
    expect(ui.has('transfer-slow')).toBe(false);
    await settle(21000);
    expect(ui.text('transfer-slow')).toContain('Still sending');
    await RNact(() => gate.open());
    await settle(50);
    expect(getDone().kind).toBe('sent');
  });
});

describe('what stays outside', () => {
  it('debug builds: a chosen ending is no broadcast, and it counts once', async () => {
    const {setDevOutcome} = require('../engine/devOutcome');
    await toReview();
    setDevOutcome('refused');
    await ui.press('transfer-confirm');
    await settle(200);
    expect(ui.text('transfer-note')).toContain('Nothing was sent');
    expect(chain.offered).toHaveLength(0);
    await ui.press('transfer-confirm');
    expect(chain.offered).toHaveLength(1);
  });

  it('a payment that runs shows again in a reopened sheet; another profile does not see it', async () => {
    await toReview();
    let answer;
    mockConfirm.mockImplementation(() => new Promise(resolve => (answer = resolve)));
    await ui.press('transfer-confirm');
    ui.close();
    ui = await open({mode: MODE.SEND});
    expect(nav.current).toBe('TransferReview');
    expect(ui.text('transfer-review-to')).toBe(SHOP);
    ui.close();
    patchAuth({activeAccount: {...getState().authentication.activeAccount, accountHash: 'B'}});
    ui = await open({mode: MODE.SEND});
    expect(nav.current).toBe('TransferStart');
    expect(ui.text()).not.toContain(SHOP);
    await RNact(() => answer({status: 'confirmed', reason: null}));
    await settle(50);
    expect(chain.offered).toHaveLength(0);
  });

  it('hidden balances stay hidden', async () => {
    patchState({coins: {...getState().coins, showBalance: false}});
    ui = await open({mode: MODE.SEND, coinId: 'VRSCTEST'});
    await ui.type('transfer-to', SHOP);
    await ui.press('transfer-continue');
    expect(ui.text()).toContain('*** VRSCTEST');
    await ui.press('transfer-amount-coin');
    expect(ui.text('transfer-coin-sheet')).not.toMatch(/\b(10|5)\b/);
  });

  it('a scanned payment with a coin and an amount goes on to Review; Back is the amount', async () => {
    ui = await open({mode: MODE.SEND, request: {address: SHOP, coinId: 'VRSCTEST', amount: '3', note: 'Table 4', notice: null, oneCoin: true}});
    await settle(500);
    expect(nav.current).toBe('TransferReview');
    expect(ui.text()).toContain('You send | 3 VRSCTEST');
    expect(ui.text()).toContain('Note, not sent');
    await ui.press('transfer-review-back');
    expect(nav.current).toBe('TransferAmount');
  });
});

// Prices in dollars, as a refresh of the wallet brings them.
const prices = rates => patchState({ledger: {...getState().ledger, rates: {general: Object.fromEntries(Object.entries(rates).map(([id, usd]) => [id, {USD: usd}]))}}});
const refresh = async rates => {
  prices(rates);
  await RNact(tellStore);
  await settle(50);
};
const value = id => ui.props(id).value;
const spoken = id => ui.props(id).accessibilityLabel;
const code = async text => {
  await RNact(() => nav.scan(text));
  await settle(50);
};
const saved = (...addresses) => patchState({addressBook: {addresses: addresses.map((e, i) => ({id: `book-${i}`, ...e}))}});

describe('the test kit', () => {
  it('cannot press what is off, nor find a sheet that is closed or a page under the top one', async () => {
    ui = await open({mode: MODE.SEND});
    await expect(ui.press('transfer-continue')).rejects.toThrow('Off');
    expect(ui.has('transfer-address-sheet')).toBe(false);
    await ui.type('transfer-to', SHOP);
    await ui.press('transfer-continue');
    expect(ui.has('transfer-to')).toBe(false);
    await expect(ui.press('transfer-to-clear')).rejects.toThrow('Not on the screen');
  });
});

describe('what stays, and what a change clears', () => {
  const RICH_COIN = {VRSCTEST: 0.5, [TOKEN]: 0.1};
  const RICH_TOKEN = {VRSCTEST: 0.5, [TOKEN]: 100};
  const toAmount = async (entry = {mode: MODE.SEND}, to = SHOP) => {
    ui = await open(entry);
    await ui.type('transfer-to', to);
    await ui.press('transfer-continue');
  };
  const pickCoin = async (id, chip = 'transfer-amount-coin') => {
    await ui.press(chip);
    await ui.press(`transfer-coin-${id}`);
  };

  it('Send: new prices reorder the coins, and the coin under the digits stays', async () => {
    prices(RICH_COIN);
    await toAmount();
    await ui.keys('2');
    await refresh(RICH_TOKEN);
    expect(ui.text('transfer-amount-coin')).toMatch(/VRSCTEST$/);
    await ui.press('transfer-amount-continue');
    await settle(500);
    expect(ui.text()).toContain('You send | 2 VRSCTEST');
  });

  it('Convert: new prices reorder the coins, and the coin under the digits stays', async () => {
    prices(RICH_COIN);
    ui = await open({mode: MODE.CONVERT});
    await refresh(RICH_TOKEN);
    expect(ui.text('transfer-pay-coin')).toMatch(/VRSCTEST$/);
  });

  it('a chosen coin and its amount do not take the scan of a request for another coin', async () => {
    prices(RICH_COIN);
    await toAmount();
    await pickCoin(TOKEN);
    await ui.keys('3');
    await ui.press('transfer-amount-back');
    await ui.press('transfer-to-clear');
    await ui.press('transfer-to-scan');
    await code(JSON.stringify({verusQR: '0.1.0', coinTicker: 'VRSCTEST', address: SHOP, amount: 1e8}));
    expect(nav.current).toBe('TransferScan');
    expect(ui.text('transfer-scan-problem')).toBe('This request is for VRSCTEST, not gold.');
  });

  it('an address that the coin cannot pay lets go of the coin and of its amount; one that it can pay keeps both', async () => {
    prices(RICH_COIN);
    const btc = {id: 'BTC', display_ticker: 'BTC', display_name: 'Bitcoin', proto: 'btc', tags: [], compatible_channels: ['electrum']};
    const {cardOf} = require('../engine/testKit');
    const account = getState().authentication.activeAccount;
    patchAuth({activeAccount: {...account, keys: {...account.keys, BTC: {electrum: {addresses: ['1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa']}}}}});
    patchState({
      coins: {...getState().coins, activeCoinsForUser: [...getState().coins.activeCoinsForUser, btc]},
      coinMenus: {allSubWallets: {...getState().coinMenus.allSubWallets, BTC: [cardOf('electrum')]}},
      ledger: {...getState().ledger, balances: {...getState().ledger.balances, electrum: {BTC: {confirmed: '1', total: '0'}}}},
    });
    await toAmount();
    await ui.keys('2');
    await ui.press('transfer-amount-back');
    await ui.press('transfer-to-clear');
    await ui.type('transfer-to', MINE);
    await ui.press('transfer-continue');
    expect([spoken('transfer-amount-coin'), value('transfer-amount-field')]).toEqual(['Coin, VRSCTEST', '2']);
    await ui.press('transfer-amount-back');
    await ui.press('transfer-to-clear');
    await ui.type('transfer-to', '1BoatSLRHtKNngkdXEeobR76b53LETtpyT');
    await ui.press('transfer-continue');
    expect([spoken('transfer-amount-coin'), value('transfer-amount-field')]).toEqual(['Coin, BTC', '']);
  });

  it('a chosen coin and its amount stay while another recipient is typed, letter by letter', async () => {
    prices(RICH_COIN);
    await toAmount();
    await pickCoin(TOKEN);
    await ui.keys('3');
    await ui.press('transfer-amount-back');
    await ui.press('transfer-to-clear');
    for (let i = 1; i <= MINE.length; i += 1) await ui.type('transfer-to', MINE.slice(0, i));
    await ui.press('transfer-continue');
    expect([spoken('transfer-amount-coin'), value('transfer-amount-field')]).toEqual(['Coin, gold', '3']);
  });

  it('a coin page: after a switch to a token, a private recipient is paid with the coin of the page', async () => {
    giveCard('dlight_private', PRIVATE, 3, 'Private');
    await toAmount({mode: MODE.SEND, coinId: 'VRSCTEST'});
    await pickCoin(TOKEN);
    await ui.keys('1');
    await ui.press('transfer-amount-back');
    await ui.press('transfer-to-clear');
    await ui.type('transfer-to', PRIVATE_SHOP);
    await ui.press('transfer-continue');
    expect(ui.text('transfer-from')).toContain('Private');
    expect([spoken('transfer-amount-coin'), value('transfer-amount-field')]).toEqual(['Coin, VRSCTEST', '']);
  });

  it('a coin page: a private recipient is paid from the private address, also when the public one holds more', async () => {
    giveCard('dlight_private', PRIVATE, 3, 'Private');
    await toAmount({mode: MODE.SEND, coinId: 'VRSCTEST'}, PRIVATE_SHOP);
    expect(nav.current).toBe('TransferAmount');
    expect(ui.text('transfer-from')).toContain('Private');
  });

  it('Convert: another coin to pay with drops the estimate of the one before', async () => {
    ui = await open({mode: MODE.CONVERT, coinId: 'VRSCTEST'});
    await ui.press('transfer-receive-coin');
    await ui.press(`transfer-target-${BASKET}`);
    await ui.keys('2');
    await settle(1500);
    expect(ui.text('transfer-receive-amount')).toBe('≈ 8');
    await pickCoin(TOKEN, 'transfer-pay-coin');
    expect(ui.text('transfer-receive-amount')).toBe('—');
    expect(ui.off('transfer-convert-continue')).toBe(true);
  });

  it('Advanced: another coin without a burn ends the burn and clears the amount', async () => {
    ui = await open({mode: MODE.SEND, coinId: TOKEN});
    await ui.press('transfer-recipient-more');
    await ui.press('transfer-menu-item');
    const burn = ui.tree.root.findAll(n => n.props.testID === 'transfer-advanced-burn' && typeof n.props.onValueChange === 'function')[0];
    await RNact(() => burn.props.onValueChange(true));
    await ui.type('transfer-advanced-amount', '2');
    expect(ui.has('transfer-advanced-address')).toBe(false);
    await ui.press('transfer-advanced-source-choose');
    await ui.press('transfer-coin-VRSCTEST');
    expect(ui.has('transfer-advanced-burn')).toBe(false);
    expect(ui.has('transfer-advanced-address')).toBe(true);
    expect(value('transfer-advanced-amount')).toBe('');
  });

  it('a saved recipient that is changed or removed under Manage changes or leaves the payment too', async () => {
    const MOVED = 'RTqQe58LSj2yr5CrwYFwcsAQ1edQwmrkUU';
    saved({label: 'Bob', address: SHOP}, {label: 'Carol', address: OTHER});
    const book = require('../../../actions/actions/addressBook/dispatchers/addressBook');
    jest.spyOn(book, 'updateAddressInBook').mockImplementation(async (id, entry) => {
      patchState({addressBook: {addresses: getState().addressBook.addresses.map(e => (e.id === id ? {...e, ...entry} : e))}});
      tellStore();
    });
    jest.spyOn(book, 'deleteAddressFromBook').mockImplementation(async id => {
      patchState({addressBook: {addresses: getState().addressBook.addresses.filter(e => e.id !== id)}});
      tellStore();
    });
    const manage = async () => {
      await ui.press('transfer-saved-open');
      await ui.press('transfer-saved-manage');
      await ui.press('transfer-saved-sheet transfer-saved-0');
      await settle(1000);
    };
    ui = await open({mode: MODE.CONVERT, coinId: 'VRSCTEST'});
    // The conversion goes to the same saved address.
    await ui.press('transfer-receive-coin');
    await ui.press(`transfer-target-${TOKEN}`);
    await ui.press('transfer-convert-to');
    await ui.press('transfer-to-someone');
    await ui.press('transfer-to-sheet transfer-saved-0');
    await ui.press('transfer-to-done');
    expect(ui.text('transfer-convert-to')).toBe('To | Bob');
    await ui.press('transfer-side-send');
    await ui.press('transfer-saved-0');
    await manage();
    await ui.type('transfer-address-label', 'Robert');
    await ui.type('transfer-address-address', MOVED);
    await ui.press('transfer-address-save');
    await settle(500);
    await ui.press('transfer-continue');
    expect(ui.text('transfer-amount-to')).toContain('Robert');
    await ui.keys('1');
    await ui.press('transfer-amount-continue');
    await settle(500);
    expect(ui.text()).toContain(MOVED);
    await ui.press('transfer-review-back');
    await ui.press('transfer-amount-back');
    await ui.press('transfer-side-convert');
    expect(ui.text('transfer-convert-to')).toBe('To | Robert');
    await ui.press('transfer-side-send');
    await manage();
    // Nothing goes without a yes.
    await ui.press('transfer-address-remove');
    expect(ui.text('transfer-address-sheet')).toContain('Remove Robert?');
    expect(book.deleteAddressFromBook).not.toHaveBeenCalled();
    await ui.press('transfer-address-keep');
    await ui.press('transfer-address-remove');
    await ui.press('transfer-address-remove-confirm');
    await settle(500);
    expect(value('transfer-to')).toBe('');
    expect(ui.off('transfer-continue')).toBe(true);
    await ui.press('transfer-side-convert');
    expect(ui.text('transfer-convert-to')).toBe('To | You, Main address');
  });
});

describe('what can be spent now', () => {
  const toAmount = async (mode = MODE.SEND, coinId = 'VRSCTEST') => {
    ui = await open({mode, coinId});
    if (mode === MODE.CONVERT) return;
    await ui.type('transfer-to', SHOP);
    await ui.press('transfer-continue');
  };
  // The wallet holds 13 in two outputs; a payment that is in no block yet spends the one of 10.
  const waiting = () => {
    give(3e8);
    patchState({ledger: {...getState().ledger, balances: {[CHANNEL]: {VRSCTEST: {confirmed: '13', total: '13'}, [TOKEN]: {confirmed: '5'}}}}});
    spendUnconfirmed(0);
  };

  it.each([[MODE.SEND, 'transfer-amount'], [MODE.CONVERT, 'transfer-convert']])('%s: coins of a payment that is not confirmed do not count, and the page says why', async (mode, page) => {
    waiting();
    await toAmount(mode);
    expect(ui.text(`${page}-waiting`)).toContain('Your last transaction is not confirmed yet');
    await ui.press('transfer-max');
    expect(value(`${page}-field`)).toBe('3');
    await ui.press('key-delete');
    await ui.keys('5');
    expect(ui.text(`${page}-error`)).toContain(`Your last transaction is not confirmed yet, so this amount can’t be ${mode === MODE.CONVERT ? 'converted' : 'sent'} now.`);
    expect(ui.off(`${page}-continue`)).toBe(true);
    await ui.press('key-delete');
    // In the block now: everything counts again.
    chain.mempool = [];
    await settle(31000);
    await ui.keys('5');
    expect(ui.has(`${page}-error`)).toBe(false);
  });

  it('MAX next to an unconfirmed payment goes through: the fee comes out of what can be spent', async () => {
    waiting();
    await toAmount();
    await ui.press('transfer-max');
    await ui.press('transfer-amount-continue');
    await settle(500);
    expect(ui.text()).toContain('3 Lowered for fees');
    await ui.press('transfer-confirm');
    expect(paidBy(chain.offered[0])).toEqual({[SHOP]: {[SYSTEM]: 3e8 - 10000}});
  });

  it('a balance of before: MAX is what the network says now', async () => {
    chain.utxos = [];
    give(4e8);
    await toAmount();
    await ui.press('transfer-max');
    expect(value('transfer-amount-field')).toBe('4');
    expect(ui.has('transfer-amount-waiting')).toBe(false);
  });

  it('funds that arrive while the page is open count too', async () => {
    await toAmount();
    give(5e8);
    patchState({ledger: {...getState().ledger, balances: {[CHANNEL]: {VRSCTEST: {confirmed: '15', total: '15'}, [TOKEN]: {confirmed: '5'}}}}});
    await RNact(tellStore);
    await settle(500);
    await ui.press('transfer-max');
    expect(value('transfer-amount-field')).toBe('15');
  });

  const arrive = async balance => {
    patchState({ledger: {...getState().ledger, balances: {[CHANNEL]: {VRSCTEST: {confirmed: balance, total: balance}, [TOKEN]: {confirmed: '5'}}}}});
    await RNact(tellStore);
    await settle(500);
  };
  it('funds that arrive count, also when the network gives no answer after that; what a payment holds stays out', async () => {
    await toAmount();
    chain.offline = true;
    await arrive('15');
    await ui.press('transfer-max');
    expect(value('transfer-amount-field')).toBe('15');
    expect(ui.has('transfer-amount-error')).toBe(false);
    ui.close();
    resetChain({native: 10e8, token: 5e8});
    waiting();
    await toAmount();
    chain.offline = true;
    await arrive('18');
    await ui.press('transfer-max');
    expect(value('transfer-amount-field')).toBe('8');
  });

  it.each([[MODE.SEND, 'transfer-amount'], [MODE.CONVERT, 'transfer-convert']])('%s: without an answer an amount can be typed, and MAX reads again or says that it is not known', async (mode, page) => {
    waiting();
    chain.offline = true;
    await toAmount(mode);
    if (mode === MODE.SEND) {
      await ui.keys('1');
      expect(ui.off(`${page}-continue`)).toBe(false);
      await ui.press('key-delete');
    }
    await ui.press('transfer-max');
    expect(value(`${page}-field`)).toBe('');
    expect(ui.text(`${page}-waiting`)).toContain('The maximum is not known yet.');
    // With an entry that is too high too.
    await ui.keys('99');
    await ui.press('transfer-max');
    expect(value(`${page}-field`)).toBe('99');
    expect(ui.text(`${page}-waiting`)).toContain('The maximum is not known yet.');
    chain.offline = false;
    await ui.press('transfer-max');
    expect(value(`${page}-field`)).toBe('3');
    expect(ui.text(`${page}-waiting`)).not.toContain('The maximum is not known yet.');
  });

  it('a later answer fills nothing by itself; Advanced says the same', async () => {
    chain.offline = true;
    await toAmount();
    await ui.press('transfer-max');
    chain.offline = false;
    await settle(31000);
    expect(value('transfer-amount-field')).toBe('');
    expect(ui.has('transfer-amount-waiting')).toBe(false);
    chain.offline = true;
    await ui.press('transfer-amount-more');
    await ui.press('transfer-menu-item');
    await ui.press('transfer-advanced-max');
    expect(value('transfer-advanced-amount')).toBe('');
    expect(ui.text()).toContain('The maximum is not known yet.');
    chain.offline = false;
    await ui.press('transfer-advanced-max');
    expect(value('transfer-advanced-amount')).toBe('10');
  });

  it.each([
    ['nothing changes', MODE.SEND, async () => {}, '10'],
    ['the user types and clears', MODE.SEND, async () => [await ui.keys('1'), await ui.press('key-delete')], ''],
    ['the unit changes', MODE.SEND, async () => ui.press('transfer-unit'), ''],
    ['the user types and clears', MODE.CONVERT, async () => [await ui.keys('1'), await ui.press('key-delete')], ''],
    ['the other side shows and this one again', MODE.CONVERT, async () => [await ui.press('transfer-side-send'), await ui.press('transfer-side-convert')], ''],
    ['the user types and clears', 'advanced', async () => [await ui.type('transfer-advanced-amount', '1'), await ui.type('transfer-advanced-amount', '')], ''],
    ['burn is switched', 'advanced', async () => {
      const burn = ui.tree.root.findAll(n => n.props.testID === 'transfer-advanced-burn' && typeof n.props.onValueChange === 'function')[0];
      await RNact(() => burn.props.onValueChange(true));
    }, ''],
  ])('MAX waits for its late answer and %s (%s)', async (_, page, change, after) => {
    patchState({ledger: {...getState().ledger, rates: {general: {VRSCTEST: {USD: 0.22852}}}}});
    chain.offline = true;
    await toAmount(page === MODE.CONVERT ? MODE.CONVERT : MODE.SEND, page === 'advanced' ? TOKEN : 'VRSCTEST');
    if (page === 'advanced') {
      await ui.press('transfer-amount-more');
      await ui.press('transfer-menu-item');
    }
    chain.offline = false;
    const node = mockVrpc.default.getEndpoint();
    const read = node.getAddressBalance;
    let answer;
    const held = new Promise(resolve => (answer = resolve));
    const slow = jest.spyOn(node, 'getAddressBalance').mockImplementation(() => held.then(read));
    await ui.press(page === 'advanced' ? 'transfer-advanced-max' : 'transfer-max');
    await change();
    answer();
    await settle(500);
    slow.mockRestore();
    expect(value({[MODE.SEND]: 'transfer-amount-field', [MODE.CONVERT]: 'transfer-convert-field', advanced: 'transfer-advanced-amount'}[page])).toBe(after);
  });

  it('Review with hidden balances: no error says how much there is', async () => {
    patchState({coins: {...getState().coins, showBalance: false}});
    await toAmount();
    await ui.keys('6');
    chain.utxos = [];
    give(4e8);
    await ui.press('transfer-amount-continue');
    await settle(500);
    expect(ui.text('transfer-failure')).toContain('Not enough confirmed VRSCTEST');
    expect(ui.text()).not.toMatch(/\b4\b/);
    patchState({coins: {...getState().coins, showBalance: true}});
    await RNact(tellStore);
    expect(ui.text('transfer-failure')).toContain('You can send up to 4 VRSCTEST now.');
  });
});

describe('a price that is gone', () => {
  it('Send: the money stays money and waits; the coins behind it are one press away', async () => {
    prices({VRSCTEST: 0.5});
    ui = await open({mode: MODE.SEND, coinId: 'VRSCTEST'});
    await ui.type('transfer-to', SHOP);
    await ui.press('transfer-continue');
    await ui.keys('1');
    await ui.press('transfer-unit');
    await ui.keys('4');
    expect(ui.off('transfer-amount-continue')).toBe(false);
    await refresh({});
    expect(value('transfer-amount-field')).toBe('4');
    expect(spoken('transfer-amount-field')).toBe('Amount in USD');
    expect(ui.text('transfer-amount-error')).toContain('price');
    expect(ui.off('transfer-amount-continue')).toBe(true);
    // A key now is still money.
    await ui.keys('0');
    await refresh({VRSCTEST: 5});
    expect(ui.text('transfer-unit')).toBe('8 VRSCTEST');
    expect(ui.off('transfer-amount-continue')).toBe(false);
    await refresh({});
    await ui.press('transfer-unit');
    expect(spoken('transfer-amount-field')).toBe('Amount in VRSCTEST');
    expect(value('transfer-amount-field')).toBe('');
  });

  it('Convert: the same', async () => {
    prices({VRSCTEST: 0.5});
    ui = await open({mode: MODE.CONVERT, coinId: 'VRSCTEST'});
    await ui.press('transfer-receive-coin');
    await ui.press(`transfer-target-${TOKEN}`);
    await ui.keys('1');
    await ui.press('transfer-unit');
    await settle(1500);
    await refresh({});
    expect(value('transfer-convert-field')).toBe('0.5');
    expect(ui.off('transfer-convert-continue')).toBe(true);
    // Switched to money, not edited: the exact coins are known.
    await ui.press('transfer-unit');
    expect(value('transfer-convert-field')).toBe('1');
    await settle(1500);
    expect(ui.off('transfer-convert-continue')).toBe(false);
  });
});

describe('a scanned request', () => {
  const OTHER_CHAIN = toIAddress('Second.VRSCTEST', 'VRSCTEST');
  const NOTICE = 'This request is for VRSCTEST on Second. Check the network before you send.';
  const request = more => ({mode: MODE.SEND, request: {address: SHOP, coinId: 'VRSCTEST', amount: '3', note: null, notice: null, networkId: null, oneCoin: true, ...more}});

  it('for another network: nothing goes on before the user chooses one, and Review names it', async () => {
    define(OTHER_CHAIN, 'Second', {options: 264, systemid: OTHER_CHAIN});
    getConversionPaths.mockImplementation(async () => ({...PATHS, [SYSTEM]: [{destination: definitionOf(SYSTEM), exportto: definitionOf(OTHER_CHAIN), price: 1}]}));
    ui = await open(request({notice: NOTICE, networkId: OTHER_CHAIN}));
    await settle(1000);
    expect(nav.current).toBe('TransferAmount');
    expect(ui.text('transfer-network-sheet')).toContain('Second');
    expect(ui.text('transfer-amount-notice')).toBe(NOTICE);
    expect(ui.off('transfer-amount-continue')).toBe(true);
    // The coin's own network, against the request: Review says so.
    await ui.press('transfer-network-0');
    expect(nav.current).toBe('TransferAmount');
    await ui.press('transfer-amount-continue');
    await settle(500);
    expect(ui.text('transfer-fact-network')).toBe('Arrives on | Verus Testnet');
    expect(ui.text('transfer-notice-other-network')).toBe(NOTICE);
    await ui.press('transfer-review-back');
    await ui.press('transfer-arrives-on');
    await ui.press('transfer-network-1');
    expect(ui.has('transfer-amount-notice')).toBe(false);
    expect(ui.text('transfer-arrives-on')).toBe('Arrives on | Second');
    expect(ui.off('transfer-amount-continue')).toBe(false);
  });

  it('a token names its network on Review; the coin of the network itself does not', async () => {
    ui = await open(request({coinId: TOKEN, amount: '1'}));
    await settle(500);
    expect(ui.text('transfer-fact-network')).toBe('Arrives on | Verus Testnet');
    ui.close();
    ui = await open(request());
    await settle(500);
    expect(nav.current).toBe('TransferReview');
    expect(ui.has('transfer-fact-network')).toBe(false);
  });

  it('an amount that the user edits never opens Review by itself', async () => {
    ui = await open(request({amount: '30'}));
    expect(nav.current).toBe('TransferAmount');
    expect(ui.off('transfer-amount-continue')).toBe(true);
    await ui.press('key-delete');
    await settle(500);
    expect(value('transfer-amount-field')).toBe('3');
    expect(ui.off('transfer-amount-continue')).toBe(false);
    expect(nav.current).toBe('TransferAmount');
  });

  it('with several addresses that hold the coin, the chosen one opens Review', async () => {
    giveCard(`vrpc.${OTHER}.${SYSTEM}`, OTHER, 4, 'Savings');
    ui = await open(request());
    expect(nav.current).toBe('TransferAmount');
    await ui.press('transfer-source-0');
    await settle(500);
    expect(nav.current).toBe('TransferReview');
  });

  it('its note is the memo of a private payment: it shows, and a cleared one stays away', async () => {
    giveCard('dlight_private', PRIVATE, 5, 'Private');
    ui = await open(request({address: PRIVATE_SHOP, amount: null, note: 'Table 4'}));
    expect(ui.text('transfer-memo-row')).toBe('Memo | Table 4');
    await ui.press('transfer-memo-row');
    await ui.type('transfer-memo', '');
    await ui.press('transfer-memo-done');
    expect(ui.text('transfer-memo-row')).toBe('Memo | Add');
    await ui.keys('1');
    await ui.press('transfer-amount-continue');
    await settle(500);
    expect(ui.has('transfer-fact-memo')).toBe(false);
    expect(ui.has('transfer-fact-note')).toBe(false);
  });

  it('for one of several coins: the whole address is said, the short one shows', async () => {
    ui = await open(request({coinId: null, amount: null, oneCoin: false}));
    expect(nav.current).toBe('TransferCoin');
    expect(spoken('transfer-scanned')).toContain(SHOP);
    expect(ui.text('transfer-scanned')).not.toContain(SHOP);
  });
});

describe('a request that is scanned in a field', () => {
  const OTHER_CHAIN = toIAddress('Second.VRSCTEST', 'VRSCTEST');
  const {id, system_id, display_name, display_ticker} = coinsList.VRSCTEST;
  const pay = (system = system_id, amount = '3', address = SHOP) => writeRequest(id, system, display_name, display_ticker, address, amount, null, null, 'Table 4', true);
  const scanTo = async (raw, entry = {mode: MODE.SEND, coinId: 'VRSCTEST'}) => {
    ui = await open(entry);
    await ui.press('transfer-to-scan');
    await code(raw);
  };

  it('from a coin page, for another network: the user must choose the network, and Review names it', async () => {
    define(OTHER_CHAIN, 'Second', {options: 264, systemid: OTHER_CHAIN});
    getConversionPaths.mockImplementation(async () => ({...PATHS, [SYSTEM]: [{destination: definitionOf(SYSTEM), exportto: definitionOf(OTHER_CHAIN), price: 1}]}));
    await scanTo(pay(OTHER_CHAIN));
    await ui.press('transfer-continue');
    await settle(1000);
    expect(value('transfer-amount-field')).toBe('3');
    expect(ui.text('transfer-network-sheet')).toContain('Second');
    expect(ui.off('transfer-amount-continue')).toBe(true);
    await ui.press('transfer-network-0');
    await ui.press('transfer-amount-continue');
    await settle(500);
    expect(ui.text('transfer-notice-other-network')).toContain('Check the network before you send.');
    expect(ui.text('transfer-fact-note')).toContain('Table 4');
  });

  it('its coin and its amount are the ones of the payment, also when another coin is worth more', async () => {
    prices({VRSCTEST: 0.5, [TOKEN]: 100});
    await scanTo(pay(), {mode: MODE.SEND});
    await ui.press('transfer-continue');
    expect([spoken('transfer-amount-coin'), value('transfer-amount-field')]).toEqual(['Coin, VRSCTEST', '3']);
    // Another recipient is another payment: nothing of the request stays.
    await ui.press('transfer-amount-back');
    await ui.press('transfer-to-clear');
    await ui.type('transfer-to', OTHER);
    await ui.press('transfer-continue');
    expect([spoken('transfer-amount-coin'), value('transfer-amount-field')]).toEqual(['Coin, gold', '']);
  });

  it('for a coin without funds it is refused, and says so', async () => {
    patchState({ledger: {...getState().ledger, balances: {[CHANNEL]: {VRSCTEST: {confirmed: '0', total: '0'}, [TOKEN]: {confirmed: '5'}}}}});
    await scanTo(pay(), {mode: MODE.SEND});
    expect(nav.current).toBe('TransferScan');
    expect(ui.text('transfer-scan-problem')).toBe('This request asks for VRSCTEST. You have none that you can send now.');
  });

  it('"To" of a conversion takes only what the conversion can give', async () => {
    ui = await open({mode: MODE.CONVERT, coinId: 'VRSCTEST'});
    await ui.press('transfer-receive-coin');
    await ui.press(`transfer-target-${TOKEN}`);
    await ui.press('transfer-convert-to');
    await ui.press('transfer-to-someone');
    await ui.press('transfer-to-else-scan');
    await code(pay());
    expect(ui.text('transfer-scan-problem')).toBe('This request is for VRSCTEST on Verus Testnet. This conversion gives gold on Verus Testnet.');
    await code(SHOP);
    expect(nav.current).toBe('TransferStart');
    expect(ui.text('transfer-to-sheet')).toContain('RFFU6jtJ…');
  });
});

describe('Review keeps its answers to one review', () => {
  const unclear = async () => {
    await toReview();
    chain.onSend = () => {
      throw new Error('timeout of 30000ms exceeded');
    };
    await ui.press('transfer-confirm');
    await settle(5000);
    ui.close();
    chain.onSend = null;
    await toReview();
  };

  it('the earlier payment turns out to be sent: that is the end, with no second payment', async () => {
    await unclear();
    let tries = 0;
    mockBridge.send = async () => {
      tries += 1;
      throw Object.assign(new Error('An earlier transaction from this address was sent.\n\nNothing new was sent.'), {earlierBroadcastSent: true, earlierTxids: ['ab'], ambiguousBroadcast: false});
    };
    await ui.press('transfer-confirm');
    await ui.press('transfer-ask-continue');
    await settle(500);
    expect(tries).toBe(1);
    expect(nav.current).toBe('TransferUnclear');
    expect(ui.text()).toContain('An earlier transaction from this address was sent.');
    expect(ui.text()).not.toContain('Status unknown');
    expect(ui.has('transfer-confirm')).toBe(false);
    await ui.press('transfer-history');
    expect(getDone()).toEqual({kind: 'history', coinId: 'VRSCTEST'});
  });

  it('a new review asks its question again', async () => {
    await unclear();
    chain.onSend = () => ({result: null, error: {code: -26, message: '16: bad-txns-failed-precheck'}});
    await ui.press('transfer-confirm');
    await ui.press('transfer-ask-continue');
    await settle(500);
    expect(ui.text('transfer-note')).toContain('rejected');
    chain.onSend = null;
    const before = chain.offered.length;
    await ui.press('transfer-confirm');
    expect(ui.has('transfer-ask')).toBe(true);
    expect(chain.offered).toHaveLength(before);
  });

  it('a fee that rose: the picker has the rates of the review, and a choice from it is not old again', async () => {
    mockRates.now = [1, 4, 8];
    await toReview();
    mockRates.now = [10, 40, 80];
    await settle(25000);
    await ui.press('transfer-confirm');
    expect(ui.text('transfer-note')).toContain('fee');
    await ui.press('transfer-fact-fee');
    await ui.press('transfer-fee-custom');
    expect(ui.text('transfer-speed-sheet')).toContain('Normal: 40 sat/vB');
    await ui.press('transfer-speed-sheet-back');
    expect(ui.props('transfer-fee-normal')).toMatchObject({accessibilityRole: 'radio', accessibilityState: {checked: true}});
    expect(ui.props('transfer-fee-fast').accessibilityState.checked).toBe(false);
    await ui.press('transfer-fee-fast');
    await settle(25000);
    await ui.press('transfer-confirm');
    expect(chain.offered).toHaveLength(1);
  });

  it('a message scrolls with the page: only the button is pinned', async () => {
    await toReview();
    chain.onSend = () => ({result: null, error: {code: -26, message: '16: bad-txns-failed-precheck'}});
    await ui.press('transfer-confirm');
    expect(ui.has('transfer-review-scroll transfer-note')).toBe(true);
    expect(ui.has('transfer-confirm')).toBe(true);
    expect(ui.has('transfer-review-scroll transfer-confirm')).toBe(false);
  });

  it('to another network the total is next to the button; on a short screen it is the last row of the page', async () => {
    mockShown.patch = {network: {from: {id: SYSTEM, name: 'Verus Testnet'}, to: {id: '.eth', name: 'Ethereum'}, crossChain: true}, total: [{amount: '16.2', ticker: 'VRSCTEST'}], totalFiatText: '$8.10'};
    await toReview();
    expect(ui.text('transfer-fact-total')).toBe('Total | 16.2 VRSCTEST, $8.10');
    expect(ui.has('transfer-review-scroll transfer-fact-total')).toBe(false);
    ui.close();
    RN.useWindowDimensions.mockReturnValue({width: 320, height: 568, scale: 2, fontScale: 1});
    await toReview();
    expect(ui.text('transfer-review-scroll transfer-fact-total')).toBe('Total | 16.2 VRSCTEST, $8.10');
  });

  it('a fee that can become higher shows both amounts of the review, also for a screen reader', async () => {
    mockShown.patch = {
      fees: [{kind: 'network', amount: '0.0002', maximum: '0.0004', upTo: false, currencyId: SYSTEM, coinId: 'ETH', ticker: 'ETH', fiatText: '$0.54', maximumFiatText: '$1.08'}],
      fee: {kind: 'eth', choice: {id: 'normal'}, title: 'Normal', canChoose: true, quote: null},
    };
    await toReview();
    expect(ui.text('transfer-fact-fee')).toContain('about 0.0002 ETH, $0.54\nat most 0.0004 ETH, $1.08');
    expect(spoken('transfer-fact-fee')).toContain('at most 0.0004 ETH');
  });
});

describe('sheets', () => {
  it('Convert, Someone else: opened again, Back leads to the own addresses', async () => {
    ui = await open({mode: MODE.CONVERT, coinId: 'VRSCTEST'});
    await ui.press('transfer-receive-coin');
    await ui.press(`transfer-target-${TOKEN}`);
    await ui.press('transfer-convert-to');
    await ui.press('transfer-to-someone');
    await ui.type('transfer-to-else', SHOP);
    await ui.press('transfer-to-done');
    await ui.press('transfer-convert-to');
    expect(ui.text('transfer-to-sheet')).toContain('Someone else');
    await ui.press('transfer-to-sheet-back');
    await ui.press('transfer-own-0');
    expect(ui.text('transfer-convert-to')).toContain('You, Main address');
  });

  it('Convert at launch without a coin that the launch takes opens the list of coins', async () => {
    ui = await open({mode: MODE.CONVERT, targetCurrencyId: 'iLaunch', payWith: ['iNothingHere']});
    expect(ui.text('transfer-coin-sheet')).toContain('You pay');
  });
});

const RNact = async work => {
  const {act} = require('react-test-renderer');
  await act(async () => {
    work();
  });
};
