// The card backup on the request sheet. Real: the request classes, the checks, the record, its
// encryption, the checks of the card. Faked: the network, the store of the seeds, the NFC chip.
import {act} from 'react-test-renderer';
import {CreateWalletBackupDetails, CreateWalletBackupDetailsOrdinalVDXFObject, CompactIAddressObject, DATA_RESPONSE_VDXF_KEY, DataPacketRequestDetails, DataPacketRequestOrdinalVDXFObject, GenericRequest, SpendableKeyDetailsOrdinalVDXFObject} from 'verus-typescript-primitives';

const PHRASE = `${'abandon '.repeat(23)}art`;
let mockCard;
const mockCheckPin = jest.fn();
const mockMarked = jest.fn();
const mockNfc = {
  isSupported: jest.fn(async () => mockCard.phone !== 'none'),
  isEnabled: jest.fn(async () => mockCard.phone !== 'off'),
  start: jest.fn(async () => {}),
  setAlertMessageIOS: jest.fn(async () => {}),
  cancelTechnologyRequest: jest.fn(async () => mockCard.stop?.()),
  requestTechnology: jest.fn(async () => {
    mockCard.taps += 1;
    if (mockCard.wait) await new Promise((resolve, reject) => { mockCard.stop = () => reject(new Error('cancelled')); });
    if (mockCard.tapError) throw new Error(mockCard.tapError);
    return 'Ndef';
  }),
  ndefHandler: {
    getNdefStatus: jest.fn(async () => ({status: mockCard.readOnly ? 3 : 2, capacity: mockCard.capacity ?? 800})),
    getNdefMessage: jest.fn(async () => {
      if (mockCard.readError && mockCard.writes) throw new Error(mockCard.readError);
      return {ndefMessage: mockCard.bytes?.length ? require('react-native-nfc-manager/ndef-lib').decodeMessage(mockCard.bytes) : []};
    }),
    writeNdefMessage: jest.fn(async bytes => {
      mockCard.writes += 1;
      mockCard.bytes = mockCard.keeps ? mockCard.keeps(bytes) : bytes;
      if (mockCard.writeError) throw new Error(mockCard.writeError);
    }),
  },
};
jest.mock('react-native-nfc-manager', () => ({
  __esModule: true,
  // Read late: this runs before the lines above.
  get default() {
    return mockNfc;
  },
  Ndef: require('react-native-nfc-manager/ndef-lib'),
  NdefStatus: {NotSupported: 1, ReadWrite: 2, ReadOnly: 3},
  NfcAdapter: {},
  NfcTech: {Ndef: 'Ndef', NdefFormatable: 'NdefFormatable'},
  NfcError: {UserCancel: class UserCancel extends Error {}},
}));
jest.mock('../../../utils/asyncStore/authDataStorage', () => ({checkPinForUser: (...a) => mockCheckPin(...a)}));
jest.mock('../../../utils/keychain/biometrics', () => ({getUnlockBiometricPassword: jest.fn()}));
jest.mock('../../../utils/keychain/keychain', () => ({getSupportedBiometryType: jest.fn()}));
jest.mock('../../../utils/keepAwake/keepAwake', () => ({withKeepAwake: fn => fn()}));
jest.mock('../../unlock/deviceLockUnlock', () => ({selectOpenDeviceLock: () => mockCard.deviceLock === true, checkWithDeviceLock: jest.fn()}));
jest.mock('../../state/backupState', () => ({markBackedUp: (...a) => mockMarked(...a)}));
jest.mock('axios', () => require('../testKit').mockAxios);
jest.mock('../../../store', () => ({__esModule: true, default: require('../testKit').mockStore}));
jest.mock('../../../utils/auth/authBox', () => require('../testKit').mockAuthBox);
jest.mock('../../../utils/nativeStore/attestationDataStorage', () => require('../testKit').mockFileStore);
jest.mock('../../../utils/seedCrypt', () => ({decryptkey: (pw, text) => text}));
jest.mock('../../../actions/actions/attestations/dispatchers/attestations', () => require('../testKit').mockAttestations);
jest.mock('../../components/Layout', () => ({BACK_SIZE: 44, BackButton: () => null, SheetConfirmButton: () => null, ErrorText: ({children}) => children ?? null, useRevealOnFocus: () => () => {}}));
jest.mock('../../components/Icon', () => () => null);
// As the real sheet: it says when it is gone.
jest.mock('../../components/Sheet', () => {
  const {useEffect, useRef, createElement} = require('react');
  return props => {
    const was = useRef(false);
    useEffect(() => {
      if (was.current && !props.visible) props.onDismiss?.();
      was.current = props.visible;
    });
    return createElement(require('../testKit').mockSheet, {...props, testID: `fake-${props.testID}`});
  };
});
jest.mock('react-native-safe-area-context', () => ({useSafeAreaInsets: () => ({top: 0, bottom: 0, left: 0, right: 0})}));

