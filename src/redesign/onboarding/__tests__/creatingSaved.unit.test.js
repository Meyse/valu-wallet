// Creating, "Wallet saved" (the wallet is stored but did not open) after a cloud restore that opened
// more than one wallet: the other wallets are not added. The screen says how many stay in the cloud.
import React from 'react';
import {Text} from 'react-native';
import {act, create} from 'react-test-renderer';

const mockCreateWallet = jest.fn();
const mockOb = {};
const mockState = {authentication: {accounts: []}};
jest.mock('react-redux', () => ({useDispatch: () => jest.fn(), useStore: () => ({getState: () => mockState})}));
jest.mock('react-native-reanimated', () => {
  const {View} = require('react-native');
  return {
    __esModule: true,
    default: {View},
    Easing: {linear: x => x},
    cancelAnimation: () => {},
    useAnimatedStyle: () => ({}),
    useSharedValue: v => ({value: v}),
    withRepeat: v => v,
    withTiming: v => v,
  };
});
jest.mock('../../components/Layout', () => {
  const {View} = require('react-native');
  return {
    FadeView: ({children}) => <View>{children}</View>,
    LogoTile: () => null,
    useBottomGap: () => 0,
    useColumnWidth: () => 320,
  };
});
jest.mock('../../components/Sheet', () => () => null);
jest.mock('../../components/Icon', () => () => null);
jest.mock('../../components/ValuButton', () => ({__esModule: true, default: () => null, TextLink: () => null}));
jest.mock('../../state/redesignState', () => ({setHoldOnboarding: () => {}}));
jest.mock('../createWallet', () => ({createWallet: (...a) => mockCreateWallet(...a)}));
jest.mock('../../logic/steps', () => ({ROUTES: {name: 'Name'}}));
jest.mock('../OnboardingContext', () => ({useOnboarding: () => mockOb}));
jest.mock('../../components/useSecureScreen', () => ({afterSecureScreens: cb => cb()}));
jest.mock('../../accounts/accountActions', () => ({lockWallet: () => {}}));
jest.mock('../cloudRestore', () => ({restoreMoreWallets: jest.fn(), restoreSummary: () => null}));
jest.mock('../../../utils/crypto/hash', () => ({hashAccountId: name => `hash:${name}`}));
import Creating from '../screens/Creating';

const texts = tree => tree.root.findAllByType(Text).map(t => [].concat(t.props.children).join(''));

describe('Creating: Wallet saved after a cloud restore', () => {
  it('says how many other wallets stay in iCloud, and drops their seeds', async () => {
    const more = {
      kind: 'icloud',
      wallets: [
        {seed: 'fixture seed two', backupId: 'a'.repeat(32)},
        {seed: 'fixture seed three', backupId: 'c'.repeat(32)},
      ],
      onPhone: 0,
      unread: 1,
    };
    Object.assign(mockOb, {
      mode: 'onboarding',
      path: 'import',
      profileName: 'Restored',
      secret: 'fixture seed one',
      password: 'fixture app password',
      creationStarted: {current: false},
      sheetReturn: {current: null},
      moreWallets: {current: more},
      reset: jest.fn(() => {
        for (const w of more.wallets) w.seed = null;
        mockOb.moreWallets.current = null;
      }),
    });
    // The profile is stored, then the starting coins fail.
    mockState.authentication.accounts = [{accountHash: 'hash:Restored'}];
    mockCreateWallet.mockRejectedValue(new Error('coins'));
    const navigation = {addListener: () => () => {}, dispatch: jest.fn(), popTo: jest.fn(), getParent: () => null};
    let tree;
    await act(async () => {
      tree = create(<Creating navigation={navigation} />);
    });
    expect(texts(tree)).toContain('Wallet saved');
    expect(tree.root.findByProps({testID: 'creating-saved-more'}).props.children).toBe(
      '2 more wallets stay in iCloud. To add them, go to Add account > From iCloud. ' +
        '1 backup could not be read. To try again later, go to Add account > From iCloud.',
    );
    expect(more.wallets.every(w => w.seed === null)).toBe(true);
    act(() => tree.unmount());
  });

  it('one wallet: no extra line', async () => {
    Object.assign(mockOb, {creationStarted: {current: false}, moreWallets: {current: null}, reset: jest.fn()});
    mockCreateWallet.mockRejectedValue(new Error('coins'));
    const navigation = {addListener: () => () => {}, dispatch: jest.fn(), popTo: jest.fn(), getParent: () => null};
    let tree;
    await act(async () => {
      tree = create(<Creating navigation={navigation} />);
    });
    expect(texts(tree)).toContain('Wallet saved');
    expect(tree.root.findAllByProps({testID: 'creating-saved-more'})).toHaveLength(0);
    act(() => tree.unmount());
  });
});
