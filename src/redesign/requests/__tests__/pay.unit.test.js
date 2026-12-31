// Pay an invoice, with the real invoice classes, preflight, checks and signing. Only the network (a small
// chain, ../payKit.js) and the storage are faked.
import {act} from 'react-test-renderer';
import {
  BigNumber as BN,
  CompactIAddressObject,
  CompactXAddressObject,
  DEST_ID,
  DEST_PKH,
  fromBase58Check,
  toBase58Check,
  TransferDestination,
  VERUSPAY_INVOICE_VDXF_KEY,
  VERUSPAY_VERSION_3,
  VERUSPAY_VERSION_CURRENT,
  VerusPayInvoice,
  VerusPayInvoiceDetails,
  VerusPayInvoiceDetailsOrdinalVDXFObject,
} from 'verus-typescript-primitives';

jest.mock('axios', () => require('../testKit').mockAxios);
jest.mock('../../../store', () => ({__esModule: true, default: require('../testKit').mockStore}));
jest.mock('../../../utils/auth/authBox', () => require('../testKit').mockAuthBox);
jest.mock('../../../utils/keychain/keychain', () => ({getSupportedBiometryType: async () => ({biometry: true})}));
jest.mock('../../../utils/keychain/biometrics', () => require('../payKit').mockBiometrics);
jest.mock('../../../utils/nativeStore/attestationDataStorage', () => require('../testKit').mockFileStore);
jest.mock('../../../utils/seedCrypt', () => ({decryptkey: (pw, text) => text}));
jest.mock('../../../actions/actions/attestations/dispatchers/attestations', () => require('../testKit').mockAttestations);
jest.mock('../../components/Layout', () => ({BACK_SIZE: 44, BackButton: () => null, SheetConfirmButton: () => null, ErrorText: ({children}) => children ?? null, useRevealOnFocus: () => () => {}}));
jest.mock('../../components/Icon', () => () => null);
jest.mock('../../components/Sheet', () => require('../testKit').mockSheet);
jest.mock('react-native-safe-area-context', () => ({useSafeAreaInsets: () => ({top: 0, bottom: 0, left: 0, right: 0})}));

import {ALICE, closeSheets, find, hexOf, mockStore, openSheet as open, patchAuth, patchState, press, problemIn, resetWorld, signedRequest, TESTNET, textOf, until as wait, USER_ADDRESS, world} from '../testKit';
import {BASKET, chain, CHAIN, give, HEIGHT, lostReply, paidIn, phone, resetChain, sentCount, sentTx, SHOP, TOKEN, TOKEN_COIN} from '../payKit';
import * as requests from '../../credentials/credentialRequests';
import {routeForDeeplink} from '../registry';
import {LOOK_AGAIN_MS} from '../signedBatch';
import {coinsList} from '../../../utils/CoinData/CoinsList';

const VRSCTEST = coinsList.VRSCTEST;
const pkh = a => new TransferDestination({type: DEST_PKH, destinationBytes: fromBase58Check(a).hash});
const idOf = i => new TransferDestination({type: DEST_ID, destinationBytes: fromBase58Check(i).hash});

const invoice = ({amount = 1250000000, to = pkh(SHOP), currency = TESTNET, expires, slippage, systems, tag, version, ...flags} = {}) => {
  const details = new VerusPayInvoiceDetails(
    {
      ...(amount == null ? null : {amount: new BN(amount)}),
      ...(to ? {destination: to} : null),
      requestedcurrencyid: currency,
      ...(expires ? {expiryheight: new BN(expires)} : null),
      ...(slippage != null ? {maxestimatedslippage: new BN(slippage)} : null),
      ...(systems ? {acceptedsystems: systems} : null),
      ...(tag ? {tag} : null),
    },
    version,
  );
  details.setFlags({isTestnet: true, acceptsAnyAmount: amount == null, acceptsAnyDestination: !to, expires: !!expires, acceptsConversion: slippage != null, acceptsNonVerusSystems: !!systems, isTagged: !!tag, ...flags});
  return details;
};
const detailOf = options => new VerusPayInvoiceDetailsOrdinalVDXFObject({data: invoice(options)});
const numbered = () => ({requestID: CompactIAddressObject.fromFQN('order1@', 'VRSCTEST')});
const asked = async (options, extra = numbered()) => hexOf(await signedRequest({details: [detailOf(options)], uri: null, ...extra}));

let scope;
let unbind;
const bind = async () => {
  unbind?.();
  unbind = requests.bindKeptRequests(scope);
  await requests.startKeptLoad(scope);
};
const restart = async () => {
  await closeSheets();
  requests.clearRequests();
  await bind();
};
// The first load of the app code takes long on a busy machine: before the tests, with its own limit.
beforeAll(() => {
  require('../RequestSheet');
  require('../pay/type');
}, 60000);
jest.setTimeout(20000);
beforeEach(async () => {
  requests.clearRequests();
  scope = resetWorld();
  resetChain();
  await bind();
  jest.spyOn(console, 'error').mockImplementation(() => {});
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  // The pause before a second look at the network takes no time here.
  const later = global.setTimeout;
  jest.spyOn(global, 'setTimeout').mockImplementation((fn, ms, ...rest) => later(fn, ms === LOOK_AGAIN_MS ? 0 : ms, ...rest));
});
afterEach(async () => {
  await closeSheets();
  jest.restoreAllMocks();
});

// Shorter than the limit of a test, so a page that hangs fails its own test only.
const until = check => wait(check, 3000);
const button = tree => find(tree, 'request-confirm')?.props;
// The sheets are always in the tree; `visible` says which one shows.
const done = tree => find(tree, 'request-done')?.props.visible === true;
const prepared = async tree => {
  await until(() => problemIn(tree) || find(tree, 'pay-problem') || (button(tree) && !button(tree).disabled && !button(tree).loading));
  expect(problemIn(tree) ?? find(tree, 'pay-problem')?.props.text).toBeUndefined();
};
const review = async tree => {
  await prepared(tree);
  await press(tree, 'request-confirm');
};
const pay = async tree => {
  await review(tree);
  await press(tree, 'request-confirm-send');
};
const factsOf = (tree, id = 'request-confirm-facts') => Object.fromEntries(find(tree, id).props.rows.filter(Boolean).map(r => [r.label, r.value]));
const type = (tree, id, text) => act(async () => find(tree, id).props.onChangeText(text));
const rich = () => give(USER_ADDRESS, {sats: 24810000000});

it('the button that pays shows the face for a profile that the phone lock opens', async () => {
  const account = {...mockStore.getState().authentication.activeAccount, deviceLock: true, biometry: false};
  patchAuth({activeAccount: account, accounts: [account]});
  rich();
  const {tree} = await open(await asked({}));
  await review(tree);
  await until(() => find(tree, 'request-confirm-send').props.icon != null);
  expect(find(tree, 'request-confirm-send').props.icon.props.name).toBe('face');
});