import {closeSheets, find, hexOf, mockStore, openSheet as open, patchAuth, press, problemIn, readAnswer, resetWorld, signedRequest, textOf, until, world} from '../testKit';
import * as requests from '../../credentials/credentialRequests';
import {getWalletBackupOrdinalFromTag} from '../../../utils/walletBackup/walletBackupNfc';
import {walletBackupOrdinalToMnemonic} from '../../../utils/walletBackup/walletBackup';

const backupDetail = () => new CreateWalletBackupDetailsOrdinalVDXFObject({data: new CreateWalletBackupDetails({backupType: CreateWalletBackupDetails.NFC_NDEF_BACKUP})});
const shown = (tree, id) => find(tree, id)?.props.visible === true;
const isDone = tree => shown(tree, 'request-done');
const button = tree => find(tree, 'request-confirm').props;
const errorIn = tree => find(tree, 'request-error')?.props.children ?? null;
const type = (tree, id, text) => act(async () => { find(tree, id).props.onChangeText(text); });

let unbind;
let logs;
beforeEach(() => {
  jest.clearAllMocks();
  requests.clearRequests();
  unbind = requests.bindKeptRequests(resetWorld());
  mockCard = {phone: 'on', taps: 0, writes: 0, bytes: null};
  mockMarked.mockResolvedValue(undefined);
  mockCheckPin.mockImplementation(async password => {
    if (password !== 'pw') throw new Error('Incorrect password');
    return {electrum: PHRASE};
  });
  logs = ['log', 'warn', 'error', 'info'].map(k => jest.spyOn(console, k));
});
afterEach(async () => {
  await closeSheets();
  unbind();
  // The secret is nowhere but on the card.
  const said = JSON.stringify(logs.flatMap(l => l.mock.calls)) + JSON.stringify(world.file) + JSON.stringify(requests.openRequests());
  expect(said).not.toContain('abandon');
  logs.forEach(l => l.mockRestore());
});

const openBackup = async (extra = {}) => open(hexOf(await signedRequest({details: [backupDetail()], ...extra})));
// Tap "Write to card" and give the wallet password.
async function write(tree, password = 'pw') {
  await press(tree, 'request-confirm');
  await until(() => shown(tree, 'card-password-sheet'));
  await type(tree, 'card-password', password);
  await press(tree, 'card-password-continue');
}
const phraseOnCard = password => {
  const tag = {ndefMessage: require('react-native-nfc-manager/ndef-lib').decodeMessage(mockCard.bytes)};
  return walletBackupOrdinalToMnemonic({walletBackupOrdinal: getWalletBackupOrdinalFromTag(tag), password});
};
const SLOW = 60000;

it('writes the backup, checks the card, and sends nothing to the requester', async () => {
  const {tree} = await openBackup({requestID: CompactIAddressObject.fromFQN('card@', 'VRSCTEST')});
  const page = textOf(tree);
  for (const words of ['Request: Back up to a card', 'Save this profile on your NFC card.', 'Locked with your password', 'Card data is replaced']) expect(page).toContain(words);
  expect(find(tree, 'backup-profile').props.identity.name).toBe('A');
  expect(button(tree).label).toBe('Write to card');
  await write(tree, 'wrong');
  await until(() => textOf(tree).includes('This password is not right.'));
  expect(mockCard.taps).toBe(0);
  await type(tree, 'card-password', 'pw');
  await press(tree, 'card-password-continue');
  await until(() => shown(tree, 'card-check-sheet'), SLOW);
  expect(isDone(tree)).toBe(false);
  await press(tree, 'card-check');
  await until(() => isDone(tree));
  expect(find(tree, 'request-done').props.title).toBe('Backup written and checked');
  expect(phraseOnCard('pw')).toBe(PHRASE);
  expect(() => phraseOnCard('other')).toThrow();
  expect(mockMarked).toHaveBeenCalledWith('A', 'nfc');
  expect(world.posts).toEqual([]);
  expect(textOf(tree)).not.toContain('abandon');
  expect(requests.sharedActivity()).toMatchObject([{line: 'You backed up this profile to a card'}]);
}, SLOW);

