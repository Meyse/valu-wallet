// Connect app when an action takes longer than the time limit of the sheet. Real and faked parts: as in
// connectApp.unit.test.js.
import {act} from 'react-test-renderer';

jest.mock('../delivery', () => ({...jest.requireActual('../delivery'), SEND_TIME_LIMIT_MS: 400}));
jest.mock('axios', () => require('../testKit').mockAxios);
jest.mock('../../../store', () => ({__esModule: true, default: require('../testKit').mockStore}));
jest.mock('../../../utils/auth/authBox', () => require('../chainKit').mockAuthBox);
jest.mock('../../../utils/asyncStore/serviceStoredDataStorage', () => require('../chainKit').mockServiceStorage);
jest.mock('react-native-verus', () => require('../chainKit').mockSapling);
jest.mock('../../../utils/nativeStore/attestationDataStorage', () => require('../testKit').mockFileStore);
jest.mock('../../../utils/seedCrypt', () => ({decryptkey: (pw, text) => text, encryptkey: async (pw, text) => text}));
jest.mock('../../../actions/actions/attestations/dispatchers/attestations', () => require('../testKit').mockAttestations);
jest.mock('../../components/Layout', () => ({BACK_SIZE: 44, BackButton: () => null, SheetConfirmButton: () => null, useRevealOnFocus: () => () => {}}));
jest.mock('../../components/Icon', () => () => null);
jest.mock('../../components/Sheet', () => require('../testKit').mockSheet);
jest.mock('react-native-safe-area-context', () => ({useSafeAreaInsets: () => ({top: 0, bottom: 0, left: 0, right: 0})}));

import {connectRequest, MAYA, PENNY, quickConnect, readConnectAnswer, resetChain} from '../chainKit';
import {closeSheets, find, hexOf, openSheet, press, until, world} from '../testKit';
import * as requests from '../../credentials/credentialRequests';

let unbind;
beforeEach(() => {
  requests.clearRequests();
  const scope = resetChain();
  unbind = requests.bindKeptRequests(scope);
});
afterEach(async () => {
  jest.restoreAllMocks();
  await closeSheets();
  unbind();
});

const props = (tree, id) => find(tree, id)?.props;
const done = tree => (props(tree, 'request-done')?.visible ? props(tree, 'request-done') : null);
const button = tree => props(tree, 'request-confirm');
const ready = tree => until(() => button(tree) && !button(tree).disabled);

it('gives the X back, but starts no second sign-in with another ID while the first still runs', async () => {
  unbind();
  unbind = requests.bindKeptRequests(resetChain({linked: [PENNY, MAYA]}));
  await quickConnect(await connectRequest(), {who: PENNY});
  await quickConnect(await connectRequest(), {who: MAYA});
  const request = await connectRequest();
  const {tree, navigation} = await openSheet(hexOf(request));
  await until(() => button(tree)?.label === 'Choose an ID');
  await press(tree, 'request-confirm');
  await press(tree, `connect-ids-${PENNY.iAddress}`);
  await ready(tree);
  let arrive;
  world.onPost = () => new Promise(resolve => (arrive = resolve));
  await press(tree, 'request-confirm');
  await until(() => find(tree, 'request-error'));
  expect(find(tree, 'request-error').props.children).toContain('This takes long.');
  // Nothing else can start: no other ID, no second tap.
  expect(props(tree, 'request-id').onPress).toBeUndefined();
  expect(button(tree).disabled).toBe(true);
  await act(async () => button(tree).onPress());
  // Closing works.
  await act(async () => tree.root.findAll(n => typeof n.props.onClose === 'function' && n.props.testID === 'request-sheet')[0].props.onClose());
  expect(navigation.goBack).toHaveBeenCalled();
  await until(() => arrive);
  await act(async () => arrive());
  await until(() => done(tree));
  expect(world.posts).toHaveLength(1);
  expect((await readConnectAnswer(world.posts[0].body, request, PENNY)).signer).toBe(PENNY.iAddress);
  expect(requests.sharedActivity()[0].line).toBe(`You signed in as ${PENNY.fqn}`);
}, 15000);