it('pays a signed invoice once, for what the confirm sheet showed', async () => {
  rich();
  const hex = await asked({expires: HEIGHT + 120});
  const {tree} = await open(hex);
  await prepared(tree);
  const page = textOf(tree);
  for (const words of ['Request: Payment', '12.50', 'Pay with VRSCTEST', 'Balance 248.10 VRSCTEST', SHOP]) expect(page).toContain(words);
  // Said once: no line under the heading, no fee and no expiry. The fee is on the confirm sheet.
  for (const words of ['asks you to pay', 'Signature valid', 'Network fee', 'Expires']) expect(page).not.toContain(words);
  expect(find(tree, 'pay-facts').props.rows.filter(Boolean)).toEqual([]);
  expect(button(tree).label).toBe('Continue');
  expect(requests.openRequests()).toMatchObject([{kind: 'pay', body: 'Asks you to pay 12.50 VRSCTEST'}]);
  await press(tree, 'request-confirm');
  expect(find(tree, 'request-confirm-sheet').props.title).toBe('Pay 12.50 VRSCTEST?');
  expect(factsOf(tree)).toEqual({'Paid to': SHOP, 'Network fee': '0.0001 VRSCTEST', Total: '12.5001 VRSCTEST'});
  expect(textOf(tree)).toContain('You cannot undo a payment.');
  expect(find(tree, 'request-confirm-send').props.label).toBe('Pay 12.50 VRSCTEST');
  expect(sentCount()).toBe(0);
  await act(async () => {
    find(tree, 'request-confirm-send').props.onPress();
    find(tree, 'request-confirm-send').props.onPress(); // a double tap
  });
  await until(() => done(tree));
  expect(sentCount()).toBe(1);
  expect(paidIn(sentTx())).toEqual({[SHOP]: {[TESTNET]: 1250000000}, [USER_ADDRESS]: {[TESTNET]: 24810000000 - 1250010000}});
  // Signed by the key of the profile.
  expect(sentTx().ins.every(i => i.script.length > 60)).toBe(true);
  expect(find(tree, 'request-done').props).toMatchObject({title: 'Payment sent', body: `You paid 12.50 VRSCTEST to ${SHOP}. It arrives in 1 to 5 minutes. The request was from:`});
  // Its ID, to copy and to open in the explorer.
  const txid = Object.keys(chain.txs)[0];
  expect(find(tree, 'request-tx-id-copy').props.value).toBe(txid);
  const {Linking} = require('react-native');
  jest.spyOn(Linking, 'openURL').mockResolvedValue();
  await act(async () => tree.root.findAll(n => n.props.testID === 'request-tx-id-explorer' && n.props.onPress)[0].props.onPress());
  expect(Linking.openURL).toHaveBeenCalledWith(`https://testex.verus.io/tx/${txid}`);
  // The payment is the answer: nothing goes to the requester.
  expect(world.posts).toHaveLength(0);
  expect(requests.openRequests()).toEqual([]);
  expect(requests.sharedActivity()).toMatchObject([{line: `You paid 12.50 VRSCTEST to ${SHOP}`}]);
  // The same request is not paid a second time.
  await restart();
  const again = await open(hex);
  expect(problemIn(again.tree).title).toBe('Already answered');
});

it('pays a VerusID by its name, with the tag of the invoice', async () => {
  rich();
  const tag = CompactXAddressObject.fromAddress(toBase58Check(Buffer.alloc(20, 8), 137));
  const {tree} = await open(await asked({to: idOf(ALICE.iAddress), tag}));
  await review(tree);
  expect(factsOf(tree, 'pay-facts')['Payment tag']).toBe(tag.toXAddress());
  expect(textOf(tree)).toContain('Everybody can see the tag');
  expect(factsOf(tree)['Payment tag']).toBe(tag.toXAddress());
  expect(factsOf(tree)['Paid to']).toBe(ALICE.fqn);
  expect(find(tree, 'request-confirm-facts').props.rows[0].sub).toBe(ALICE.iAddress);
  await press(tree, 'request-confirm-send');
  await until(() => done(tree));
  expect(sentTx().outs[0].script.toString('hex')).toContain('08'.repeat(20));
  expect(sentTx().outs[0].script.toString('hex')).toContain(fromBase58Check(ALICE.iAddress).hash.toString('hex'));
});

describe('the older invoice link', () => {
  const linked = details => {
    const inv = new VerusPayInvoice({details, version: details.verusPayVersion});
    const parsed = VerusPayInvoice.fromWalletDeeplinkUri(inv.toWalletDeeplinkUri());
    return routeForDeeplink({id: VERUSPAY_INVOICE_VDXF_KEY.vdxfid, data: JSON.parse(JSON.stringify(parsed.toJson()))});
  };
  const signedLink = async () => {
    const {VerusIdInterface} = require('verusid-ts-client');
    const {ECPair, networks} = require('@bitgo/utxo-lib');
    const sdk = new VerusIdInterface(TESTNET, 'https://api.verustest.net');
    const wif = ECPair.fromPrivateKeyBuffer(Buffer.alloc(32, 2), networks.verustest).toWIF();
    return sdk.createVerusPayInvoice(invoice(), ALICE.iAddress, wif, undefined, HEIGHT);
  };

  it.each([['version 3', VERUSPAY_VERSION_3], ['the version of now', VERUSPAY_VERSION_CURRENT]])('has the same page and pays once (%s, not signed)', async (name, version) => {
    rich();
    const target = linked(invoice({version}));
    expect(target).toMatchObject({route: 'RedesignRequest', link: VERUSPAY_INVOICE_VDXF_KEY.vdxfid});
    const {tree} = await open(target.hex, {link: target.link});
    await prepared(tree);
    expect(textOf(tree)).toContain('Not signed');
    expect(requests.openRequests()).toMatchObject([{kind: 'pay', link: target.link}]);
    await pay(tree);
    await until(() => done(tree));
    expect(paidIn(sentTx())[SHOP]).toEqual({[TESTNET]: 1250000000});
    expect(requests.openRequests()).toEqual([]);
    // A second look says when it was paid.
    const again = await open(target.hex, {link: target.link});
    expect(find(again.tree, 'pay-before')).toBeTruthy();
  });

  it('shows who signed it, and refuses a signature that does not hold', async () => {
    rich();
    const good = await signedLink();
    const hex = good.toBuffer(false).toString('hex');
    const link = VERUSPAY_INVOICE_VDXF_KEY.vdxfid;
    const {tree} = await open(hex, {link});
    await prepared(tree);
    expect(find(tree, 'request-requester').props.accessibilityLabel).toBe(`${ALICE.fqn}, signature valid`);
    expect(textOf(tree)).toContain(ALICE.fqn);
    const bad = new VerusPayInvoice();
    bad.fromBuffer(Buffer.from(hex, 'hex'), 0, link);
    bad.details.amount = new BN(1);
    const refused = await open(bad.toBuffer(false).toString('hex'), {link});
    expect(problemIn(refused.tree).title).toBe('Do not trust this request');
    expect(sentCount()).toBe(0);
  });

  it('refuses an expired one and one for the other network', async () => {
    rich();
    const old = linked(invoice({expires: HEIGHT - 1}));
    expect(problemIn((await open(old.hex, {link: old.link})).tree).title).toBe('Request expired');
    const main = invoice();
    main.flags = main.flags.xor(new BN(128));
    const other = linked(main);
    expect(problemIn((await open(other.hex, {link: other.link})).tree).title).toBe('Other network');
  });
});

it('the same invoice in a second sheet while the first one pays: no second payment, and nothing over the page that says so', async () => {
  rich();
  const hex = await asked();
  const first = await open(hex);
  const again = await open(hex);
  await review(first.tree);
  await review(again.tree);
  let go;
  world.rpcHold = body => (body.method === 'sendrawtransaction' ? new Promise(r => { go = r; }) : undefined);
  await press(first.tree, 'request-confirm-send');
  await until(() => go);
  await press(again.tree, 'request-confirm-send');
  await until(() => problemIn(again.tree));
  expect(problemIn(again.tree).title).toBe('Still sending');
  expect(find(again.tree, 'request-confirm-sheet')).toBeUndefined();
  world.rpcHold = null;
  await act(async () => go());
  await until(() => Object.keys(chain.txs).length === 1);
  expect(chain.offered).toHaveLength(1);
});

describe('open invoices', () => {
  it('takes the amount and the recipient from the user', async () => {
    rich();
    const {tree} = await open(await asked({amount: null, to: null}));
    expect(button(tree).disabled).toBe(true);
    expect(requests.openRequests()[0].body).toBe('Asks you to pay an invoice');
    await type(tree, 'pay-amount-field', '3,5');
    await type(tree, 'pay-to-field', 'nobody');
    await until(() => find(tree, 'pay-problem'));
    expect(textOf(tree)).toContain('Enter a VerusID (name@) or a Verus address.');
    // In the group of the field, so that it shows above the keyboard.
    const {FieldGroup} = require('../../credentials/sheetKeyboard');
    expect(tree.root.findAllByType(FieldGroup).some(g => ['pay-to-field', 'pay-problem'].every(id => g.findAll(n => n.props.testID === id).length))).toBe(true);
    await type(tree, 'pay-to-field', ALICE.fqn);
    await review(tree);
    expect(find(tree, 'request-confirm-sheet').props.title).toBe('Pay 3.50 VRSCTEST?');
    expect(factsOf(tree)['Paid to']).toBe(ALICE.fqn);
    await press(tree, 'request-confirm-send');
    await until(() => done(tree));
    expect(paidIn(sentTx())[ALICE.iAddress]).toEqual({[TESTNET]: 350000000});
  });

  it('says it under the amount when the amount is typed after the recipient', async () => {
    give(USER_ADDRESS, {sats: 100000000});
    const {tree} = await open(await asked({amount: null, to: null}));
    const {FieldGroup} = require('../../credentials/sheetKeyboard');
    const together = field => tree.root.findAllByType(FieldGroup).some(g => [field, 'pay-problem'].every(id => g.findAll(n => n.props.testID === id).length));
    await type(tree, 'pay-to-field', ALICE.fqn);
    await type(tree, 'pay-amount-field', '1');
    await until(() => find(tree, 'pay-problem'));
    expect([together('pay-amount-field'), together('pay-to-field')]).toEqual([true, false]);
  });

  it('says the most that can be paid when the fee does not fit, and never pays less by itself', async () => {
    give(USER_ADDRESS, {sats: 100000000});
    const {tree} = await open(await asked({amount: null}));
    await type(tree, 'pay-amount-field', '1');
    await until(() => find(tree, 'pay-problem'));
    expect(textOf(tree)).toContain('With the network fee you can pay at most 0.9999 VRSCTEST.');
    expect(button(tree).disabled).toBe(true);
    await type(tree, 'pay-amount-field', '0.9999');
    await pay(tree);
    await until(() => done(tree));
    expect(paidIn(sentTx())).toEqual({[SHOP]: {[TESTNET]: 99990000}});
  });
});

