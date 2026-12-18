// "Making your Valu ID" (Max, 2026-12-18, idea A): the page after the name screen of the identity
// check path. Shows the chosen ID; "Next: identity check" goes to Home, then raises the sheet;
// "Back to Home" goes to Home with no sheet; the ready state swaps the title in place.
import React from 'react';
import {act, create} from 'react-test-renderer';

const mockState = {authentication: {activeAccount: {accountHash: 'ab12cd34ef56'}}};
let mockLook = null;
jest.mock('react-redux', () => ({useSelector: fn => fn(mockState)}));
jest.mock('../../state/profileLook', () => ({useProfileLook: () => mockLook}));
jest.mock('../../state/valuIdClaim', () => ({useValuIdRecheck: () => {}}));
jest.mock('../../components/stackMotion', () => ({useReduceMotion: () => false}));
jest.mock('../../components/MovingBar', () => ({__esModule: true, default: ({testID}) => require('react').createElement('View', {testID})}));
jest.mock('../../credentials/ValuIdHex', () => ({__esModule: true, default: ({state, testID}) => require('react').createElement('View', {state, testID})}));
jest.mock('../../components/Layout', () => {
  const {View} = require('react-native');
  return {
    DenseScreen: ({children, footer, topBar}) => (
      <View>
        {topBar}
        {children}
        {footer}
      </View>
    ),
    TopBar: ({onBack}) => <View testID="top-back" onPress={onBack} />,
    useFocusOnArrival: () => {},
  };
});

import MakingValuId from '../screens/MakingValuId';
import {VALU_ID_MAKING_PAGE, VALU_ID_SHEET_TEXT} from '../../credentials/valuIdRow';

const FQN = 'penelope_4821.valuid@';
const NOW = Date.now();
const look = (status, extra = {}) => ({valuId: {fqn: FQN, label: 'penelope_4821', status, claimedAt: NOW, server: null, seen: false, ...extra}, idOffer: false});

const flat = c => (Array.isArray(c) ? c.map(flat).join('') : typeof c === 'string' ? c : c?.props ? flat(c.props.children) : '');
const find = (tree, id) => tree.root.findAll(n => n.props.testID === id)[0];
const button = (tree, id) => tree.root.findAll(n => n.props.testID === id && n.props.accessibilityRole === 'button')[0];
const textOf = (tree, id) => {
  const node = tree.root.findAll(n => n.props.testID === id && n.props.children != null)[0];
  return node ? flat(node.props.children).replace(/\u200B/g, '') : null;
};
const press = (tree, id) => act(() => tree.root.findAll(n => n.props.testID === id && typeof n.props.onPress === 'function')[0].props.onPress());

describe('Making your Valu ID page', () => {
  let tree;
  let navigation;
  let sheets;
  const mount = async () => {
    await act(async () => {
      tree = create(<MakingValuId navigation={navigation} route={{params: {fqn: FQN}}} />);
    });
  };
  beforeEach(() => {
    mockLook = null;
    sheets = {navigate: jest.fn()};
    navigation = {goBack: jest.fn(), navigate: jest.fn(), getParent: () => sheets};
  });
  afterEach(() => act(() => tree.unmount()));

  it('shows the hexagon being made, the title, the full ID, the moving bar and the line; both buttons', async () => {
    await mount();
    expect(find(tree, 'making-hex').props.state).toBe('registering');
    expect(textOf(tree, 'making-title')).toBe('Making your Valu ID');
    expect(textOf(tree, 'making-id')).toBe(FQN);
    expect(find(tree, 'making-id').props.accessibilityLabel).toBe(FQN);
    expect(find(tree, 'making-bar')).toBeDefined();
    // A no-break space joins the last two words (no orphan "app."); the shared string is unchanged.
    expect(textOf(tree, 'making-detail')).toBe('Usually about 5 minutes. You can close the\u00A0app.');
    expect(textOf(tree, 'making-detail').replace(/\u00A0/g, ' ')).toBe(VALU_ID_SHEET_TEXT.makingDetail);
    expect(find(tree, 'making-title').props.accessibilityRole).toBe('header');
    expect(button(tree, 'making-next').props.accessibilityLabel).toBe('Next: identity check');
    expect(button(tree, 'making-home').props.accessibilityLabel).toBe('Back to Home');
  });

  it('"Next: identity check" goes back to Home, then raises the "Get your HumanPass" sheet, once', async () => {
    await mount();
    press(tree, 'making-next');
    press(tree, 'making-next');
    expect(navigation.goBack).toHaveBeenCalledTimes(1);
    expect(sheets.navigate).toHaveBeenCalledTimes(1);
    expect(sheets.navigate).toHaveBeenCalledWith('RedesignVerifyIdentitySheet');
    expect(navigation.goBack.mock.invocationCallOrder[0]).toBeLessThan(sheets.navigate.mock.invocationCallOrder[0]);
  });

  it('"Back to Home" and the top-bar Back go to Home with no sheet', async () => {
    await mount();
    press(tree, 'making-home');
    expect(navigation.goBack).toHaveBeenCalledTimes(1);
    act(() => tree.unmount());
    navigation.goBack.mockClear();
    await mount();
    act(() => find(tree, 'top-back').props.onPress());
    expect(navigation.goBack).toHaveBeenCalledTimes(1);
    expect(sheets.navigate).not.toHaveBeenCalled();
    expect(navigation.navigate).not.toHaveBeenCalled();
  });

  it('a Valu ID that is ready while the page is open: title swaps in place, no bar, ready hexagon, the buttons stay', async () => {
    mockLook = look('registering');
    await mount();
    expect(textOf(tree, 'making-title')).toBe(VALU_ID_SHEET_TEXT.making);
    mockLook = look('registered');
    await act(async () => tree.update(<MakingValuId navigation={navigation} route={{params: {fqn: FQN}}} />));
    expect(textOf(tree, 'making-title')).toBe('Your Valu ID is ready');
    expect(find(tree, 'making-hex').props.state).toBe('ready');
    expect(find(tree, 'making-bar')).toBeUndefined();
    expect(textOf(tree, 'making-id')).toBe(FQN);
    expect(find(tree, 'making-next')).toBeDefined();
    expect(find(tree, 'making-home')).toBeDefined();
    expect(VALU_ID_MAKING_PAGE.next).toBe('Next: identity check');
  });

  it('an ID record of another ID is ignored (the page keeps the making state)', async () => {
    mockLook = {valuId: {fqn: 'other_1111.valuid@', label: 'other_1111', status: 'registered', claimedAt: NOW, seen: false}, idOffer: false};
    await mount();
    expect(textOf(tree, 'making-title')).toBe('Making your Valu ID');
  });
});
