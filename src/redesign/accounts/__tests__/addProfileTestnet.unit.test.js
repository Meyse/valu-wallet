// Add profile (the sheet of the Select profile / Manage profiles "Add profile" row): the hidden
// testnet switch. 7 taps on the sheet's title open "Use testnet?" (the TestnetSheet of the Welcome
// logo). The choice applies to the profile made next from that sheet: it goes to the onboarding as
// the route param testProfile, and the run starts with it. Not touched: the network of the open
// profile, as before 2026-12-17.
import React from 'react';
import {Text} from 'react-native';
import {act, create} from 'react-test-renderer';

let mockOpenOverrides = {};
jest.mock('react-redux', () => {
  const state = () => ({authentication: {accounts: [], activeAccount: {accountHash: 'a1', testnetOverrides: mockOpenOverrides}, signedIn: true}});
  const store = {getState: state};
  return {useStore: () => store, useSelector: fn => fn(state())};
});
jest.mock('../../../hooks/useObjectSelector', () => {
  const none = [];
  return {useObjectSelector: () => none};
});
jest.mock('../../state/backupState', () => ({readBackupStrict: jest.fn(async () => null)}));
jest.mock('../../state/profileLook', () => {
  const none = {};
  return {useProfileLooks: () => none};
});
jest.mock('../AccountUi', () => ({AccountRow: () => null, ProfileIcon: () => null, ProfilePhoto: () => null}));
jest.mock('../accountActions', () => ({
  fillOpenAccountPublicId: jest.fn(async () => {}),
  isSwitchRunning: () => false,
  readPreviousAccount: jest.fn(async () => null),
  rememberOpenAccount: jest.fn(async () => {}),
  removeOpenAccount: jest.fn(),
  switchAccount: jest.fn(),
  syncSharedFaceId: jest.fn(async () => {}),
}));
jest.mock('../../components/Layout', () => ({ErrorText: () => null}));
jest.mock('../../components/Icon', () => () => null);
jest.mock('../../components/ValuButton', () => {
  const {Pressable} = require('react-native');
  return {
    __esModule: true,
    default: ({onPress, testID}) => <Pressable onPress={onPress} testID={testID} />,
    PairRow: ({children}) => children,
    pairButton: {},
  };
});
jest.mock('../../components/Sheet', () => {
  const {Text: T, Pressable, View} = require('react-native');
  const React = require('react');
  const SheetFrame = ({visible, onClose, children, testID}) =>
    visible ? (
      <View testID={testID}>
        <Pressable testID={`${testID}-close`} onPress={onClose} />
        {children}
      </View>
    ) : null;
  const Sheet = ({visible, onClose, title, buttons = [], children, testID}) =>
    visible ? (
      <View testID={testID}>
        <T>{title}</T>
        {buttons.map(b => (
          <Pressable key={b.label} onPress={b.onPress} testID={b.testID ?? `button-${b.label}`} />
        ))}
        {children}
      </View>
    ) : null;
  return {
    __esModule: true,
    default: Sheet,
    SheetFrame,
    BackdropSourceContext: React.createContext(null),
    SheetDragArea: ({children}) => children,
    SheetScroll: ({children}) => children,
  };
});

import {AccountsProvider, useAccounts} from '../AccountsContext';
import {addAccountParams, addProfileIsTest} from '../addProfileNetwork';
import {OnboardingProvider, useOnboarding} from '../../onboarding/OnboardingContext';

let ctx;
const Probe = () => {
  ctx = useAccounts();
  return null;
};
const find = (tree, testID) => tree.root.findAll(n => n.props.testID === testID && typeof n.props.onPress === 'function')[0];
const press = (tree, testID) => act(async () => find(tree, testID).props.onPress());
const texts = tree => tree.root.findAllByType(Text).map(t => [].concat(t.props.children).join(''));
// iOS: a sheet that is leaving reports its end by a fallback timer (modalHandover.js).
const settle = () => act(async () => jest.advanceTimersByTime(1500));

