// Chip backup of a "Lock your wallet" account (option B; lead developer 2026-12-16: a chip backup
// may always ask for its own chip password). The account has no wallet password: the screen always
// asks for a chip password (and its repeat), offers no "Use the Valu Wallet password", and the phone lock
// (system prompt) unlocks the phrase. A password account keeps the wallet password default.
import React from 'react';
import {act, create} from 'react-test-renderer';

let mockState;
const mockAsk = jest.fn();
const mockWrite = jest.fn(async () => {});
const mockCheckPin = jest.fn();
jest.mock('react-redux', () => ({useSelector: fn => fn(mockState)}));
jest.mock('../../components/ValuButton', () => {
  const {View} = require('react-native');
  const Button = props => <View {...props} />;
  return {__esModule: true, default: Button, TextLink: Button};
});
jest.mock('../../components/Layout', () => {
  const {Text, View} = require('react-native');
  return {
    DenseScreen: ({children, footer}) => (
      <View>
        {children}
        {footer}
      </View>
    ),
    ErrorText: ({children}) => (children ? <Text testID="error-text">{children}</Text> : null),
    Heading: ({title, body}) => <Text>{`${title} ${body}`}</Text>,
    StepList: ({children}) => <View>{children}</View>,
    TopBar: () => null,
    useFocusOnArrival: () => {},
  };
});
jest.mock('../../components/StepIcons', () => () => null);
jest.mock('../../components/PasswordPill', () => {
  const R = require('react');
  const {View} = require('react-native');
  return R.forwardRef((props, ref) => <View {...props} />);
});
jest.mock('../../components/Sheet', () => () => null);
jest.mock('../../components/Icon', () => () => null);
jest.mock('../../components/useAfterDismiss', () => ({useAfterDismiss: () => ({after: jest.fn(), dismissed: jest.fn()})}));
jest.mock('../screens/BackupDone', () => () => null);
jest.mock('../../logic/password', () => ({
  getPasswordGate: (a, b) => ({canContinue: a.length > 0 && a === b, error: null, strength: 3}),
  warmPasswordScorer: () => {},
}));
jest.mock('../../../utils/asyncStore/authDataStorage', () => ({checkPinForUser: (...a) => mockCheckPin(...a)}));
jest.mock('../../../utils/walletBackup/walletBackup', () => ({isValid24WordBip39Mnemonic: () => true}));
jest.mock('../../state/backupState', () => ({markBackedUp: jest.fn(async () => {})}));
jest.mock('../BackupContext', () => ({
  BACKUP_ROUTES: {choose: 'choose'},
  BACKUP_STEPS: {chip: ['a', 'b']},
  useBackup: () => ({accountHash: 'a', finish: jest.fn()}),
}));
jest.mock('../useWalletAuth', () => ({
  useWalletAuth: () => ({ask: (...a) => mockAsk(...a), gone: async () => {}, element: null, lockState: () => 'missing'}),
}));
jest.mock('../chipBackup', () => ({
  cancelChipWrite: jest.fn(),
  chipWriteError: () => null,
  writeChipBackup: (...a) => mockWrite(...a),
}));
import ChipPassword from '../screens/ChipPassword';

const byId = (tree, id) =>
  tree.root.findAll(n => n.props?.testID === id && typeof n.type !== 'string' && n.parent?.props?.testID !== id);
const text = tree =>
  tree.root
    .findAll(n => typeof n.props?.children === 'string')
    .map(n => n.props.children)
    .join(' | ');

const stateWith = deviceLock => ({
  authentication: {activeAccount: {accountHash: 'a', id: 'Main'}, accounts: [{accountHash: 'a', id: 'Main', deviceLock}]},
});

const render = async () => {
  let tree;
  await act(async () => {
    tree = create(<ChipPassword navigation={{goBack: jest.fn(), popTo: jest.fn()}} />);
  });
  return tree;
};

describe('chip backup password', () => {
  beforeEach(() => {
    mockAsk.mockReset();
    mockWrite.mockClear();
    mockCheckPin.mockReset();
  });

  it('a phone lock account always gets a chip password of its own, and the phone lock unlocks the phrase', async () => {
    mockState = stateWith(true);
    mockAsk.mockResolvedValue({seeds: {electrum: 'fixture phrase'}, password: 'secret'});
    const tree = await render();
    expect(byId(tree, 'chip-password-mode')).toHaveLength(0);
    expect(byId(tree, 'chip-password')[0].props.label).toBe('Chip password');
    expect(byId(tree, 'chip-password-repeat')).toHaveLength(1);
    expect(text(tree)).toContain('Choose a password for the chip.');

    await act(async () => {
      byId(tree, 'chip-password')[0].props.onChangeText('chip pass');
      byId(tree, 'chip-password-repeat')[0].props.onChangeText('chip pass');
    });
    await act(async () => {
      await byId(tree, 'chip-write')[0].props.onPress();
    });
    // The phone lock check (useWalletAuth), never the typed password check.
    expect(mockAsk).toHaveBeenCalledTimes(1);
    expect(mockCheckPin).not.toHaveBeenCalled();
    expect(mockWrite).toHaveBeenCalledWith(expect.objectContaining({mnemonic: 'fixture phrase', password: 'chip pass'}));
  });

  it('a phone lock that cannot open the wallet writes nothing and says so', async () => {
    mockState = stateWith(true);
    mockAsk.mockResolvedValue(null);
    const tree = await render();
    await act(async () => {
      byId(tree, 'chip-password')[0].props.onChangeText('chip pass');
      byId(tree, 'chip-password-repeat')[0].props.onChangeText('chip pass');
    });
    await act(async () => {
      await byId(tree, 'chip-write')[0].props.onPress();
    });
    expect(mockWrite).not.toHaveBeenCalled();
    expect(text(tree)).toContain('The phone lock did not open Valu Wallet.');
  });

  it('a password account keeps the wallet password default and the switch (unchanged)', async () => {
    mockState = stateWith(undefined);
    mockCheckPin.mockResolvedValue({electrum: 'fixture phrase'});
    const tree = await render();
    expect(byId(tree, 'chip-password-mode')[0].props.label).toBe('Use a different password');
    expect(byId(tree, 'chip-password')[0].props.label).toBe('Valu Wallet password');
    expect(byId(tree, 'chip-password-repeat')).toHaveLength(0);
    await act(async () => {
      byId(tree, 'chip-password')[0].props.onChangeText('wallet pass');
    });
    await act(async () => {
      await byId(tree, 'chip-write')[0].props.onPress();
    });
    expect(mockCheckPin).toHaveBeenCalledWith('wallet pass', 'Main', false);
    expect(mockAsk).not.toHaveBeenCalled();
  });
});
