// Round 2, point 6: the Security row "Change password" says which accounts keep their own password.
import React from 'react';
import {act, create} from 'react-test-renderer';

const mockOwn = jest.fn();
let mockFaceIdOn = true;
jest.mock('react-redux', () => ({
  useSelector: (fn, eq) => fn({authentication: {activeAccount: {accountHash: 'a'}, accounts: [{accountHash: 'a', id: 'Main', biometry: mockFaceIdOn}, {accountHash: 'b', id: 'Old'}]}}),
}));
const mockBiometry = jest.fn(() => Promise.resolve({biometry: false}));
jest.mock('../../../utils/keychain/keychain', () => ({getSupportedBiometryType: (...a) => mockBiometry(...a)}));
jest.mock('../../components/Layout', () => ({BACK_SIZE: 44, TopBar: () => null, useTopBarTop: () => 40}));
jest.mock('../../components/Icon', () => () => null);
const mockSetFaceId = jest.fn(() => Promise.resolve());
jest.mock('../accountActions', () => ({
  accountsWithOwnPassword: (...a) => mockOwn(...a),
  setFaceIdForAllAccounts: (...a) => mockSetFaceId(...a),
}));
import SecurityScreen from '../SecurityScreen';

const texts = tree => JSON.stringify(tree.toJSON());
describe('Security screen', () => {
  beforeEach(() => require('../../logic/biometryCache').__resetBiometryForTests());
  it('shows the names once they are read', async () => {
    mockOwn.mockResolvedValue(['Old']);
    let tree;
    await act(async () => {
      tree = create(<SecurityScreen navigation={{goBack: jest.fn(), navigate: jest.fn()}} />);
    });
    expect(texts(tree)).toContain('Old keeps its own password until you switch to it once.');
  });

  it('a read that fails is tried once more', async () => {
    jest.useFakeTimers();
    mockOwn.mockReset();
    mockOwn.mockRejectedValueOnce(new Error('busy')).mockResolvedValue(['Old']);
    let tree;
    await act(async () => {
      tree = create(<SecurityScreen navigation={{goBack: jest.fn(), navigate: jest.fn()}} />);
    });
    expect(texts(tree)).not.toContain('keeps its own password');
    await act(async () => {
      jest.advanceTimersByTime(2000);
    });
    expect(texts(tree)).toContain('Old keeps its own password until you switch to it once.');
    expect(mockOwn).toHaveBeenCalledTimes(2);
    jest.useRealTimers();
  });

  // The Face ID row is in the first frame: the OS answer is cached (logic/biometryCache.js) and read
  // again in the background on focus.
  describe('Face ID row', () => {
    const {refreshBiometry, __resetBiometryForTests} = require('../../logic/biometryCache');
    const FACE_ID = {display_name: 'Face ID', biometry: true};
    const focusable = () => {
      const listeners = {};
      return {
        listeners,
        navigation: {goBack: jest.fn(), navigate: jest.fn(), addListener: (name, fn) => ((listeners[name] = fn), () => delete listeners[name])},
      };
    };
    beforeEach(() => {
      __resetBiometryForTests();
      mockOwn.mockReset();
      mockOwn.mockResolvedValue([]);
      mockBiometry.mockReset();
      mockSetFaceId.mockClear();
    });

    it('is in the first frame once the wallet has read the biometry (at unlock)', async () => {
      mockBiometry.mockResolvedValue(FACE_ID);
      await refreshBiometry();
      // The read on open never ends: the row must come from the cache.
      mockBiometry.mockImplementation(() => new Promise(() => {}));
      let tree;
      act(() => {
        tree = create(<SecurityScreen navigation={focusable().navigation} />);
      });
      expect(tree.root.findAllByProps({testID: 'security-biometric'}).length).toBeGreaterThan(0);
      expect(texts(tree)).toContain('Face ID');
    });

    it('has the final body line in the first frame once the kept names are cached (at unlock)', async () => {
      const {refreshKept} = require('../../logic/biometryCache');
      mockBiometry.mockResolvedValue(FACE_ID);
      await refreshBiometry();
      await refreshKept('a,b', () => Promise.resolve([]));
      // The read on open never ends: the line must come from the cache.
      mockBiometry.mockImplementation(() => new Promise(() => {}));
      mockOwn.mockImplementation(() => new Promise(() => {}));
      let tree;
      act(() => {
        tree = create(<SecurityScreen navigation={focusable().navigation} />);
      });
      expect(texts(tree)).toContain('One Face ID unlock opens all profiles on this phone.');
      expect(texts(tree)).not.toContain('every account that uses your password');
    });

    it('reads again on focus and shows a change from the OS settings', async () => {
      mockBiometry.mockResolvedValue(FACE_ID);
      await refreshBiometry();
      const {navigation, listeners} = focusable();
      let tree;
      await act(async () => {
        tree = create(<SecurityScreen navigation={navigation} />);
      });
      expect(tree.root.findAllByProps({testID: 'security-biometric'}).length).toBeGreaterThan(0);
      // Face ID turned off in the OS settings, then back to this screen.
      mockBiometry.mockResolvedValue({display_name: 'Face ID', biometry: false});
      await act(async () => {
        listeners.focus();
      });
      expect(tree.root.findAllByProps({testID: 'security-biometric'})).toHaveLength(0);
    });

    it('turning it on asks the OS again: a cached "available" that is no longer true changes nothing', async () => {
      mockFaceIdOn = false;
      mockBiometry.mockResolvedValue(FACE_ID);
      await refreshBiometry();
      let tree;
      await act(async () => {
        tree = create(<SecurityScreen navigation={focusable().navigation} />);
      });
      mockBiometry.mockResolvedValue({display_name: 'Face ID', biometry: false});
      const row = tree.root.findAllByProps({testID: 'security-biometric'})[0];
      await act(async () => {
        row.props.onPress();
      });
      expect(mockSetFaceId).not.toHaveBeenCalled();
      expect(texts(tree)).toContain('Face ID did not change. Try again.');
      mockFaceIdOn = true;
    });
  });
});
