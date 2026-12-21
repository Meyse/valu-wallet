// Max 2026-12-21: one lock per phone. A phone lock profile on a phone with biometrics has no password
// row on Settings > Security; without biometrics it keeps "Add a password"; a password profile keeps
// "Change password". "Has biometrics" is the probe's `biometric` (lockStepShown).
import React from 'react';
import {act, create} from 'react-test-renderer';

let mockDeviceLock = true;
jest.mock('react-redux', () => ({
  useSelector: fn =>
    fn({authentication: {activeAccount: {accountHash: 'a'}, accounts: [{accountHash: 'a', id: 'Main', deviceLock: mockDeviceLock}]}}),
}));
const mockOsBiometry = jest.fn(() => Promise.resolve({biometry: false}));
jest.mock('../../../utils/keychain/keychain', () => ({getSupportedBiometryType: () => mockOsBiometry()}));
const mockSupport = jest.fn();
jest.mock('../../../utils/keychain/deviceLock', () => ({getDeviceLockSupport: (...a) => mockSupport(...a)}));
jest.mock('../../components/Layout', () => ({BACK_SIZE: 44, TopBar: () => null, useTopBarTop: () => 40}));
jest.mock('../../components/Icon', () => () => null);
jest.mock('../accountActions', () => ({
  accountsWithOwnPassword: () => Promise.resolve([]),
  setFaceIdForAllAccounts: jest.fn(),
}));
import SecurityScreen from '../SecurityScreen';

const render = async () => {
  let tree;
  await act(async () => {
    tree = create(<SecurityScreen navigation={{goBack: jest.fn(), navigate: jest.fn()}} />);
  });
  return tree;
};
const rows = tree => tree.root.findAllByProps({testID: 'security-change-password'});

describe('Security password row', () => {
  beforeEach(() => {
    require('../../logic/biometryCache').__resetBiometryForTests();
    mockDeviceLock = true;
    mockSupport.mockReset();
    mockOsBiometry.mockImplementation(() => Promise.resolve({biometry: false}));
  });

  it('phone lock + biometrics: no row', async () => {
    mockSupport.mockResolvedValue({supported: true, biometric: true});
    const tree = await render();
    expect(rows(tree)).toHaveLength(0);
    expect(JSON.stringify(tree.toJSON())).not.toContain('Add a password');
    expect(tree.root.findAllByProps({testID: 'security-device-lock'}).length).toBeGreaterThan(0);
  });

  it('phone lock + no biometrics: "Add a password"', async () => {
    mockSupport.mockResolvedValue({supported: true, biometric: false});
    const tree = await render();
    expect(rows(tree).length).toBeGreaterThan(0);
    expect(JSON.stringify(tree.toJSON())).toContain('Add a password');
  });

  it('phone lock, answer not known yet: no row, then none for biometrics', async () => {
    let resolve;
    mockSupport.mockReturnValue(new Promise(r => (resolve = r)));
    const tree = await render();
    expect(rows(tree)).toHaveLength(0);
    await act(async () => resolve({supported: true, biometric: true}));
    expect(rows(tree)).toHaveLength(0);
  });

  it('password profile: "Change password"', async () => {
    mockDeviceLock = false;
    mockSupport.mockResolvedValue({supported: true, biometric: true});
    const tree = await render();
    expect(JSON.stringify(tree.toJSON())).toContain('Change password');
  });

  it('stale cache says no biometrics, fresh answer says biometrics: the row never renders', async () => {
    const cache = require('../../logic/biometryCache');
    await cache.refreshBiometry(() => Promise.resolve({biometry: false}));
    let release;
    mockOsBiometry.mockReturnValue(new Promise(r => (release = r)));
    // iOS: the probe takes the biometry it is given.
    mockSupport.mockImplementation(({biometry}) => Promise.resolve({supported: true, biometric: biometry?.biometry === true}));
    const seen = [];
    let tree;
    await act(async () => {
      tree = create(<SecurityScreen navigation={{goBack: jest.fn(), navigate: jest.fn()}} />);
    });
    seen.push(rows(tree).length);
    await act(async () => release({biometry: true, display_name: 'Face ID'}));
    seen.push(rows(tree).length);
    expect(seen).toEqual([0, 0]);
  });

  it('probes again on focus (an Android enrolment change), and the row follows', async () => {
    let focus;
    const navigation = {goBack: jest.fn(), navigate: jest.fn(), addListener: (e, f) => ((focus = f), () => {})};
    mockSupport.mockResolvedValue({supported: true, biometric: false});
    let tree;
    await act(async () => {
      tree = create(<SecurityScreen navigation={navigation} />);
    });
    expect(rows(tree).length).toBeGreaterThan(0);
    mockSupport.mockResolvedValue({supported: true, biometric: true});
    await act(async () => focus());
    expect(rows(tree)).toHaveLength(0);
  });

  it('probes again when the app comes to the foreground', async () => {
    const {AppState} = require('react-native');
    let change;
    const spy = jest.spyOn(AppState, 'addEventListener').mockImplementation((e, f) => ((change = f), {remove: jest.fn()}));
    mockSupport.mockResolvedValue({supported: true, biometric: false});
    const tree = await render();
    expect(rows(tree).length).toBeGreaterThan(0);
    mockSupport.mockResolvedValue({supported: true, biometric: true});
    await act(async () => change('active'));
    expect(rows(tree)).toHaveLength(0);
    spy.mockRestore();
  });
});
