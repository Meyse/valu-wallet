// The last page of the old send wizard ("Old wallet UI"): what it shows is what it signs, once, and only
// for the session that saw it.
const mockSend = jest.fn();
const mockTransfer = jest.fn();
const mockPreflight = jest.fn();
const mockTransferPreflight = jest.fn();
const mockNavigation = {navigate: jest.fn(), goBack: jest.fn(), setOptions: jest.fn(), getParent: () => null};
const mockAccount = {id: 'Main', accountHash: 'A', keys: {ETH: {eth: {addresses: ['0xme']}}}};
let mockState;
const mockDispatch = jest.fn();

// What the page asks the navigation to hold: no Back, no gesture, no leave of the whole wizard.
const mockHeld = {now: false};
jest.mock('@react-navigation/native', () => ({
  useNavigation: () => mockNavigation,
  usePreventRemove: stop => {
    mockHeld.now = stop;
  },
}));
jest.mock('react-redux', () => ({useDispatch: () => mockDispatch, useSelector: selector => selector(mockState)}));
jest.mock('../../../store', () => ({__esModule: true, default: {getState: () => mockState, dispatch: mockDispatch, subscribe: () => () => {}}}));
jest.mock('../../../hooks/useObjectSelector', () => ({useObjectSelector: selector => selector(mockState)}));
jest.mock('../../../actions/actionCreators', () => ({expireCoinData: (coin, call) => ({type: 'expire', coin, call})}));
jest.mock('react-native-paper', () => ({Text: 'Text', Button: 'Button', Portal: 'Portal'}));
jest.mock('react-native-vector-icons/MaterialCommunityIcons', () => 'Icon');
jest.mock('../../CoinData/Graphics', () => ({RenderSquareCoinLogo: () => null}));
jest.mock('../../api/routers/send', () => ({send: mockSend}));
jest.mock('../../api/routers/sendConvertOrCrossChain', () => ({sendConvertOrCrossChain: mockTransfer}));
jest.mock('../../api/routers/preflightSend', () => ({preflightSend: mockPreflight}));
jest.mock('../../api/routers/preflightConvertOrCrossChain', () => ({preflightConvertOrCrossChain: mockTransferPreflight}));
jest.mock('../../api/routers/getIdentity', () => ({getIdentity: jest.fn()}));
// Today this page cannot make a destination: the library dropped the names that it uses, so every
// conversion and every send to another network ends in an error before the send. The stand-in lets the
// tests of the session reach the send anyway.
jest.mock('verus-typescript-primitives', () => ({...jest.requireActual('verus-typescript-primitives'), TransferDestination: class {}}));
jest.mock('../../../components/GradientButton', () => 'GradientButton');
jest.mock('../../../components/AnimatedSuccessCheckmark', () => 'Checkmark');
for (const sheet of ['BridgeEstimatedTimeInfoSheet', 'BridgeFeeInfoSheet', 'ConversionReceiveInfoSheet', 'PbaasEstimatedTimeInfoSheet', 'FeesInfoSheet']) {
  jest.doMock(`../../../containers/SendWizard/components/${sheet}`, () => sheet);
}

const React = require('react');
const {Alert} = require('react-native');
const {act, create} = require('react-test-renderer');
const {SendWizardProvider, useSendWizard} = require('../../../containers/SendWizard/SendWizardContext');
const Confirm = require('../../../containers/SendWizard/SendWizardConfirm').default;
const Success = require('../../../containers/SendWizard/SendWizardSuccess').default;
const {coinsList} = require('../../CoinData/CoinsList');

const ALICE = '0x71C7656EC7ab88b098defB751B7401B5f6d8976F';
const BOB = '0x1111111111111111111111111111111111111111';
const prepared = (to, value = '1') => ({err: false, result: {value, toAddress: to, fee: '0.001', params: {}}});
const settle = () => act(async () => {
  for (let i = 0; i < 10; i += 1) await Promise.resolve();
});

let wizard;
let open; // which page is mounted: true is the confirm page, or 'success'
const Harness = () => {
  wizard = useSendWizard();
  const [shown, setShown] = React.useState(false);
  open = setShown;
  return shown === 'success' ? <Success /> : shown ? <Confirm /> : null;
};
const mount = async (more = {}) => {
  let renderer;
  await act(async () => {
    renderer = create(
      <SendWizardProvider initialSource={{coin: coinsList.ETH, subWallet: {id: 'MAIN', channel: 'eth'}, balance: '1', channel: 'eth'}}>
        <Harness />
      </SendWizardProvider>,
    );
  });
  await act(async () => {
    if (more.target) wizard.setTarget(...more.target);
  });
  await act(async () => {
    wizard.setAmount('1', '100000000');
    wizard.setRecipient(ALICE, null);
  });
  return renderer;
};
const button = renderer => renderer.root.findByType('GradientButton');
const page = renderer => JSON.stringify(renderer.toJSON());