it('takes a password of its own for the card, and then unlocks the phrase by itself', async () => {
  const {tree} = await openBackup();
  await press(tree, 'request-confirm');
  await until(() => shown(tree, 'card-password-sheet'));
  await press(tree, 'card-password-mode');
  await type(tree, 'card-password', 'violet teapot marathon 92');
  expect(find(tree, 'card-password-continue').props.disabled).toBe(true);
  await type(tree, 'card-password-repeat', 'violet teapot marathon 92');
  await press(tree, 'card-password-continue');
  await until(() => shown(tree, 'wallet-auth-sheet'));
  await type(tree, 'wallet-auth-input', 'pw');
  await press(tree, 'wallet-auth-continue');
  await until(() => shown(tree, 'card-check-sheet'), SLOW);
  await press(tree, 'card-check-skip');
  await until(() => isDone(tree));
  expect(find(tree, 'request-done').props.title).toBe('Backup written, not checked');
  expect(phraseOnCard('violet teapot marathon 92')).toBe(PHRASE);
}, SLOW);

describe('a card or phone that cannot do it', () => {
  it('a phone with no NFC has a page that says so', async () => {
    mockCard.phone = 'none';
    const {tree, leave} = await openBackup();
    expect(problemIn(tree)).toMatchObject({title: 'This phone cannot use NFC'});
    await leave();
    expect(requests.openRequests()).toMatchObject([{kind: 'backup'}]);
  });
  it.each([
    ['NFC off', {phone: 'off'}, 'NFC is off'],
    ['a locked card', {readOnly: true}, 'This card cannot hold the backup'],
    ['a card that is too small', {capacity: 40}, 'This card cannot hold the backup'],
    ['no card in time', {tapError: 'Timed out waiting for an NFC card.'}, 'No card found'],
  ])('%s: says what to do, and the user can try again', async (name, card, words) => {
    Object.assign(mockCard, card);
    const {tree} = await openBackup();
    if (card.phone === 'off') expect(textOf(tree)).toContain('Turn on NFC in the settings');
    await write(tree);
    await until(() => errorIn(tree), SLOW);
    expect(errorIn(tree)).toContain(words);
    expect(errorIn(tree)).not.toContain('chip');
    expect(mockMarked).not.toHaveBeenCalled();
    expect(button(tree).loading).toBe(false);
    // The password does not stay for the next try.
    await press(tree, 'request-confirm');
    await until(() => shown(tree, 'card-password-sheet'));
    expect(find(tree, 'card-password').props.value).toBe('');
    await press(tree, 'card-password-cancel');
  }, SLOW);
  it.each([
    ['holds nothing', () => null, false],
    ['holds all of it', bytes => bytes, true],
  ])('a write that stops half way is checked: the card %s', async (name, keeps, good) => {
    Object.assign(mockCard, {keeps, writeError: 'Tag was lost'});
    const {tree} = await openBackup();
    await write(tree);
    await until(() => shown(tree, 'card-check-sheet'), SLOW);
    expect(find(tree, 'card-check-sheet').props).toMatchObject({title: 'Card not checked'});
    expect(find(tree, 'card-check-sheet').props.body).toContain('The write stopped before Valu Wallet could confirm it.');
    await press(tree, 'card-check');
    if (good) await until(() => isDone(tree));
    else {
      await until(() => find(tree, 'card-check-sheet').props.body?.includes('does not hold the new backup'));
      await press(tree, 'card-check-skip');
      await until(() => errorIn(tree));
      expect(errorIn(tree)).toContain('Write it again, or use another card.');
    }
    expect(mockMarked).toHaveBeenCalledTimes(good ? 1 : 0);
  }, SLOW);
  it('never writes over another backup', async () => {
    const {buildWalletBackupOrdinal} = require('../../../utils/walletBackup/walletBackup');
    const {createWalletBackupNdefBytes} = require('../../../utils/walletBackup/walletBackupNfc');
    mockCard.bytes = createWalletBackupNdefBytes(await buildWalletBackupOrdinal({mnemonic: PHRASE, password: null, kdfIters: 0}));
    const {tree} = await openBackup();
    await write(tree);
    await until(() => errorIn(tree), SLOW);
    expect(errorIn(tree)).toContain('This card already holds a backup');
    expect(mockCard.writes).toBe(0);
  }, SLOW);
  it('replaces other data on a card', async () => {
    mockCard.bytes = require('react-native-nfc-manager/ndef-lib').encodeMessage([require('react-native-nfc-manager/ndef-lib').textRecord('my notes')]);
    const {tree} = await openBackup();
    await write(tree);
    await until(() => shown(tree, 'card-check-sheet'), SLOW);
    expect(phraseOnCard('pw')).toBe(PHRASE);
  }, SLOW);
  it('a profile with a second, private seed is not written: a restore would lose it', async () => {
    mockCheckPin.mockResolvedValue({electrum: PHRASE, dlight_private: 'another private seed'});
    const {tree} = await openBackup();
    await write(tree);
    await until(() => problemIn(tree));
    expect(problemIn(tree)).toMatchObject({title: 'The card cannot hold this profile'});
    expect([mockCard.taps, mockCard.writes]).toEqual([0, 0]);
    expect(mockMarked).not.toHaveBeenCalled();
  });
  it('a profile that was not made from 24 words has a page that says so', async () => {
    mockCheckPin.mockResolvedValue({electrum: 'one private key'});
    const {tree} = await openBackup();
    await write(tree);
    await until(() => problemIn(tree));
    expect(problemIn(tree).title).toBe('No recovery phrase to write');
    expect(mockCard.taps).toBe(0);
  });
});

