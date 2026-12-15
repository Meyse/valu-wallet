// Credentials tab screen (Max 2026-12-15): credentials are rows (no cards), each opens its card;
// nothing stored shows the quiet empty state with no button.
import React from 'react';
import TestRenderer, {act} from 'react-test-renderer';
import CredentialsTab from '../CredentialsTab';

let mockStored = {loaded: true, items: [], error: null};
jest.mock('../useStoredCredentials', () => ({useStoredCredentials: () => mockStored}));
jest.mock('react-native-safe-area-context', () => ({
  ...jest.requireActual('react-native-safe-area-context'),
  useSafeAreaInsets: () => ({top: 0, bottom: 0, left: 0, right: 0}),
}));

const card = (name, expiry, kind = 'credential') => ({kind, name, colour: '#B04A8C', expiryDate: new Date(expiry), expiryUnreadable: false, fields: []});

// Unmounted after each test: the expiry clock keeps a timer to the next expiry.
let mounted = [];
afterEach(() => {
  act(() => mounted.forEach(t => t.unmount()));
  mounted = [];
});

function render() {
  const navigation = {navigate: jest.fn()};
  let tree;
  act(() => {
    tree = TestRenderer.create(<CredentialsTab navigation={navigation} />);
  });
  mounted.push(tree);
  return {tree, navigation};
}

const byTestId = (tree, id) => tree.root.findAll(n => n.props.testID === id && typeof n.type !== 'string');
const buttons = tree => tree.root.findAll(n => n.props.accessibilityRole === 'button' && n.props.onPress);

describe('CredentialsTab', () => {
  it('lists each credential as a row with its expiry, pill and label; a tap opens that card', () => {
    mockStored = {
      loaded: true,
      error: null,
      items: [
        {id: 'bbbbbbbb-new', expired: true, verified: true, card: card('Student ID', '2026-11-02')},
        {id: 'aaaaaaaa-old', expired: false, verified: true, card: card('Drivers License', '2036-03-01')},
      ],
    };
    const {tree, navigation} = render();
    const rows = buttons(tree).filter(n => /^credential-/.test(n.props.testID));
    // Oldest first, as the stack stood.
    expect(rows.map(r => r.props.accessibilityLabel)).toEqual(['Drivers License, Expires Mar 2036', 'Student ID, Expired Nov 2026']);
    expect(byTestId(tree, 'credential-bbbbbbbb-mark')).not.toHaveLength(0);
    expect(byTestId(tree, 'credential-aaaaaaaa-mark')).toHaveLength(0);
    act(() => rows[1].props.onPress());
    expect(navigation.navigate).toHaveBeenCalledWith('RedesignCredentialDetail', {id: 'bbbbbbbb-new'});
  });

  it('lists expired passes in the open Expired row without the EXPIRED pill, keeps NOT VERIFIED, and opens one', () => {
    mockStored = {
      loaded: true,
      error: null,
      items: [
        {id: 'cccccccc-ok', expired: true, verified: true, card: card('Gym Pass', '2025-01-01', 'pass')},
        {id: 'dddddddd-bad', expired: true, verified: false, card: card('Rail Pass', '2024-01-01', 'pass')},
      ],
    };
    const {tree, navigation} = render();
    const toggle = buttons(tree).find(n => n.props.testID === 'passes-expired-toggle');
    act(() => toggle.props.onPress());
    const rows = buttons(tree).filter(n => /^passes-expired-[a-z]/.test(n.props.testID) && n.props.testID !== 'passes-expired-toggle');
    expect(rows.map(r => r.props.accessibilityLabel)).toEqual(['Gym Pass, Expired Jan 2025', 'Rail Pass, Expired Jan 2024, not verified']);
    expect(byTestId(tree, 'passes-expired-cccccccc-mark')).toHaveLength(0);
    expect(byTestId(tree, 'passes-expired-dddddddd-mark')).not.toHaveLength(0);
    act(() => rows[1].props.onPress());
    expect(navigation.navigate).toHaveBeenCalledWith('RedesignCredentialDetail', {id: 'dddddddd-bad'});
  });

  it('shows the empty state with no button when nothing is stored', () => {
    mockStored = {loaded: true, items: [], error: null};
    const {tree} = render();
    expect(byTestId(tree, 'credentials-empty')).not.toHaveLength(0);
    const texts = tree.root.findAll(n => typeof n.props.children === 'string').map(n => n.props.children);
    expect(texts).toEqual(expect.arrayContaining(['No credentials yet', 'Credentials and passes you accept appear here.']));
    expect(buttons(tree)).toHaveLength(0);
  });
});