let renderer;
const balanceAfter = () => renderer.root.findAllByType('Text').map(t => [].concat(t.props.children).join('')).find(t => t.startsWith('Balance after: '))?.slice(15);
beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  jest.spyOn(console, 'error').mockImplementation(() => {});
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  mockState = {
    authentication: {activeAccount: mockAccount, signedIn: true, sessionEpoch: 1},
    settings: {generalWalletSettings: {displayCurrency: 'USD'}},
    ledger: {rates: {}},
    coins: {activeCoinsForUser: []},
  };
  mockPreflight.mockImplementation(async (coin, account, to) => prepared(to));
  mockSend.mockResolvedValue({err: false, result: {txid: '0xabc'}});
});
afterEach(async () => {
  await act(async () => renderer?.unmount());
  jest.restoreAllMocks();
});

it('another recipient: a slow preparation of the first one never replaces the second', async () => {
  let finishAlice;
  mockPreflight.mockImplementationOnce(() => new Promise(resolve => (finishAlice = () => resolve(prepared(ALICE)))));
  renderer = await mount();
  await act(async () => open(true));
  await act(async () => open(false));
  await act(async () => wizard.setRecipient(BOB, null));
  await act(async () => open(true));
  await settle();
  await act(async () => finishAlice());
  await settle();
  await act(async () => button(renderer).props.onPress());
  expect(mockSend.mock.calls[0][2]).toBe(BOB);
  expect(mockSend.mock.calls[0][5].toAddress).toBe(BOB);
});

it('while it sends there is no way out, and Success names what was sent', async () => {
  let finish;
  mockSend.mockImplementation(() => new Promise(resolve => (finish = () => resolve({err: false, result: {txid: '0xabc'}}))));
  renderer = await mount();
  await act(async () => open(true));
  await settle();
  expect(mockHeld.now).toBe(false);
  await act(async () => {
    button(renderer).props.onPress();
  });
  expect(mockHeld.now).toBe(true);
  // Even when something changes the form meanwhile.
  await act(async () => {
    wizard.setRecipient(BOB, null);
    wizard.setAmount('7', '700000000');
  });
  await act(async () => finish());
  expect(mockNavigation.navigate).toHaveBeenCalledWith('SendWizardSuccess');
  expect(mockHeld.now).toBe(false);
  await act(async () => open('success'));
  const shown = renderer.root.findAllByType('Text').map(t => [].concat(t.props.children).join(''));
  expect(shown).toContain('0x71C7656E...f6d8976F');
  expect(shown).toContain('1 ETH');
  expect(shown.join()).not.toContain('0x11111111');
});

it('MAX: the page shows the amount that is signed', async () => {
  mockPreflight.mockImplementation(async (coin, account, to) => prepared(to, '0.98740000'));
  renderer = await mount();
  await act(async () => open(true));
  await settle();
  expect(renderer.root.findAllByType('Text').some(t => t.props.children === '0.9874')).toBe(true);
  expect(page(renderer)).toContain('adjusted from 1 to 0.9874');
  // 1 less the amount and its fee of 0.001.
  expect(balanceAfter()).toBe('0.0116 ETH');
  await act(async () => button(renderer).props.onPress());
  expect(mockSend.mock.calls[0][3].toFixed()).toBe('0.9874');
});

it.each([
  ['the same coin', {'0x0000000000000000000000000000000000000000': '100000'}, '0.499 ETH'],
  ['another coin', {iOther: '100000'}, '0.5 ETH'],
])('the balance after a transfer counts a fee of %s', async (_, fees, left) => {
  mockTransferPreflight.mockResolvedValue({err: false, result: {source: '0xme', output: {satoshis: '50000000'}, submittedsats: '50000000', validation: {fees}}});
  renderer = await mount({target: ['iTarget', 'iSystem', false, true, 'vETH']});
  await act(async () => open(true));
  await settle();
  expect(balanceAfter()).toBe(left);
});