it('does not call a card good when it does not hold what was written', async () => {
  mockCard.keeps = () => null;
  const {tree} = await openBackup();
  await write(tree);
  await until(() => shown(tree, 'card-check-sheet'), SLOW);
  await press(tree, 'card-check');
  await until(() => shown(tree, 'card-check-sheet') && find(tree, 'card-check-sheet').props.title === 'Card not checked');
  expect(find(tree, 'card-check-sheet').props.body).toContain('does not hold the new backup');
  // A later look that fails does not make it good.
  mockCard.tapError = 'Tag was lost';
  await press(tree, 'card-check');
  await until(() => shown(tree, 'card-check-sheet') && find(tree, 'card-check-sheet').props.body.includes('Card not read'));
  await press(tree, 'card-check-skip');
  await until(() => errorIn(tree));
  expect(errorIn(tree)).toContain('Write it again, or use another card.');
  expect(isDone(tree)).toBe(false);
  expect(mockMarked).not.toHaveBeenCalled();
}, SLOW);

it('writes nothing after a cancel or when the profile locks', async () => {
  const {tree} = await openBackup();
  await press(tree, 'request-confirm');
  await until(() => shown(tree, 'card-password-sheet'));
  await press(tree, 'card-password-cancel');
  await until(() => !button(tree).loading);
  expect(errorIn(tree)).toBeFalsy();
  mockCard.wait = true;
  await write(tree);
  await until(() => mockCard.stop, SLOW);
  await act(async () => patchAuth({sessionEpoch: 2}));
  await act(async () => mockCard.stop());
  await until(() => errorIn(tree));
  expect(errorIn(tree)).toContain('The profile changed.');
  expect(mockCard.writes).toBe(0);
}, SLOW);

it('a step next to data to sign: one card, and only the signature goes to the requester', async () => {
  const packet = new DataPacketRequestOrdinalVDXFObject({data: new DataPacketRequestDetails({flags: DataPacketRequestDetails.FLAG_FOR_USERS_SIGNATURE, signableObjects: ['Hello']})});
  const hex = hexOf(await signedRequest({details: [backupDetail(), packet]}));
  let {tree} = await open(hex);
  expect(textOf(tree)).toContain('Your recovery words, locked with a password');
  await press(tree, 'request-confirm');
  await until(() => find(tree, 'backup-rows'));
  await write(tree);
  await until(() => shown(tree, 'card-check-sheet'), SLOW);
  await press(tree, 'card-check');
  await until(() => find(tree, 'sign-items'));
  expect(world.posts).toHaveLength(0);
  // Left here and opened again: the backup is not asked for a second time.
  await closeSheets();
  ({tree} = await open(hex));
  await press(tree, 'request-confirm');
  await until(() => find(tree, 'backup-done-before'));
  expect(button(tree).label).toBe('Continue');
  await press(tree, 'request-confirm');
  await until(() => find(tree, 'sign-items'));
  expect(mockCard.writes).toBe(1);
  await press(tree, 'request-confirm');
  await until(() => isDone(tree));
  expect(world.posts).toHaveLength(1);
  const {response, valid} = await readAnswer(world.posts[0].body);
  expect([valid, response.details.map(d => d.getIAddressKey())]).toEqual([true, [DATA_RESPONSE_VDXF_KEY.vdxfid]]);
}, SLOW);