describe('another currency', () => {
  // 12.50 VRSCTEST for 6.25 gold at a price of 2.
  const converter = (gold = 6.25) => ({[BASKET]: {currencyid: BASKET, systemid: TESTNET}, fullyqualifiedname: 'basket', lastnotarization: {currencyid: BASKET}, sourceamounts: {[TOKEN]: gold}});
  const gold = (amount = 1000000000) => {
    give(USER_ADDRESS, {currency: TOKEN, amount});
    give(USER_ADDRESS, {sats: 1000000});
  };
  const convertible = () => asked({slippage: 500000});

  it('pays with a conversion: what leaves, what they get, the most it can cost', async () => {
    gold();
    chain.converters = [converter()];
    const {tree} = await open(await convertible());
    await prepared(tree);
    // The asked currency cannot pay (0.01): it is not in the list, so there is no choice.
    expect(find(tree, 'pay-with').props.onPress).toBeUndefined();
    expect(chain.asked).toMatchObject({convertto: TESTNET, amount: 12.5, slippage: 0.005});
    expect(factsOf(tree, 'pay-facts')).toEqual({
      'You pay': '6.25 gold',
      'They get': 'About 12.50 VRSCTEST',
    });
    await press(tree, 'request-confirm');
    expect(find(tree, 'request-confirm-sheet').props.title).toBe('Pay 6.25 gold?');
    expect(factsOf(tree)).toEqual({
      'Paid to': SHOP,
      'They get': 'About 12.50 VRSCTEST',
      'Converted through': 'basket',
      'Conversion fee': '0.003125 gold, part of what you pay',
      'The invoice accepts': 'Up to 0.5 % less',
      'Network fee': '0.00035 VRSCTEST',
      'Most it can cost': '6.25 gold + 0.00035 VRSCTEST',
    });
    await press(tree, 'request-confirm-send');
    await until(() => done(tree));
    expect(sentCount()).toBe(1);
    expect(find(tree, 'request-done').props.body).toContain('You paid 6.25 gold');
  });

  it('offers only what can pay, the asked currency first, and pays with the choice', async () => {
    rich();
    gold();
    chain.converters = [converter(), {...converter(50), fullyqualifiedname: 'other'}];
    const {tree} = await open(await convertible());
    await prepared(tree);
    expect(textOf(tree)).toContain('Pay with VRSCTEST');
    await press(tree, 'pay-with');
    const options = tree.root.findAll(n => typeof n.props.testID === 'string' && n.props.testID.startsWith('pay-option-') && n.props.label);
    expect(options.map(o => o.props.label)).toEqual(['12.50 VRSCTEST', '6.25 gold']);
    await act(async () => options[1].props.onPress());
    await prepared(tree);
    expect(textOf(tree)).toContain('Pay with gold');
    await pay(tree);
    await until(() => done(tree));
    expect(find(tree, 'request-done').props.body).toContain('You paid 6.25 gold');
  });

  it('goes back to the review when the price fell after it, and pays nothing', async () => {
    gold();
    chain.converters = [converter()];
    const {tree} = await open(await convertible());
    await review(tree);
    chain.price = 1.5;
    await press(tree, 'request-confirm-send');
    await until(() => find(tree, 'request-error'));
    expect(sentCount()).toBe(0);
    await prepared(tree);
    expect(textOf(tree)).toContain('The price changed. Check the payment again.');
    expect(factsOf(tree, 'pay-facts')['They get']).toBe('About 9.375 VRSCTEST');
    expect(textOf(tree)).toContain('The invoice asks for 12.50 VRSCTEST.');
    await press(tree, 'request-confirm');
    expect(find(tree, 'request-confirm-sheet').props.title).toBe('Pay 6.25 gold?');
  });

  it('goes back when the invoice allows no less and the estimate falls a little below it', async () => {
    gold();
    chain.converters = [converter()];
    const {tree} = await open(await asked({slippage: 0}));
    await review(tree);
    chain.price = 1.999;
    await press(tree, 'request-confirm-send');
    await until(() => done(tree) || find(tree, 'request-error'));
    expect(sentCount()).toBe(0);
    await prepared(tree);
    expect(find(tree, 'pay-less')).toBeTruthy();
  });

  it('still pays directly when the conversions cannot be looked up', async () => {
    rich();
    chain.convertersFail = true;
    const {tree} = await open(await convertible());
    await prepared(tree);
    // The RPC class turns a failed request into an answer with an error: no route, and the direct way stays.
    expect(textOf(tree)).toContain('Pay with VRSCTEST');
  });
});

it('burns the amount of a burn invoice, and says what that means', async () => {
  give(USER_ADDRESS, {currency: TOKEN, amount: 1000000000});
  give(USER_ADDRESS, {sats: 1000000});
  const {tree} = await open(await asked({currency: TOKEN, amount: 200000000, to: null, isBurnChangePrice: true}));
  await prepared(tree);
  expect(textOf(tree)).toContain('Request: Burn');
  expect(textOf(tree)).toContain('Nobody receives it');
  expect(find(tree, 'pay-to')).toBeFalsy();
  await press(tree, 'request-confirm');
  expect(find(tree, 'request-confirm-sheet').props.title).toBe('Burn 2 gold?');
  await press(tree, 'request-confirm-send');
  await until(() => done(tree));
  expect(find(tree, 'request-done').props.title).toBe('Burn sent');
  expect(sentCount()).toBe(1);
});