describe('after an answer that was lost', () => {
  const lost = () => Object.assign(new Error('It may have been sent.'), {ambiguousBroadcast: true});

  it.each([
    ['the send says so', async () => { throw lost(); }],
    ['an unknown error after the handover', async (...args) => {
      await args[5].beforeSend({step: 'transfer'});
      throw new Error('socket hang up');
    }],
  ])('%s: no second send, also not from a new page, and it points to the history', async (_, send) => {
    mockSend.mockImplementation(send);
    renderer = await mount();
    await act(async () => open(true));
    await settle();
    await act(async () => button(renderer).props.onPress());
    expect(Alert.alert).toHaveBeenCalledWith('Broadcast status unknown', expect.any(String));
    expect(page(renderer)).toContain('Check your transaction history before starting another send.');
    expect(button(renderer).props.disabled).toBe(true);
    await act(async () => button(renderer).props.onPress());
    await act(async () => open(false));
    await act(async () => open(true));
    await settle();
    expect(button(renderer).props.disabled).toBe(true);
    await act(async () => button(renderer).props.onPress());
    expect(mockSend).toHaveBeenCalledTimes(1);
    expect(mockNavigation.navigate).not.toHaveBeenCalled();
  });

  it('a refusal can be tried again', async () => {
    mockSend.mockResolvedValueOnce({err: true, result: 'insufficient funds'});
    renderer = await mount();
    await act(async () => open(true));
    await settle();
    await act(async () => button(renderer).props.onPress());
    expect(Alert.alert).toHaveBeenCalledWith('Error', 'insufficient funds');
    expect(button(renderer).props.disabled).toBe(false);
    await act(async () => button(renderer).props.onPress());
    expect(mockNavigation.navigate).toHaveBeenCalledWith('SendWizardSuccess');
  });

  it('two presses, and a new page while the send runs, are one send', async () => {
    let finish;
    mockSend.mockImplementation(() => new Promise(resolve => (finish = () => resolve({err: false, result: {txid: '0xabc'}}))));
    renderer = await mount();
    await act(async () => open(true));
    await settle();
    const press = button(renderer).props.onPress;
    await act(async () => {
      press();
      press();
    });
    await act(async () => open(false));
    await act(async () => open(true));
    await settle();
    await act(async () => button(renderer).props.onPress());
    expect(mockSend).toHaveBeenCalledTimes(1);
    await act(async () => finish());
  });
});

describe('the session', () => {
  const target = ['iTarget', 'iSystem', false, true, 'vETH'];
  const logOut = () => (mockState = {...mockState, authentication: {activeAccount: null, signedIn: false, sessionEpoch: 2}});

  it('a logout while an approval waits: the next step is stopped, and the next user reads nothing', async () => {
    mockTransferPreflight.mockResolvedValue({err: false, result: {source: '0xme', output: {satoshis: '100000000'}, submittedsats: '100000000', validation: {fees: {}}}});
    let stopped;
    mockTransfer.mockImplementation(async (coin, account, channel, params) => {
      await params.beforeSend({step: 'approve-token'});
      params.onTokenApproval({status: 'confirmed', txids: ['0x1']});
      logOut();
      stopped = await params.beforeSend({step: 'transfer', stage: 'sign'}).catch(e => e);
      throw stopped;
    });
    renderer = await mount({target});
    await act(async () => open(true));
    await settle();
    await act(async () => button(renderer).props.onPress());
    expect(stopped).toMatchObject({code: 'SESSION_CHANGED'});
    expect(mockTransfer.mock.calls[0][3].requestContext.sessionScope).toMatchObject({accountHash: 'A', sessionEpoch: 1});
    expect(Alert.alert).not.toHaveBeenCalled();
    expect(mockDispatch).not.toHaveBeenCalled();
  });

  it('an approval that went out alone is told as such', async () => {
    mockTransferPreflight.mockResolvedValue({err: false, result: {source: '0xme', output: {satoshis: '100000000'}, submittedsats: '100000000', validation: {fees: {}}}});
    mockTransfer.mockImplementation(async (coin, account, channel, params) => {
      params.onTokenApproval({status: 'confirmed', txids: ['0x1']});
      return {err: true, result: 'insufficient funds'};
    });
    renderer = await mount({target});
    await act(async () => open(true));
    await settle();
    await act(async () => button(renderer).props.onPress());
    expect(Alert.alert).toHaveBeenCalledWith('Error', expect.stringMatching(/^The token approval went through and cost a network fee/));
  });
});

it('writes no error text in the log', async () => {
  mockPreflight.mockRejectedValueOnce(new Error(`no answer for ${ALICE}`));
  renderer = await mount();
  await act(async () => open(true));
  await settle();
  await act(async () => open(false));
  mockSend.mockRejectedValueOnce(Object.assign(new Error(`refused for ${ALICE}`), {ambiguousBroadcast: false}));
  await act(async () => open(true));
  await settle();
  await act(async () => button(renderer).props.onPress());
  const lines = [console.error, console.warn].flatMap(log => log.mock.calls.flat()).map(line => line?.message ?? String(line));
  expect(lines.join()).not.toContain(ALICE);
});
