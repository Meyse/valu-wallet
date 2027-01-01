// The pay page between the confirm sheet and "Payment sent", with the sheets of the app: the last one waits until the
// one before it has left, and the page shows for that time. The network is the small chain of ../payKit.js.
import {BigNumber as BN, DEST_PKH, fromBase58Check, TransferDestination, VerusPayInvoiceDetails, VerusPayInvoiceDetailsOrdinalVDXFObject} from 'verus-typescript-primitives';

jest.mock('axios', () => require('../testKit').mockAxios);
jest.mock('../../../store', () => ({__esModule: true, default: require('../testKit').mockStore}));
jest.mock('../../../utils/auth/authBox', () => require('../testKit').mockAuthBox);
jest.mock('../../../utils/keychain/keychain', () => ({getSupportedBiometryType: async () => ({biometry: true})}));
jest.mock('../../../utils/keychain/biometrics', () => ({getUnlockBiometricPassword: async () => ({password: 'pw'}), isBiometricPasswordUnavailableError: () => false}));
jest.mock('../../../utils/nativeStore/attestationDataStorage', () => require('../testKit').mockFileStore);
jest.mock('../../../utils/seedCrypt', () => ({decryptkey: (pw, text) => text}));
jest.mock('../../../actions/actions/attestations/dispatchers/attestations', () => require('../testKit').mockAttestations);
jest.mock('../../components/Layout', () => ({BACK_SIZE: 44, BackButton: () => null, SheetConfirmButton: () => null, ErrorText: ({children}) => children ?? null, useRevealOnFocus: () => () => {}}));
jest.mock('../../components/Icon', () => () => null);
// Android only, and it needs Reanimated.
jest.mock('../../components/drawnSheet', () => {
  const {createContext} = require('react');
  return {DrawnSheet: () => null, SheetScrollsContext: createContext(null), SheetTightContext: createContext(false), isTight: () => false};
});
jest.mock('react-native-screens', () => {
  const {View} = require('react-native');
  return {ScreenStack: View, ScreenStackItem: View};
});
jest.mock('react-native-safe-area-context', () => ({useSafeAreaInsets: () => ({top: 0, bottom: 0, left: 0, right: 0})}));

import {closeSheets, find, hexOf, openSheet as open, press, resetWorld, signedRequest, TESTNET, until, USER_ADDRESS} from '../testKit';
import {chain, give, resetChain, sentCount, SHOP} from '../payKit';
import * as requests from '../../credentials/credentialRequests';

beforeAll(() => {
  require('../RequestSheet');
  require('../pay/type');
}, 60000);
jest.setTimeout(20000);
let scope;
let unbind;
const bind = async () => {
  unbind?.();
  unbind = requests.bindKeptRequests(scope);
  await requests.startKeptLoad(scope);
};
beforeEach(async () => {
  requests.clearRequests();
  scope = resetWorld();
  resetChain();
  await bind();
  jest.spyOn(console, 'error').mockImplementation(() => {});
  jest.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(async () => {
  await closeSheets();
  jest.restoreAllMocks();
});

// An invoice with no end and no number: the same request can be paid again.
const asked = async () => {
  const data = new VerusPayInvoiceDetails({
    amount: new BN(1250000000),
    destination: new TransferDestination({type: DEST_PKH, destinationBytes: fromBase58Check(SHOP).hash}),
    requestedcurrencyid: TESTNET,
  });
  data.setFlags({isTestnet: true});
  return hexOf(await signedRequest({details: [new VerusPayInvoiceDetailsOrdinalVDXFObject({data})], uri: null}));
};
const isLive = tree => {
  const {disabled, loading} = find(tree, 'request-confirm').props;
  return !disabled && !loading;
};
// What is on the screen, not a sheet that waits for its turn.
const onScreen = (tree, id) => tree.root.findAll(n => n.props.testID === id && typeof n.type === 'string').length > 0;

it('while the confirm sheet leaves, the page does not take its own payment for an earlier one and has no live button', async () => {
  give(USER_ADDRESS, {sats: 24810000000});
  const hex = await asked();
  const {tree} = await open(hex);
  await until(() => isLive(tree));
  await press(tree, 'request-confirm');
  await until(() => onScreen(tree, 'request-confirm-send'));
  await press(tree, 'request-confirm-send');
  // Each picture of the page from the tap to the last sheet.
  const seen = new Set();
  let waited = false;
  await until(() => {
    seen.add(`${sentCount()} paid, notice ${onScreen(tree, 'pay-before')}, live button ${isLive(tree)}`);
    waited = waited || (find(tree, 'request-done')?.props.visible === true && !onScreen(tree, 'request-done'));
    return onScreen(tree, 'request-done');
  });
  expect(waited).toBe(true);
  expect([...seen].sort()).toEqual(['0 paid, notice false, live button false', '1 paid, notice false, live button false']);

  // The same request opened again later: the notice, and it can be paid again.
  await closeSheets();
  requests.clearRequests();
  await bind();
  chain.utxos = [];
  give(USER_ADDRESS, {sats: 24810000000});
  const later = await open(hex);
  await until(() => isLive(later.tree));
  expect(onScreen(later.tree, 'pay-before')).toBe(true);
});
