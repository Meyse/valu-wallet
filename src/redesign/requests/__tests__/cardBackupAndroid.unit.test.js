// Android has no system sheet for a card: the request shows its own, with a Cancel that stops the NFC
// call. The page that goes away stops it too.
import React, {createRef} from 'react';
import {act, create} from 'react-test-renderer';

const mockCancel = jest.fn();
jest.mock('react-native/Libraries/Utilities/Platform', () => ({__esModule: true, default: {OS: 'android', Version: 35, constants: {}, select: o => o.android ?? o.default}, OS: 'android', Version: 35, select: o => o.android ?? o.default}));
jest.mock('react-redux', () => ({useSelector: () => null}));
jest.mock('../../components/Sheet', () => () => null);
jest.mock('../../components/Icon', () => () => null);
jest.mock('../../components/Layout', () => ({ErrorText: () => null}));
jest.mock('../../components/PasswordPill', () => () => null);
jest.mock('../../components/ValuButton', () => ({TextLink: () => null}));
jest.mock('../../backup/chipBackup', () => ({cancelChipWrite: () => mockCancel()}));
jest.mock('../../backup/useWalletAuth', () => ({useWalletAuth: () => ({ask: jest.fn(), lockState: () => null, element: null})}));
jest.mock('../../logic/password', () => ({getPasswordGate: jest.fn(), warmPasswordScorer: jest.fn()}));
jest.mock('../../unlock/deviceLockUnlock', () => ({selectOpenDeviceLock: jest.fn()}));
jest.mock('../../../utils/asyncStore/authDataStorage', () => ({checkPinForUser: jest.fn()}));

const CardBackupSheets = require('../CardBackupSheets').default;
const hold = tree => tree.root.findAll(n => n.props.testID === 'card-hold-sheet')[0].props;

it('shows what to do with the card, and stops on Cancel and when the page goes away', async () => {
  const ref = createRef();
  let tree;
  await act(async () => { tree = create(<CardBackupSheets ref={ref} />); });
  expect(hold(tree).visible).toBe(false);
  await act(async () => ref.current.stage('hold'));
  expect(hold(tree)).toMatchObject({visible: true, title: 'Hold the card', holdsAction: true});
  await act(async () => ref.current.stage('writing'));
  expect(hold(tree)).toMatchObject({visible: true, title: 'Writing to the card', body: 'Hold still.'});
  expect(ref.current.isStopped()).toBe(false);
  await act(async () => hold(tree).buttons[0].onPress());
  expect(mockCancel).toHaveBeenCalledTimes(1);
  expect(ref.current.isStopped()).toBe(true);
  // A new attempt starts clean.
  const {current: page} = ref;
  let answer;
  await act(async () => { page.unlock().then(v => { answer = v; }); });
  expect(page.isStopped()).toBe(false);
  await act(async () => ref.current.stage(null));
  expect(hold(tree).visible).toBe(false);
  await act(async () => ref.current.stage('reading'));
  await act(async () => tree.unmount());
  expect(mockCancel).toHaveBeenCalledTimes(2);
  // Gone for good: the open question ends, a later one too, and nothing is written.
  expect(answer).toBeNull();
  expect(page.isStopped()).toBe(true);
  await expect(page.askCheck()).resolves.toBe(false);
});