describe('what stops a payment', () => {
  it('a balance that is too low, no funds, and no funds for the fee: each in its own words, with Try again', async () => {
    const hex = await asked();
    let {tree} = await open(hex);
    expect(problemIn(tree)).toMatchObject({title: 'No funds for this invoice', text: 'This invoice asks you to pay 12.50 VRSCTEST. This profile has nothing that can pay it. Add funds, then try again.'});
    // 12.5 is not enough: the fee comes on top.
    give(USER_ADDRESS, {sats: 1250000000});
    await press(tree, 'request-retry');
    await until(() => problemIn(tree)?.title === 'Balance too low');
    expect(problemIn(tree).text).toContain('You have 12.50 VRSCTEST.');
    give(USER_ADDRESS, {sats: 10000});
    await press(tree, 'request-retry');
    await until(() => find(tree, 'pay-with'));
    await prepared(tree);
    give(USER_ADDRESS, {currency: TOKEN, amount: 1000000000});
    chain.utxos = chain.utxos.filter(u => u.currencyvalues);
    ({tree} = await open(await asked({currency: TOKEN, amount: 100000000})));
    expect(problemIn(tree).title).toBe('No funds for the network fee');
    expect(sentCount()).toBe(0);
  });

  it('an expired invoice, also one that ends while the confirm sheet is open', async () => {
    rich();
    expect(problemIn((await open(await asked({expires: HEIGHT - 1}))).tree).title).toBe('Request expired');
    const {tree} = await open(await asked({expires: HEIGHT + 1}));
    await review(tree);
    chain.height = HEIGHT + 2;
    await press(tree, 'request-confirm-send');
    await until(() => problemIn(tree));
    expect(problemIn(tree).title).toBe('Request expired');
    expect(sentCount()).toBe(0);
  });

  it('another network, a blocked address, and no connection', async () => {
    rich();
    const hex = await asked();
    patchAuth({activeAccount: {...world.account, accountHash: 'A', id: 'A', testnetOverrides: {}, keys: {}}});
    expect(problemIn((await open(hex)).tree).title).toBe('Other network');
    resetChain();
    rich();
    patchState({settings: {generalWalletSettings: {addressBlocklist: [{address: SHOP}]}}});
    expect(problemIn((await open(hex)).tree).title).toBe('Blocked address');
    patchState({settings: {generalWalletSettings: {}}});
    world.offline = true;
    const {tree} = await open(hex);
    expect(problemIn(tree).title).toBe('No connection');
    world.offline = false;
    await press(tree, 'request-retry');
    await until(() => find(tree, 'pay-with'));
  });

  it('money that left the address after the review: nothing is paid, and the page says so', async () => {
    rich();
    const {tree} = await open(await asked());
    await review(tree);
    chain.utxos = [];
    await press(tree, 'request-confirm-send');
    await until(() => problemIn(tree));
    expect(problemIn(tree).title).toBe('No funds for this invoice');
    expect(sentCount()).toBe(0);
  });

  it('coins that an unconfirmed transaction holds: the page says to wait', async () => {
    rich();
    const [utxo] = chain.utxos;
    chain.spent.add(`${utxo.txid}:${utxo.outputIndex}`);
    const {tree} = await open(await asked());
    await until(() => find(tree, 'pay-problem'));
    expect(textOf(tree)).toContain('Your last transaction is not confirmed yet. Wait until it is');
    expect(button(tree).disabled).toBe(true);
  });

  it('a network fee above the planned one', async () => {
    rich();
    chain.overpay = 5000000;
    const {tree} = await open(await asked());
    await until(() => find(tree, 'pay-problem'));
    // The preflight itself refuses such a fee (validateCurrencyTransferSpend), before the check of the page.
    expect(textOf(tree)).toContain('Valu Wallet could not prepare a payment with VRSCTEST. Try again, or pay with something else.');
    expect(button(tree).disabled).toBe(true);
  });

  it('a lock while the confirm sheet is open', async () => {
    rich();
    const {tree} = await open(await asked());
    await review(tree);
    patchAuth({sessionEpoch: 2});
    await press(tree, 'request-confirm-send');
    await until(() => find(tree, 'request-error'));
    expect(textOf(tree)).toContain('Nothing was sent.');
    expect(sentCount()).toBe(0);
  });
});

describe('the owner confirms the payment', () => {
  // Opens the confirm sheet, and presses its button while the system prompt stays open. close(answer) ends the prompt.
  const asking = async options => {
    let close;
    phone.prompt.mockImplementation(() => new Promise((resolve, reject) => { close = {with: resolve, off: reject}; }));
    const {tree} = await open(await asked(options));
    await review(tree);
    await press(tree, 'request-confirm-send');
    await until(() => close);
    return {tree, close: async (how, answer) => act(async () => close[how](answer))};
  };
  const cancelled = Object.assign(new Error('User canceled the operation.'), {code: '-128'});
  const shows = tree => find(tree, 'request-confirm-sheet') != null;

  it('Face ID: nothing is signed before it; a double tap gives one prompt and one payment', async () => {
    rich();
    const key = jest.spyOn(require('../testKit').mockAuthBox, 'requestPrivKey');
    const {tree, close} = await asking();
    await press(tree, 'request-confirm-send');
    expect(phone.prompt).toHaveBeenCalledTimes(1);
    expect(phone.prompt.mock.calls[0][1]).toBe('Confirm the payment');
    expect([key.mock.calls.length, chain.offered.length]).toEqual([0, 0]);
    // Not the password too.
    expect(find(tree, 'confirm-user-sheet')).toBeUndefined();
    await close('with', {password: 'pw'});
    await until(() => done(tree));
    expect([phone.prompt.mock.calls.length, chain.offered.length]).toEqual([1, 1]);
  });

  it('a closed prompt pays nothing and keeps the confirm sheet, also with an amount and a recipient that were typed', async () => {
    rich();
    phone.prompt.mockRejectedValueOnce(cancelled);
    const {tree} = await open(await asked({amount: null, to: null}));
    await type(tree, 'pay-amount-field', '3.5');
    await type(tree, 'pay-to-field', ALICE.fqn);
    await review(tree);
    await press(tree, 'request-confirm-send');
    await until(() => !find(tree, 'request-confirm-send').props.loading);
    expect(chain.offered).toEqual([]);
    expect(find(tree, 'request-confirm-sheet').props.title).toBe('Pay 3.50 VRSCTEST?');
    await press(tree, 'request-confirm-send');
    await until(() => done(tree));
    expect(paidIn(sentTx())[ALICE.iAddress]).toEqual({[TESTNET]: 350000000});
  });

  it('a prompt that fails says so on the page, which can still pay', async () => {
    rich();
    phone.prompt.mockRejectedValueOnce(Object.assign(new Error('lockout'), {code: '-8'}));
    const {tree} = await open(await asked());
    await pay(tree);
    await until(() => find(tree, 'request-error'));
    expect(textOf(tree)).toContain('Too many wrong tries.');
    expect(chain.offered).toEqual([]);
    await pay(tree);
    await until(() => done(tree));
    expect(sentCount()).toBe(1);
  });

  it('without Face ID the Valu password, in the place of the confirm sheet: a cancel brings that back, a wrong one does not pay', async () => {
    rich();
    patchAuth({activeAccount: {...require('../testKit').mockStore.getState().authentication.activeAccount, biometry: false}});
    const {tree} = await open(await asked());
    await pay(tree);
    await until(() => find(tree, 'confirm-user-sheet'));
    expect([shows(tree), phone.prompt.mock.calls.length]).toEqual([false, 0]);
    await press(tree, 'confirm-user-cancel');
    await until(() => shows(tree) && !find(tree, 'request-confirm-send').props.loading);
    await press(tree, 'request-confirm-send');
    await until(() => find(tree, 'confirm-user-sheet'));
    await type(tree, 'confirm-user-input', 'wrong');
    await press(tree, 'confirm-user-submit');
    await wait(() => textOf(tree).includes('This password is not right.')); // it answers after a delay
    expect(chain.offered).toEqual([]);
    await type(tree, 'confirm-user-input', 'pw');
    await press(tree, 'confirm-user-submit');
    await until(() => done(tree));
    expect(sentCount()).toBe(1);
  });

  it('a lock or another profile while the prompt is open: the right face pays nothing', async () => {
    rich();
    const {tree, close} = await asking();
    patchAuth({sessionEpoch: 2});
    await close('with', {password: 'pw'});
    await until(() => find(tree, 'request-error'));
    expect(textOf(tree)).toContain('The profile changed. Nothing was sent.');
    expect(chain.offered).toEqual([]);
  });

  it('a price that falls while the prompt is open is not paid: the page shows it again', async () => {
    give(USER_ADDRESS, {currency: TOKEN, amount: 1000000000});
    give(USER_ADDRESS, {sats: 1000000});
    chain.converters = [{[BASKET]: {currencyid: BASKET, systemid: TESTNET}, fullyqualifiedname: 'basket', lastnotarization: {currencyid: BASKET}, sourceamounts: {[TOKEN]: 6.25}}];
    const {tree, close} = await asking({slippage: 500000});
    chain.price = 1.9;
    await close('with', {password: 'pw'});
    await until(() => find(tree, 'request-error'));
    expect(textOf(tree)).toContain('The price changed. Check the payment again.');
    expect(chain.offered).toEqual([]);
  });
});

