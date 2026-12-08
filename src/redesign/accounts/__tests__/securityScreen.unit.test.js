// Round 2, point 6: the Security row "Change password" says which accounts keep their own password.
import React from 'react';
import {act, create} from 'react-test-renderer';

const mockOwn = jest.fn();
jest.mock('react-redux', () => ({
  useSelector: (fn, eq) => fn({authentication: {activeAccount: {accountHash: 'a'}, accounts: [{accountHash: 'a', id: 'Main', biometry: true}, {accountHash: 'b', id: 'Old'}]}}),
}));
jest.mock('../../../utils/keychain/keychain', () => ({getSupportedBiometryType: jest.fn(() => Promise.resolve({biometry: false}))}));
jest.mock('../../components/Layout', () => ({BACK_SIZE: 44, TopBar: () => null, useTopBarTop: () => 40}));
jest.mock('../../components/Icon', () => () => null);
jest.mock('../accountActions', () => ({
  accountsWithOwnPassword: (...a) => mockOwn(...a),
  setFaceIdForAllAccounts: jest.fn(),
}));
import SecurityScreen from '../SecurityScreen';

const texts = tree => JSON.stringify(tree.toJSON());
describe('Security screen', () => {
  it('shows the names once they are read', async () => {
    mockOwn.mockResolvedValue(['Old']);
    let tree;
    await act(async () => {
      tree = create(<SecurityScreen navigation={{goBack: jest.fn(), navigate: jest.fn()}} />);
    });
    expect(texts(tree)).toContain('Old keeps its own password until you open it once.');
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
    expect(texts(tree)).toContain('Old keeps its own password until you open it once.');
    expect(mockOwn).toHaveBeenCalledTimes(2);
    jest.useRealTimers();
  });
});