it('with funds on the card, the backup can be left out', async () => {
  const backup = require('../types/backup').default;
  const request = new GenericRequest({details: [backupDetail(), new SpendableKeyDetailsOrdinalVDXFObject()]});
  const a = {request, detail: request.details[0], index: 0, loaded: {nfc: 'on', done: false}, choice: {}, assertActive: () => {}};
  expect(backup.button(a)).toBe('Write to card');
  expect(backup.button({...a, choice: {skip: true}})).toBe('Continue');
  expect(backup.button({...a, loaded: {nfc: 'none'}})).toBe('Continue');
  await expect(backup.answer({...a, choice: {skip: true}})).resolves.toEqual({details: [], value: {written: false, before: false}, choice: {skip: true, cardWritten: false}});
  // Passed in an earlier look at the request: never a second card by itself, and no backup is claimed without its mark.
  await expect(backup.answer({...a, loaded: null, resumed: true})).resolves.toMatchObject({value: {written: false, before: false}});
  // The mark of the card ends after a day; the choice of the step says it as long as the request goes on.
  await expect(backup.answer({...a, loaded: null, resumed: true, choice: {cardWritten: true}})).resolves.toMatchObject({value: {written: false, before: true}});
  expect(backup.leftOut({value: {written: false, before: false}}).text).toBe('No card was written, so there is no backup from this request.');
  for (const value of [{written: true, checked: true}, {written: false, before: true}]) expect(backup.leftOut({value})).toBeNull();
  expect(backup.doneLine({value: {written: true, checked: false}})).toBe('You backed up this profile to a card, and the card was not checked');
  // Alone, nothing can be left out.
  await expect(backup.answer({...a, request: new GenericRequest({details: [backupDetail()]}), choice: {skip: true}})).rejects.toThrow('Open the backup page');
});

it('a Cancel that comes before the phone waits for a card stops the write and the check', async () => {
  const {checkCard, writeCard} = require('../cardBackup');
  let stop = false;
  const args = {mnemonic: PHRASE, password: 'pw', assertActive: () => {}, isStopped: () => stop};
  // The sheet is on the screen (hold) and the NFC call has not started.
  await expect(writeCard({...args, onStage: () => { stop = true; }})).rejects.toMatchObject({code: 'STOPPED'});
  expect([mockCard.taps, mockCard.writes]).toEqual([0, 0]);
  await expect(checkCard(Buffer.alloc(1), () => true)).resolves.toBe('stopped');
  expect(mockCard.taps).toBe(0);
}, SLOW);

it('no other page opens while the backup is on its way', async () => {
  const {tree} = await openBackup();
  const requester = find(tree, 'request-requester').props.onPress;
  await press(tree, 'request-confirm');
  await until(() => shown(tree, 'card-password-sheet'));
  expect(find(tree, 'request-requester').props.onPress).toBeUndefined();
  await act(async () => requester());
  expect(find(tree, 'backup-rows')).toBeTruthy();
});

describe('a page that goes away while a question closes or the wallet check is open ends the backup', () => {
  const start = async () => {
    const CardBackupSheets = require('../CardBackupSheets').default;
    const {Provider} = require('react-redux');
    const React = require('react');
    const {create} = require('react-test-renderer');
    const ref = React.createRef();
    let tree;
    await act(async () => { tree = create(React.createElement(Provider, {store: mockStore}, React.createElement(CardBackupSheets, {ref}))); });
    return {tree, page: ref.current};
  };
  it.each(['password', 'check'])('%s', async kind => {
    const {tree, page} = await start();
    let answer;
    await act(async () => { answer = kind === 'password' ? page.unlock() : page.askCheck(); });
    // Both in one turn: the sheet has no time to say that it is gone.
    await act(async () => {
      find(tree, kind === 'password' ? 'card-password-cancel' : 'card-check').props.onPress();
      tree.unmount();
    });
    expect(await answer).toBe(kind === 'password' ? null : false);
  });
  it('wallet check', async () => {
    const {tree, page} = await start();
    let answer;
    await act(async () => { answer = page.unlock(); });
    await press(tree, 'card-password-mode');
    await type(tree, 'card-password', 'violet teapot marathon 92');
    await type(tree, 'card-password-repeat', 'violet teapot marathon 92');
    await press(tree, 'card-password-continue');
    await until(() => shown(tree, 'wallet-auth-sheet'));
    await act(async () => tree.unmount());
    expect(await answer).toBeNull();
  });
});