describe('never twice', () => {
  it('a reply that was lost after the network took it: it is found, and the payment is done', async () => {
    rich();
    chain.onSend = n => (n === 1 ? 'after' : null);
    const {tree} = await open(await asked());
    await pay(tree);
    await until(() => done(tree));
    expect(sentCount()).toBe(1);
    expect(chain.offered).toHaveLength(1);
  });

  it('a send that never arrived goes out again as the same transaction', async () => {
    rich();
    chain.onSend = n => (n === 1 ? 'before' : null);
    const {tree} = await open(await asked());
    await pay(tree);
    await until(() => done(tree));
    expect(sentCount()).toBe(1);
  });

  it.each([['the sheet was closed', closeSheets], ['the app was restarted', restart]])('a result that is not known: %s, and Try again goes on with the same payment', async (name, leaveAndCome) => {
    rich();
    chain.onSend = () => 'after';
    chain.lookupFails = true;
    const hex = await asked();
    const first = await open(hex);
    await pay(first.tree);
    await until(() => problemIn(first.tree));
    expect(problemIn(first.tree)).toMatchObject({title: 'Payment not confirmed'});
    expect(problemIn(first.tree).text).toContain('12.50 VRSCTEST');
    const [paid] = Object.keys(chain.txs);
    await first.leave();
    await leaveAndCome();
    expect(requests.openRequests()).toHaveLength(1);
    // Kept: the signed payment, never a key.
    expect(JSON.stringify(world.file)).not.toContain('privkey');
    chain.lookupFails = false;
    const {tree} = await open(hex);
    expect(problemIn(tree).title).toBe('Payment not confirmed');
    expect(find(tree, 'request-confirm')).toBeFalsy();
    await press(tree, 'request-retry');
    await until(() => done(tree));
    expect(Object.keys(chain.txs)).toEqual([paid]);
    // The user confirmed that payment before.
    expect(phone.prompt).toHaveBeenCalledTimes(1);
    expect(find(tree, 'request-done').props.body).toContain('You paid 12.50 VRSCTEST');
    expect(requests.progressOf(hex)).toBeNull();
  });

  it('a payment that waits in the file goes out as it was signed, also when the balance is different now', async () => {
    rich();
    chain.onSend = () => 'before';
    chain.lookupFails = true;
    const hex = await asked();
    const first = await open(hex);
    await pay(first.tree);
    await until(() => problemIn(first.tree));
    expect(sentCount()).toBe(0);
    await restart();
    chain.onSend = null;
    chain.lookupFails = false;
    give(USER_ADDRESS, {sats: 5000000000});
    const funded = chain.funded;
    const {tree} = await open(hex);
    await press(tree, 'request-retry');
    await until(() => done(tree));
    expect(sentCount()).toBe(1);
    expect(chain.funded).toBe(funded); // no second transaction was made
  });

  it('a payment with no known result goes on after the invoice has ended: no new invoice is needed', async () => {
    rich();
    chain.onSend = () => 'after';
    chain.lookupFails = true;
    const hex = await asked({expires: HEIGHT + 5});
    const first = await open(hex);
    await pay(first.tree);
    await until(() => problemIn(first.tree));
    await restart();
    chain.height = HEIGHT + 10;
    chain.lookupFails = false;
    const {tree} = await open(hex);
    expect(problemIn(tree).title).toBe('Payment not confirmed');
    await press(tree, 'request-retry');
    await until(() => done(tree));
    expect(sentCount()).toBe(1);
  });

  it('a payment that can never confirm any more is let go only with proof', async () => {
    rich();
    chain.onSend = () => 'before';
    chain.lookupFails = true;
    const hex = await asked();
    const first = await open(hex);
    await pay(first.tree);
    await until(() => problemIn(first.tree));
    await restart();
    chain.onSend = null;
    chain.lookupFails = false;
    chain.height = HEIGHT + 500; // past the last block of the transaction
    const spent = chain.utxos;
    chain.utxos = [];
    const {tree} = await open(hex);
    await press(tree, 'request-retry');
    await until(() => !find(tree, 'request-retry')?.props.loading);
    // What it wanted to spend is gone: it may have been paid. It stays open.
    expect(problemIn(tree).title).toBe('Payment not confirmed');
    chain.utxos = spent;
    await press(tree, 'request-retry');
    await until(() => find(tree, 'pay-with'));
    expect(textOf(tree)).toContain('This payment did not go out. Nothing was paid.');
    await pay(tree);
    await until(() => done(tree));
    expect(sentCount()).toBe(1);
  });

  it('a payment that the network refuses was not paid, and can be tried again', async () => {
    rich();
    const {tree} = await open(await asked());
    await review(tree);
    const [utxo] = chain.utxos;
    // Spent by somebody else after the last look, on the way to the network.
    chain.onSend = () => void chain.spent.add(`${utxo.txid}:${utxo.outputIndex}`);
    await press(tree, 'request-confirm-send');
    await until(() => find(tree, 'request-error'));
    expect(textOf(tree)).toContain('This payment did not go out. Nothing was paid.');
    expect(sentCount()).toBe(0);
    chain.onSend = null;
    chain.spent.clear();
    await pay(tree);
    await until(() => done(tree));
    expect(sentCount()).toBe(1);
  });

  it('nothing goes out when the payment cannot be written down first', async () => {
    rich();
    const {tree} = await open(await asked());
    await review(tree);
    world.fileFails = true;
    await press(tree, 'request-confirm-send');
    await until(() => find(tree, 'request-error'));
    expect(chain.offered).toEqual([]);
  });

  const TXID = 'ab'.repeat(32);
  const keptStep = step => requests.changeProgress(step.hex, () => ({identityKey: null, steps: {'0:pay': step.data}}));
  it('the app closed right after the payment: the next look shows the result, and pays nothing', async () => {
    rich();
    const hex = await asked();
    await keptStep({hex, data: {choice: {}, state: 'sent', value: {txid: TXID, words: {paid: '12.50 VRSCTEST', to: SHOP, arrives: '1 to 5 minutes', burn: false}}}});
    await restart();
    const {tree} = await open(hex);
    await until(() => done(tree));
    expect(find(tree, 'request-done').props.title).toBe('Payment sent');
    expect(chain.offered).toEqual([]);
    expect(requests.progressOf(hex)).toBeNull();
  });

  it('the app closed before the payment was signed: nothing went out, so it can be paid', async () => {
    rich();
    const hex = await asked();
    await keptStep({hex, data: {choice: {}, state: 'started', by: 'an earlier run of the app'}});
    await restart();
    const {tree} = await open(hex);
    await pay(tree);
    await until(() => done(tree));
    expect(sentCount()).toBe(1);
  });

  it('a sheet that was open while another one paid the same invoice does not pay it again without a word', async () => {
    rich();
    rich();
    const hex = await asked({}, {});
    const [a, b] = [await open(hex), await open(hex)];
    await review(a.tree);
    await review(b.tree);
    await press(a.tree, 'request-confirm-send');
    await until(() => done(a.tree));
    chain.utxos = chain.utxos.filter(u => !chain.spent.has(`${u.txid}:${u.outputIndex}`));
    await press(b.tree, 'request-confirm-send');
    await until(() => done(b.tree) || (find(b.tree, 'request-error') && find(b.tree, 'pay-with')));
    expect(sentCount()).toBe(1);
    expect(textOf(b.tree)).toContain('You paid this request before, on ');
  });

  it('a payment that was signed but never handed over does not go out later: the user looks at it again', async () => {
    rich();
    const hex = await asked({expires: HEIGHT + 5});
    const first = await open(hex);
    await review(first.tree);
    // The file takes the reservation and the signed payment; then the app is gone.
    let writes = 0;
    world.onFile = () => { writes += 1; if (writes > 2) throw new Error('the app is gone'); };
    await press(first.tree, 'request-confirm-send');
    await until(() => problemIn(first.tree) || find(first.tree, 'request-error'));
    world.onFile = null;
    await restart();
    expect(requests.progressOf(hex).steps['0:pay'].value.batch.transactions[0].broadcastAttempted).toBeUndefined();
    chain.height = HEIGHT + 10;
    const {tree} = await open(hex);
    if (find(tree, 'request-retry')) await press(tree, 'request-retry');
    await until(() => problemIn(tree)?.title === 'Request expired');
    expect(chain.offered).toEqual([]);
  });

  // Kept by an earlier look: a payment whose reply was lost. Returns the link.
  const lostPayment = async (hex, how = 'after') => {
    chain.onSend = () => how;
    chain.lookupFails = true;
    const first = await open(hex);
    await pay(first.tree);
    await until(() => problemIn(first.tree));
    await restart();
    chain.onSend = null;
    chain.lookupFails = false;
    return hex;
  };

  it('a sheet with an old saved payment cannot let go of the newer one of another sheet', async () => {
    rich();
    rich();
    const hex = await lostPayment(await asked(), 'before');
    const [a, b] = [await open(hex), await open(hex)];
    // Sheet a proves that the old one is over, and pays anew; that reply is lost.
    chain.height = HEIGHT + 500;
    await press(a.tree, 'request-retry');
    await until(() => find(a.tree, 'pay-with'));
    chain.onSend = () => 'after';
    chain.lookupFails = true;
    await pay(a.tree);
    await until(() => problemIn(a.tree));
    expect(sentCount()).toBe(1);
    const newer = JSON.stringify(requests.progressOf(hex).steps['0:pay'].value);
    chain.lookupFails = false;
    chain.onSend = null;
    await press(b.tree, 'request-retry');
    await until(() => !find(b.tree, 'request-retry')?.props.loading);
    expect(JSON.stringify(requests.progressOf(hex)?.steps['0:pay']?.value)).toBe(newer);
    expect(sentCount()).toBe(1);
  });

  it('a sheet with an earlier copy of the saved payment does not let go of one that was handed over since', async () => {
    rich();
    rich();
    const hex = await asked();
    const first = await open(hex);
    await review(first.tree);
    // Signed and written down; the app closes before the handover.
    let writes = 0;
    world.onFile = () => { writes += 1; if (writes > 2) throw new Error('the app is gone'); };
    await press(first.tree, 'request-confirm-send');
    await until(() => problemIn(first.tree) || find(first.tree, 'request-error'));
    world.onFile = null;
    const saved = requests.progressOf(hex);
    await restart();
    const {tree} = await open(hex);
    // Meanwhile another sheet handed it over, and its reply was lost.
    const step = saved.steps['0:pay'];
    const gone = {...step.value, batch: {...step.value.batch, transactions: step.value.batch.transactions.map(t => ({...t, broadcastAttempted: true}))}};
    await requests.changeProgress(hex, () => ({...saved, steps: {'0:pay': {...step, value: gone}}}));
    chain.lookupFails = true;
    await press(tree, 'request-retry');
    await until(() => !find(tree, 'request-retry')?.props.loading);
    expect(requests.progressOf(hex)?.steps['0:pay']?.value?.batch.transactions[0].broadcastAttempted).toBe(true);
    expect(problemIn(tree)?.title).toBe('Payment not confirmed');
  });

  it('a node that is still catching up proves nothing', async () => {
    rich();
    const hex = await lostPayment(await asked(), 'before');
    // The check of the signature takes no answer from such a node either: the payment stays kept.
    chain.height = HEIGHT + 500;
    chain.blocks = HEIGHT;
    const early = await open(hex);
    expect(problemIn(early.tree)?.title).toBe('Could not check this request');
    await closeSheets();
    chain.blocks = null;
    const {tree} = await open(hex);
    expect(problemIn(tree)?.title).toBe('Payment not confirmed');
    chain.blocks = HEIGHT;
    chain.onSend = () => 'before';
    await press(tree, 'request-retry');
    await until(() => !find(tree, 'request-retry')?.props.loading);
    expect(problemIn(tree)?.title).toBe('Payment not confirmed');
  });

  it('an invoice that ends while the payment is signed is not paid', async () => {
    rich();
    const hex = await asked({expires: HEIGHT + 1});
    const {tree} = await open(hex);
    await review(tree);
    world.onFile = () => { chain.height = HEIGHT + 2; };
    await press(tree, 'request-confirm-send');
    await until(() => problemIn(tree));
    expect(problemIn(tree).title).toBe('Request expired');
    expect(chain.offered).toEqual([]);
    expect(requests.progressOf(hex)).toBeNull();
  });

  it('the last look at the height is a new one, right before the handover', async () => {
    rich();
    const VrpcProvider = require('../../../utils/vrpc/vrpcInterface').default;
    const hex = await asked({expires: HEIGHT + 1});
    const {tree} = await open(hex);
    await review(tree);
    // The cache of the app as it is, with an answer of a moment ago; the invoice ends at the last write.
    const own = VrpcProvider.getLastNetworkResponseTime;
    VrpcProvider.getLastNetworkResponseTime = () => Date.now();
    let writes = 0;
    world.onFile = () => { writes += 1; if (writes === 3) chain.height = HEIGHT + 2; };
    await press(tree, 'request-confirm-send');
    await until(() => done(tree) || problemIn(tree) || find(tree, 'request-error'));
    VrpcProvider.getLastNetworkResponseTime = own;
    expect(chain.offered).toEqual([]);
    expect(problemIn(tree)?.title).toBe('Request expired');
    expect(requests.progressOf(hex)).toBeNull();
  });

  it('an invoice that ended is not paid by a retry either, also when the mark of the attempt stays in the file', async () => {
    rich();
    const hex = await asked({expires: HEIGHT + 1});
    const {tree} = await open(hex);
    await review(tree);
    let writes = 0;
    world.onFile = () => {
      writes += 1;
      if (writes === 3) chain.height = HEIGHT + 2; // the write of the mark
      if (writes > 3) throw new Error('no space');
    };
    await press(tree, 'request-confirm-send');
    await until(() => done(tree) || problemIn(tree) || find(tree, 'request-error'));
    world.onFile = null;
    expect(chain.offered).toEqual([]);
    await restart();
    const again = await open(hex);
    if (find(again.tree, 'request-retry')) await press(again.tree, 'request-retry');
    await until(() => !find(again.tree, 'request-retry')?.props.loading);
    expect(done(again.tree)).toBe(false);
    expect(chain.offered).toEqual([]);
  });

  it('a lock before the payment was signed: after the unlock it can be paid', async () => {
    rich();
    const hex = await asked();
    const {tree} = await open(hex);
    await review(tree);
    world.onFile = () => patchAuth({sessionEpoch: 2});
    await press(tree, 'request-confirm-send');
    await until(() => find(tree, 'request-error') || problemIn(tree));
    world.onFile = null;
    scope = {...scope, sessionEpoch: 2};
    await restart();
    const again = await open(hex);
    await pay(again.tree);
    await until(() => done(again.tree));
    expect(sentCount()).toBe(1);
  });

  it('two sheets of one request pay once', async () => {
    rich();
    const hex = await asked();
    const [a, b] = [await open(hex), await open(hex)];
    await review(a.tree);
    await review(b.tree);
    await act(async () => {
      find(a.tree, 'request-confirm-send').props.onPress();
      find(b.tree, 'request-confirm-send').props.onPress();
    });
    await until(() => [a, b].every(({tree}) => problemIn(tree) || done(tree) || find(tree, 'request-error')));
    expect(sentCount()).toBe(1);
  });

  it('an invoice with no number and no end can be paid again, and says when it was paid', async () => {
    rich();
    // The bytes of the wallet's own Request amount: the same for the same amount and address.
    const hex = await asked({}, {});
    const first = await open(hex);
    expect(find(first.tree, 'pay-before')).toBeFalsy();
    await pay(first.tree);
    await until(() => done(first.tree));
    chain.utxos = [];
    rich();
    // The warning does not go with the Activity row of that payment.
    for (let n = 0; n < requests.KEEP_SHARED_MAX; n += 1) requests.rememberAnswered(`aa${String(n).padStart(4, '0')}`, {requester: 'x@', line: 'You signed in'});
    await restart();
    const {tree} = await open(hex);
    await prepared(tree);
    expect(textOf(tree)).toContain('You paid this request before, on ');
    await press(tree, 'request-confirm');
    expect(find(tree, 'request-confirm-sheet').props.body).toContain('This pays it again.');
    await press(tree, 'request-confirm-send');
    await until(() => done(tree));
    expect(sentCount()).toBe(2);
  });
});

