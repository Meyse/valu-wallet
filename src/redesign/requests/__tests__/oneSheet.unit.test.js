// The hold of a request sheet (oneSheet.js) and the small sheets that Android draws by itself.
jest.mock('react-native-safe-area-context', () => ({useSafeAreaInsets: () => ({top: 0, bottom: 0, left: 0, right: 0})}));
let mockGone;
jest.mock('../../components/drawnSheet', () => ({
  ...jest.requireActual('../../components/sheetKind'),
  DrawnSheet: ({onGone}) => { mockGone = onGone; return null; },
  SheetScrollsContext: require('react').createContext(null),
  SheetTightContext: require('react').createContext(false),
  isTight: () => false,
}));
jest.mock('../../components/sheetKind', () => ({...jest.requireActual('../../components/sheetKind'), isDrawnSheet: () => true}));

import React from 'react';
import {act, create} from 'react-test-renderer';
import Sheet from '../../components/Sheet';
import {anySheetUp} from '../../components/systemSheet';
import {endSession, isShown, sheetIsHeld, useHoldSheet} from '../oneSheet';

let trees = [];
const draw = async element => {
  let tree;
  await act(async () => { tree = create(element); });
  trees.push(tree);
  return tree;
};
const close = tree => act(async () => tree.unmount());
afterEach(async () => {
  for (const t of trees) await close(t);
  trees = [];
  endSession();
});
const Holder = ({holds = false, isBusy, hex}) => {
  useHoldSheet(holds, {isBusy, hex});
  return null;
};
const later = ms => act(async () => { await new Promise(r => setTimeout(r, ms)); });

it('a sheet that goes while its action runs holds until that ends', async () => {
  let busy = true;
  await close(await draw(<Holder isBusy={() => busy} />));
  expect(sheetIsHeld()).toBe(true);
  busy = false;
  await later(300);
  expect(sheetIsHeld()).toBe(false);
});

it('a lock: an action of the old session holds nothing for the next profile, whatever goes first', async () => {
  for (const homeFirst of [true, false]) {
    const tree = await draw(<Holder holds isBusy={() => true} />);
    if (homeFirst) endSession();
    await close(tree);
    if (!homeFirst) endSession();
    expect(sheetIsHeld()).toBe(false);
  }
});

it('knows the request that an open sheet shows, also when Home opened it by its job', async () => {
  const tree = await draw(<Holder hex="aa" />);
  expect([isShown('aa'), isShown('bb')]).toEqual([true, false]);
  await close(tree);
  expect(isShown('aa')).toBe(false);
});

it('a small sheet that the app draws (Android) is on the screen until it is gone', async () => {
  const sheet = visible => <Sheet visible={visible} onClose={() => {}} title="Small" buttons={[]} />;
  const tree = await draw(sheet(true));
  expect(anySheetUp()).toBe(true);
  await act(async () => tree.update(sheet(false)));
  await act(async () => mockGone?.());
  await later(800);
  expect(anySheetUp()).toBe(false);
  // Its screen goes while it is open.
  const other = await draw(sheet(true));
  await close(other);
  await later(800);
  expect(anySheetUp()).toBe(false);
});
