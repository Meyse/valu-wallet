// Creating > spinner (accessibility rule 11): with Reduce Motion / Remove animations on, the spinner does
// not rotate; the setting is followed while the screen is open.
import React from 'react';
import {act, create} from 'react-test-renderer';

let mockReduce = false;
const mockRepeat = jest.fn(() => 'repeating');
const mockCancel = jest.fn();
jest.mock('../../components/stackMotion', () => ({useReduceMotion: () => mockReduce}));
jest.mock('react-native-reanimated', () => {
  const {View} = require('react-native');
  return {
    __esModule: true,
    default: {View},
    Easing: {linear: 'linear'},
    cancelAnimation: (...a) => mockCancel(...a),
    useSharedValue: v => require('react').useRef({value: v}).current,
    useAnimatedStyle: fn => fn(),
    withRepeat: (...a) => mockRepeat(...a),
    withTiming: v => v,
  };
});
jest.mock('../../components/Icon', () => ({__esModule: true, default: () => null}));
// The rest of the screen is not under test.
jest.mock('../../components/Layout', () => ({FadeView: () => null, LogoTile: () => null, useBottomGap: () => 0, useColumnWidth: () => 300}));
jest.mock('../../components/Sheet', () => ({__esModule: true, default: () => null}));
jest.mock('../../components/ValuButton', () => ({__esModule: true, default: () => null, TextLink: () => null}));
jest.mock('../createWallet', () => ({createWallet: jest.fn(), freeProfileName: jest.fn(), oneCreationAtATime: task => task()}));
jest.mock('../../../utils/asyncStore/authDataStorage', () => ({readStoredAccounts: jest.fn()}));
jest.mock('../../accounts/walletIdentity', () => ({publicIdsForSecret: jest.fn()}));
jest.mock('../../accounts/accountList', () => ({accountHoldingWallet: jest.fn()}));
jest.mock('../../state/backupState', () => ({adoptCloudBackupIds: jest.fn()}));
jest.mock('../../accounts/AccountsContext', () => ({useAccounts: () => null}));
jest.mock('../../state/profileLook', () => ({setValuIdOffer: jest.fn()}));
jest.mock('../../state/valuIdClaim', () => ({startValuIdClaim: jest.fn()}));
jest.mock('../../state/valuIdSearch', () => ({startValuIdSearch: jest.fn()}));
jest.mock('../OnboardingContext', () => ({useOnboarding: () => ({})}));
jest.mock('../../components/useSecureScreen', () => ({afterSecureScreens: () => {}}));
jest.mock('../../accounts/accountActions', () => ({lockWallet: () => {}}));
jest.mock('../../state/redesignState', () => ({setHoldOnboarding: () => {}}));
jest.mock('react-redux', () => ({useDispatch: () => () => {}, useStore: () => ({})}));
jest.mock('../../../utils/crypto/hash', () => ({hashAccountId: x => x}));

import {Spinner} from '../screens/Creating';

const mount = () => {
  let r;
  act(() => {
    r = create(<Spinner />);
  });
  return r;
};

beforeEach(() => {
  mockReduce = false;
  mockRepeat.mockClear();
  mockCancel.mockClear();
});

it('rotates without Reduce Motion', () => {
  mount();
  expect(mockRepeat).toHaveBeenCalledTimes(1);
});

it('does not start the turn with Reduce Motion on', () => {
  mockReduce = true;
  const r = mount();
  expect(mockRepeat).not.toHaveBeenCalled();
  // Still a progress indicator with its name.
  expect(r.root.findByProps({accessibilityRole: 'progressbar'}).props.accessibilityLabel).toBe('Creating your profile');
});

it('stops the turn when Reduce Motion is switched on while the screen is open', () => {
  const r = mount();
  expect(mockRepeat).toHaveBeenCalledTimes(1);
  mockReduce = true;
  act(() => r.update(<Spinner />));
  expect(mockCancel).toHaveBeenCalled();
  expect(mockRepeat).toHaveBeenCalledTimes(1);
});