describe('sign in and pay in one link', () => {
  const {BOB, readAnswer, signInDetail} = require('../testKit');
  const both = async (invoiceOptions, signInOptions) => hexOf(await signedRequest({details: [signInDetail(signInOptions), detailOf(invoiceOptions)]}));
  const signInThenPay = async tree => {
    for (const words of ['Request: 2 steps', '1. Sign in', '2. Pay']) expect(textOf(tree)).toContain(words);
    expect(button(tree).label).toBe('Sign in and continue');
    await press(tree, 'request-confirm');
    await until(() => find(tree, 'pay-with'));
    // Nothing goes to the requester before the payment.
    expect([world.posts.length, sentCount()]).toEqual([0, 0]);
    await pay(tree);
  };
  const oneReplyOf = async who => {
    const {response, valid, signer} = await readAnswer(world.posts.at(-1).body);
    expect([valid, signer, response.details.length, response.signature.version.toNumber()]).toEqual([true, who.iAddress, 1, 1]);
  };

  it('shows the steps, pays once and sends one reply', async () => {
    rich();
    const hex = await both();
    const {tree} = await open(hex);
    expect(requests.openRequests()).toMatchObject([{kind: 'steps', body: 'Asks you to sign in and then pay'}]);
    await signInThenPay(tree);
    await until(() => done(tree));
    expect([world.posts.length, sentCount()]).toEqual([1, 1]);
    await oneReplyOf(ALICE);
    expect(find(tree, 'request-done').props.title).toBe('All steps done');
    expect(find(tree, 'request-done').props.body).toContain(`You signed in as alice.VRSCTEST@. You paid 12.50 VRSCTEST to ${SHOP}.`);
    const txid = find(tree, 'request-tx-id-copy').props.value;
    await restart();
    const {tree: later} = await open(hex);
    expect(problemIn(later).title).toBe('Already answered');
    // What was paid for it is still named.
    expect(find(later, 'request-tx-id-copy').props.value).toBe(txid);
  });

  it('the requester has an answer already (HTTP 409): a later look still names the payment', async () => {
    rich();
    const hex = await both();
    world.onPost = () => { throw Object.assign(new Error('Request failed with status code 409'), {response: {status: 409}}); };
    const {tree} = await open(hex);
    await signInThenPay(tree);
    await until(() => problemIn(tree));
    expect(problemIn(tree).title).toBe('Already answered');
    const txid = find(tree, 'request-tx-id-copy').props.value;
    await restart();
    const {tree: later} = await open(hex);
    expect(problemIn(later).title).toBe('Already answered');
    expect(find(later, 'request-tx-id-copy').props.value).toBe(txid);
    expect(sentCount()).toBe(1);
  });

  it('a request with no address for the answer: the result never says that nothing was sent', async () => {
    rich();
    const {tree} = await open(hexOf(await signedRequest({details: [signInDetail(), detailOf()], uri: null})));
    await signInThenPay(tree);
    await until(() => done(tree));
    const {body} = find(tree, 'request-done').props;
    expect(body).toContain('You paid 12.50 VRSCTEST');
    expect(body).toMatch(/so the signed answer was not sent\.$/);
    expect(body).not.toContain('nothing was sent');
  });

  it('the app closed after the payment and before the reply: only the reply goes out, once', async () => {
    rich();
    const hex = await both();
    world.onPost = () => { throw Object.assign(new Error('Network Error'), {isAxiosError: true, code: 'ERR_NETWORK'}); };
    const first = await open(hex);
    await signInThenPay(first.tree);
    await until(() => problemIn(first.tree));
    expect(problemIn(first.tree)).toMatchObject({title: 'Answer not delivered', text: expect.stringContaining('What you approved before went through. Valu Wallet does not do it again.')});
    expect(sentCount()).toBe(1);
    await restart();
    world.onPost = null;
    world.posts.length = 0;
    const {tree} = await open(hex);
    expect(problemIn(tree).title).toBe('Answer not delivered');
    await press(tree, 'request-retry');
    await until(() => done(tree));
    expect([world.posts.length, sentCount(), chain.offered.length]).toEqual([1, 1, 1]);
    await oneReplyOf(ALICE);
  });

  it('the app closed while the result of the payment was open: the same payment goes on, then the reply', async () => {
    rich();
    const hex = await both();
    chain.onSend = () => 'after';
    chain.lookupFails = true;
    const first = await open(hex);
    await signInThenPay(first.tree);
    await until(() => problemIn(first.tree));
    expect(problemIn(first.tree).title).toBe('Payment not confirmed');
    expect(find(first.tree, 'request-tx-id-copy').props.value).toBe(Object.keys(chain.txs)[0]);
    expect(world.posts).toHaveLength(0);
    await restart();
    chain.onSend = null;
    chain.lookupFails = false;
    const {tree} = await open(hex);
    expect(problemIn(tree).title).toBe('Payment not confirmed');
    await press(tree, 'request-retry');
    await until(() => done(tree));
    expect([world.posts.length, sentCount()]).toEqual([1, 1]);
    await oneReplyOf(ALICE);
  });

  it('nothing is paid when the sign-in ends while the payment is signed', async () => {
    rich();
    const {tree} = await open(await both());
    await press(tree, 'request-confirm');
    await until(() => find(tree, 'pay-with'));
    await review(tree);
    // The step is reserved with the first write; the signed payment is the second one.
    const now = Date.now();
    let writes = 0;
    world.onFile = () => { writes += 1; if (writes === 2) jest.spyOn(Date, 'now').mockImplementation(() => now + 3600000 + (global.performance.now() % 1000)); };
    await press(tree, 'request-confirm-send');
    await until(() => problemIn(tree) && !find(tree, 'request-loading'));
    expect(writes).toBeGreaterThan(1);
    expect([sentCount(), chain.offered.length, world.posts.length]).toEqual([0, 0, 0]);
    expect(problemIn(tree).title).toBe('Request expired');
  });

  // Signed and written down, never sent. mark: the step before the handover was written too.
  const signedOnly = async mark => {
    rich();
    const hex = await both();
    const {tree} = await open(hex);
    await press(tree, 'request-confirm');
    await until(() => find(tree, 'pay-with'));
    let writes = 0;
    world.onFile = () => { writes += 1; if (writes > 2) throw new Error('the app is gone'); };
    await pay(tree);
    await until(() => problemIn(tree) || find(tree, 'request-error'));
    world.onFile = null;
    const saved = requests.progressOf(hex);
    const step = saved.steps['1:pay'];
    const batch = {...step.value.batch, transactions: step.value.batch.transactions.map(t => ({...t, broadcastAttempted: mark}))};
    await requests.changeProgress(hex, () => ({...saved, steps: {...saved.steps, '1:pay': {...step, value: {...step.value, batch}}}}));
    await restart();
    return hex;
  };

  it('the app closed between the mark and the handover: after the end of the sign-in the payment does not go out', async () => {
    const hex = await signedOnly(true);
    const now = Date.now();
    jest.spyOn(Date, 'now').mockImplementation(() => now + 3600000 + (global.performance.now() % 1000));
    const {tree} = await open(hex);
    expect(problemIn(tree).title).toBe('Payment not confirmed');
    await press(tree, 'request-retry');
    await until(() => !find(tree, 'request-retry')?.props.loading);
    expect(problemIn(tree).title).toBe('Payment not confirmed');
    expect([sentCount(), chain.offered.length, world.posts.length]).toEqual([0, 0, 0]);
  });

  it('the same while the sign-in still counts: that same payment goes out, once', async () => {
    const hex = await signedOnly(true);
    const {tree} = await open(hex);
    await press(tree, 'request-retry');
    await until(() => done(tree));
    expect([sentCount(), world.posts.length]).toEqual([1, 1]);
  });

  it('a sheet of an earlier session does not take away what a newer one reserved', async () => {
    const {createRun} = require('../runRequest');
    const claimLike = {id: 'pay', resumes: true};
    const hex = await both();
    const newer = {choice: {}, state: 'started', by: 'newer', id: 'newer/1'};
    // The older sheet reserves; before its end the newer one has the step.
    claimLike.answer = async ({broadcast}) =>
      broadcast(async () => {
        await requests.changeProgress(hex, () => ({identityKey: 'x', steps: {'0:pay': newer}}));
        throw Object.assign(new Error('late'), {code: 'NOT_SENT'});
      });
    const run = createRun({hex, owner: 'A', steps: [{type: claimLike, index: 0}], session: 1});
    await expect(run.answer(0, {args: {choice: {}}, identityKey: 'x', assertActive: () => {}})).rejects.toBeTruthy();
    expect(requests.progressOf(hex).steps['0:pay']).toEqual(newer);
    // And with its session over it reserves nothing.
    const over = () => { throw Object.assign(new Error('gone'), {code: 'SESSION_CHANGED'}); };
    const late = createRun({hex, owner: 'A', steps: [{type: claimLike, index: 0}], session: 1});
    await expect(late.answer(0, {args: {choice: {}}, identityKey: 'x', assertActive: over})).rejects.toMatchObject({code: 'SESSION_CHANGED'});
    expect(requests.progressOf(hex).steps['0:pay']).toEqual(newer);
  });

  it('the ID of the sign-in signs the reply, whatever the lookups after it find', async () => {
    rich();
    world.linked = [ALICE, BOB];
    const {tree} = await open(await both());
    await press(tree, 'request-confirm');
    await until(() => find(tree, 'pay-with'));
    expect(find(tree, 'request-id')).toBeUndefined();
    await pay(tree);
    await until(() => done(tree));
    await oneReplyOf(ALICE);
  });

  it('a sign-in that ends after the payment says that the payment went through, and never pays again', async () => {
    rich();
    const hex = await both({}, {expires: Math.floor(Date.now() / 1000) + 600});
    world.onPost = () => { throw Object.assign(new Error('500'), {response: {status: 500}}); };
    const first = await open(hex);
    await signInThenPay(first.tree);
    await until(() => problemIn(first.tree));
    await restart();
    const now = Date.now();
    jest.spyOn(Date, 'now').mockImplementation(() => now + 3600000 + (global.performance.now() % 1000));
    const {tree} = await open(hex);
    await until(() => problemIn(tree));
    expect(problemIn(tree)).toMatchObject({title: 'Answer not delivered', text: expect.stringMatching(/expired before the answer went out.*went through/)});
    expect(find(tree, 'request-retry')).toBeFalsy();
    expect(find(tree, 'request-tx-id-copy').props.value).toBe(Object.keys(chain.txs)[0]);
    expect(sentCount()).toBe(1);
  });

  describe('a payment whose result was lost, next to data to sign', () => {
    const {DataPacketRequestDetails, DataPacketRequestOrdinalVDXFObject} = require('verus-typescript-primitives');
    const signData = require('../types/signData').default;
    afterEach(() => { delete signData.check; });
    const lost = async () => {
      rich();
      const packet = new DataPacketRequestOrdinalVDXFObject({data: new DataPacketRequestDetails({flags: DataPacketRequestDetails.FLAG_FOR_USERS_SIGNATURE, signableObjects: ['Hello']})});
      const hex = hexOf(await signedRequest({details: [signInDetail(), packet, detailOf({})]}));
      chain.onSend = () => 'after';
      chain.lookupFails = true;
      const {tree} = await open(hex);
      await press(tree, 'request-confirm');
      await until(() => find(tree, 'request-headline').props.children === 'Request: Sign 1 item' || button(tree)?.label === 'Sign 1 item');
      await press(tree, 'request-confirm');
      await until(() => find(tree, 'pay-with'));
      await pay(tree);
      await until(() => problemIn(tree));
      expect(problemIn(tree).title).toBe('Payment not confirmed');
      await restart();
      chain.onSend = null;
      chain.lookupFails = false;
      return hex;
    };
    const txid = () => Object.keys(chain.txs)[0];

    it('the check of another step does not hide it, and its refusal says that the payment went through', async () => {
      const hex = await lost();
      const {problemError} = require('../problems');
      signData.check = async () => { throw problemError({final: false, title: 'No credential for this request', text: 'No credential answers this request. Nothing was sent.'}); };
      const {tree} = await open(hex);
      expect(problemIn(tree).title).toBe('Payment not confirmed');
      expect(find(tree, 'request-tx-id-copy').props.value).toBe(txid());
      await press(tree, 'request-retry');
      await until(() => done(tree) || problemIn(tree)?.title !== 'Payment not confirmed');
      const refused = {title: 'Answer not delivered', text: expect.stringMatching(/^No credential answers this request\. The answer was not sent\..*went through/)};
      expect(problemIn(tree)).toMatchObject(refused);
      // The checks that waited for the payment run before a reply leaves.
      expect([sentCount(), world.posts.length]).toEqual([1, 0]);
      await closeSheets();
      const later = await open(hex);
      expect(problemIn(later.tree)).toMatchObject(refused);
      delete signData.check;
      await press(later.tree, 'request-retry');
      await until(() => problemIn(later.tree)?.text.startsWith('The answer did not go out yet'));
      await press(later.tree, 'request-retry');
      await until(() => done(later.tree));
      expect([sentCount(), world.posts.length]).toEqual([1, 1]);
    });

    it('it goes on after the sign-in ended, and the page then says what happened', async () => {
      const hex = await lost();
      const now = Date.now();
      jest.spyOn(Date, 'now').mockImplementation(() => now + 3600000 + (global.performance.now() % 1000));
      const {tree} = await open(hex);
      expect(problemIn(tree).title).toBe('Payment not confirmed');
      await press(tree, 'request-retry');
      await until(() => problemIn(tree) && problemIn(tree).title !== 'Payment not confirmed');
      expect(problemIn(tree)).toMatchObject({title: 'Answer not delivered', text: expect.stringMatching(/expired before the answer went out.*went through/)});
      expect(find(tree, 'request-tx-id-copy').props.value).toBe(txid());
      expect([sentCount(), world.posts.length]).toEqual([1, 0]);
    });
  });

  it('a request that ended finishes without its requester, whatever words the steps use', async () => {
    rich();
    const signIn = require('../types/signIn').default;
    const {step} = signIn;
    signIn.step = a => ({...step(a), sub: a.requester.name});
    try {
      const hex = await both({});
      world.onPost = () => { throw Object.assign(new Error('500'), {response: {status: 500}}); };
      const first = await open(hex);
      await signInThenPay(first.tree);
      await until(() => problemIn(first.tree));
      await restart();
      const now = Date.now();
      jest.spyOn(Date, 'now').mockImplementation(() => now + 3600000 + (global.performance.now() % 1000));
      const {tree} = await open(hex);
      await until(() => problemIn(tree));
      expect(problemIn(tree).title).toBe('Answer not delivered');
    } finally {
      signIn.step = step;
    }
  });

  it('an invoice that ended after the payment does not hold back the reply to the sign-in', async () => {
    rich();
    const hex = await both({expires: HEIGHT + 60});
    world.onPost = () => { throw Object.assign(new Error('500'), {response: {status: 500}}); };
    const first = await open(hex);
    await signInThenPay(first.tree);
    await until(() => problemIn(first.tree));
    await restart();
    world.onPost = null;
    world.posts.length = 0;
    chain.height = HEIGHT + 100;
    const {tree} = await open(hex);
    expect(problemIn(tree).title).toBe('Answer not delivered');
    await press(tree, 'request-retry');
    await until(() => done(tree));
    expect([world.posts.length, sentCount()]).toEqual([1, 1]);
    await oneReplyOf(ALICE);
  });
});

