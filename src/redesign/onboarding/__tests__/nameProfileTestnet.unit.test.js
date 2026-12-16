// Add profile, name step: 7 taps on the title open "Use testnet?". After Use testnet the screen
// shows "Testnet profile" and the run holds testProfile: true, the value Creating gives createWallet.
import React from 'react';
import {Text} from 'react-native';
import {act, create} from 'react-test-renderer';

jest.mock('react-redux', () => ({useSelector: () => []}));
jest.mock('../../../utils/asyncStore/authDataStorage', () => ({readStoredAccounts: jest.fn()}));
jest.mock('../../accounts/walletIdentity', () => ({publicIdsForSecret: jest.fn()}));
jest.mock('../../accounts/accountList', () => ({accountHoldingWallet: jest.fn()}));
jest.mock('../../state/backupState', () => ({adoptCloudBackupIds: jest.fn()}));
jest.mock('../../accounts/AccountsContext', () => ({useAccounts: () => null}));
jest.mock('../../components/Layout', () => {
  const {Text: T, View} = require('react-native');
  return {
    DenseScreen: ({children, footer}) => (
      <View>
        {children}
        {footer}
      </View>
    ),
    ErrorText: ({children}) => (children ? <T>{children}</T> : null),
    Heading: ({title}) => <T>{title}</T>,
    StepBlock: ({children}) => children,
    TopBar: () => null,
    useFocusOnArrival: () => {},
  };
});
jest.mock('../../components/ValuButton', () => () => null);
jest.mock('../../components/StepIcons', () => () => null);
jest.mock('../../components/Sheet', () => {
  const {Text: T, Pressable} = require('react-native');
  return ({visible, title, buttons}) =>
    visible ? (
      <>
        <T>{title}</T>
        {buttons.map(b => (
          <Pressable key={b.label} onPress={b.onPress} testID={b.testID} />
        ))}
      </>
    ) : null;
});
import NameProfile from '../screens/NameProfile';
import {OnboardingProvider, useOnboarding} from '../OnboardingContext';

let latest;
const Probe = () => {
  latest = useOnboarding();
  return null;
};
const press = (tree, testID) =>
  tree.root.findAllByProps({testID}).find(n => typeof n.props.onPress === 'function').props.onPress();
const texts = tree => tree.root.findAllByType(Text).map(t => [].concat(t.props.children).join(''));

describe('Add profile name step: hidden testnet switch', () => {
  it('7 taps on the title, then Use testnet: the label shows and the run uses testnet', async () => {
    let tree;
    await act(async () => {
      tree = create(
        <OnboardingProvider mode="add" initialPath="create">
          <Probe />
          <NameProfile navigation={{goBack: jest.fn(), navigate: jest.fn(), getParent: () => null}} route={{}} />
        </OnboardingProvider>,
      );
    });
    expect(texts(tree)).not.toContain('Testnet profile');
    const tap = () => act(async () => press(tree, 'name-title-tap'));
    for (let i = 0; i < 6; i++) await tap();
    expect(texts(tree)).not.toContain('Use testnet?');
    await tap();
    expect(texts(tree)).toContain('Use testnet?');
    await act(async () => press(tree, 'name-testnet-confirm'));
    expect(texts(tree)).toContain('Testnet profile');
    expect(latest.testProfile).toBe(true);
    expect(texts(tree)).not.toContain('Use testnet?');
  });
});
