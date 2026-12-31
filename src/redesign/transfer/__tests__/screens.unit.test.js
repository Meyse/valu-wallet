// The pages of Send and Convert on the small chain: what a press does, what a result shows, and that one press
// gives at most one payment.
jest.mock('../../../utils/vrpc/vrpcInterface', () => require('../engine/testKit').mockVrpc);
jest.mock('../../../store', () => require('../engine/testKit').mockStoreModule);
jest.mock('../../../utils/auth/authBox', () => require('../engine/testKit').mockAuthBox);
jest.mock('../../../utils/api/routers/getConversionPaths', () => ({getConversionPaths: jest.fn(async () => require('../engine/testKit').PATHS)}));
jest.mock('@react-native-community/netinfo', () => ({__esModule: true, default: {fetch: jest.fn(async () => ({isConnected: true})), addEventListener: () => () => {}}}));
jest.mock('../engine/convertedCoin', () => ({addConvertedCoin: jest.fn(), addWalletCoin: jest.fn()}));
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
jest.mock('../../../utils/CoinData/Graphics', () => ({getSimpleLogo: () => ({Logo: null})}));

import NetInfo from '@react-native-community/netinfo';
import {ALICE, BASKET, chain, getState, MINE, paidBy, patchAuth, patchState, resetChain, SHOP, SYSTEM, TOKEN} from '../engine/testKit';
import {clearSubmission, MODE} from '../engine';
import {forgetUnclearForTests} from '../engine/review';
import {getDone, publishDone} from '../done';
import {nav, open, settle} from '../screenKit';

const RN = require('react-native');

let ui;
beforeEach(() => {
  jest.useFakeTimers();
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  jest.spyOn(RN, 'useWindowDimensions').mockReturnValue({width: 393, height: 852, scale: 3, fontScale: 1});
  mockBridge.send = null;
  mockConfirm.mockReset().mockResolvedValue({status: 'confirmed', reason: null});
  NetInfo.fetch.mockResolvedValue({isConnected: true});
  resetChain({native: 10e8, token: 5e8});
  forgetUnclearForTests();
  clearSubmission();
  publishDone(null);
});
afterEach(() => {
  ui?.close();
  ui = null;
  jest.useRealTimers();
  jest.restoreAllMocks();
});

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
    expect(ui.has('transfer-review-back')).toBe(false);
    expect(mockConfirm).toHaveBeenCalledTimes(1);
    await RNact(() => answer({status: 'confirmed', reason: null}));
    await settle(50);
    expect(chain.offered).toHaveLength(1);
    expect(nav.removeStopped).toBe(false);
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

const RNact = async work => {
  const {act} = require('react-test-renderer');
  await act(async () => {
    work();
  });
};