describe('the ways to pay', () => {
  const {routesOf} = require('../pay/sources');
  const {viewOf} = require('../pay/invoice');
  const wallet = (coin, network) => ({id: `w-${coin}-${network}`, name: 'Main', network, api_channels: {[require('../../../utils/constants/intervalConstants').API_SEND]: `vrpc.${USER_ADDRESS}.${network}`}});
  const routes = (options, extra = {}) =>
    routesOf({view: viewOf(invoice(options)), definition: {systemid: TESTNET}, coins: [VRSCTEST, TOKEN_COIN], subWallets: {[VRSCTEST.id]: [wallet('v', TESTNET), wallet('v', CHAIN), {id: 'PRIVATE_WALLET', network: TESTNET, api_channels: {}}]}, converters: {}, ...extra}).map(r => [r.network, r.exportTo]);

  it('follow the networks of the invoice', () => {
    // No end and no conversion: a payment from another network is sent on.
    expect(routes()).toEqual([[TESTNET, null], [CHAIN, TESTNET]]);
    expect(routes({systems: [CHAIN]})).toEqual([[TESTNET, null], [CHAIN, null]]);
    expect(routes({expires: 9000})).toEqual([[TESTNET, null]]);
    expect(routes({expires: 9000, systems: [CHAIN]})).toEqual([[TESTNET, null], [CHAIN, null]]);
    expect(routes({slippage: 1000})).toEqual([[TESTNET, null]]);
    expect(routes({systems: [CHAIN], excludesVerusBlockchain: true})).toEqual([[CHAIN, null]]);
    expect(routes({isBurnChangePrice: true, to: null, systems: [CHAIN]})).toEqual([[TESTNET, null]]);
  });
  it('a basket that is the asked currency itself is no route', () => {
    const converter = id => ({[id]: {systemid: TESTNET}, fullyqualifiedname: 'x', lastnotarization: {currencyid: id}, sourceamounts: {[TOKEN]: 1.000000001}});
    const all = routesOf({view: viewOf(invoice({currency: BASKET, slippage: 1000})), definition: {}, coins: [TOKEN_COIN], subWallets: {[TOKEN]: [wallet('t', TESTNET)]}, converters: {[TESTNET]: [converter(BASKET), converter(CHAIN)]}});
    expect(all.map(r => [r.via, r.sats])).toEqual([[null, '100000001'], [CHAIN, '100000001']]);
  });
  it('refuses what the old flow could not do either', () => {
    expect(() => viewOf(invoice({isPreconvert: true}))).toThrow(/not started/);
    expect(() => viewOf(invoice({amount: 0}))).toThrow(/no amount/);
  });
});
it('has a lost reply that looks like one', () => expect(requests.isNetworkFailure(lostReply())).toBe(true));