describe('Add profile: hidden testnet switch', () => {
  let tree;
  let navigation;
  const mount = async () => {
    navigation = {navigate: jest.fn(), popTo: jest.fn()};
    await act(async () => {
      tree = create(
        <AccountsProvider navigation={navigation}>
          <Probe />
        </AccountsProvider>,
      );
    });
    await act(async () => ctx.openAdd());
    await settle();
  };
  const tap = async n => {
    for (let i = 0; i < n; i++) await press(tree, 'account-add-title-tap');
    await settle();
  };
  beforeEach(() => {
    jest.useFakeTimers();
    mockOpenOverrides = {};
  });
  afterEach(() => {
    act(() => tree.unmount());
    jest.useRealTimers();
  });

  it('6 taps do nothing; the 7th opens "Use testnet?", Use testnet shows the label and the next profile gets testnet', async () => {
    await mount();
    expect(find(tree, 'account-add-create')).toBeDefined();
    expect(texts(tree)).not.toContain('Testnet profile');
    await tap(6);
    expect(texts(tree)).not.toContain('Use testnet?');
    await tap(1);
    expect(texts(tree)).toContain('Use testnet?');
    // The Add profile sheet is gone while the switch sheet shows (one Modal at a time).
    expect(find(tree, 'account-add-create')).toBeUndefined();
    await press(tree, 'account-add-testnet-confirm');
    await settle();
    // The Add profile sheet is back, with the label before anything is created.
    expect(texts(tree)).not.toContain('Use testnet?');
    expect(texts(tree)).toContain('Testnet profile');
    await press(tree, 'account-add-create');
    await settle();
    expect(navigation.navigate).toHaveBeenCalledWith('RedesignAddAccount', {path: 'create', testProfile: true});
  });

  it('Recover a profile takes the choice too; Cancel changes nothing', async () => {
    await mount();
    await tap(7);
    await press(tree, 'button-Cancel');
    await settle();
    expect(texts(tree)).not.toContain('Testnet profile');
    await tap(7);
    await press(tree, 'account-add-testnet-confirm');
    await settle();
    await press(tree, 'account-add-recover');
    await settle();
    expect(navigation.navigate).toHaveBeenCalledWith('RedesignAddAccount', {path: 'import', testProfile: true});
  });

  it('not touched: no testProfile param, so the network of the open profile (mainnet here)', async () => {
    await mount();
    await press(tree, 'account-add-create');
    await settle();
    expect(navigation.navigate).toHaveBeenCalledWith('RedesignAddAccount', {path: 'create'});
  });

  it('a testnet profile is open: the label shows by default; the switch offers mainnet and sets false', async () => {
    mockOpenOverrides = {VRSC: 'VRSCTEST'};
    await mount();
    expect(texts(tree)).toContain('Testnet profile');
    await tap(7);
    expect(texts(tree)).toContain('Use mainnet?');
    await press(tree, 'account-add-testnet-confirm');
    await settle();
    expect(texts(tree)).not.toContain('Testnet profile');
    await press(tree, 'account-add-create');
    await settle();
    expect(navigation.navigate).toHaveBeenCalledWith('RedesignAddAccount', {path: 'create', testProfile: false});
  });

  it('the choice is for one Add profile: opening the sheet again starts from the default', async () => {
    await mount();
    await tap(7);
    await press(tree, 'account-add-testnet-confirm');
    await settle();
    expect(texts(tree)).toContain('Testnet profile');
    await press(tree, 'account-add-sheet-close');
    await settle();
    await act(async () => ctx.openAdd());
    await settle();
    expect(texts(tree)).not.toContain('Testnet profile');
    await press(tree, 'account-add-create');
    await settle();
    expect(navigation.navigate).toHaveBeenCalledWith('RedesignAddAccount', {path: 'create'});
  });
});

describe('Add profile network: what the onboarding run starts with', () => {
  it('a chosen value wins, no choice follows the open profile', () => {
    expect(addProfileIsTest(true, false)).toBe(true);
    expect(addProfileIsTest(false, true)).toBe(false);
    expect(addProfileIsTest(undefined, true)).toBe(true);
    expect(addProfileIsTest(null, false)).toBe(false);
    expect(addAccountParams('create', null)).toEqual({path: 'create'});
    expect(addAccountParams('import', true)).toEqual({path: 'import', testProfile: true});
  });

  it('the run holds the network of the route param (what Creating gives createWallet)', async () => {
    let run;
    const Run = () => {
      run = useOnboarding();
      return null;
    };
    const start = async params => {
      await act(async () => {
        create(
          <OnboardingProvider mode="add" initialPath={params.path} initialTestProfile={addProfileIsTest(params.testProfile, false)}>
            <Run />
          </OnboardingProvider>,
        );
      });
      return run.testProfile;
    };
    expect(await start({path: 'create', testProfile: true})).toBe(true);
    expect(await start({path: 'import', testProfile: true})).toBe(true);
    expect(await start({path: 'create'})).toBe(false);
  });
});
