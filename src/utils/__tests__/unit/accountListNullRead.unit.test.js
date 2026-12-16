// A read of the account record that comes back null (it can be a failed read) is never taken as
// "no profiles" by a writer: writing a list over it would erase every profile record. Each writer
// that reads, changes and writes the record throws the retryable ACCOUNT_LIST_UNREADABLE and writes
// nothing. A stored list behaves as before. SecureStorage is mocked at its boundary.
import {USER_DATA_STORAGE_INTERNAL_KEY} from '../../../../env/index';
import {SecureStorage} from '../../keychain/secureStore';
import {
  ACCOUNT_LIST_UNREADABLE,
  setAccountOrder,
  setAccountPublicId,
  setBiometryForAccounts,
  updateUsers,
} from '../../asyncStore/authDataStorage';

const account = (accountHash, extra = {}) => ({
  id: `name-${accountHash}`,
  accountHash,
  encryptedKeys: {electrum: `cipher-${accountHash}`},
  biometry: false,
  ...extra,
});

let stored;
let getItem;
let setItem;

const useStored = value => {
  stored = value;
};

beforeEach(() => {
  stored = null;
  getItem = jest.spyOn(SecureStorage, 'getItem').mockImplementation(async key =>
    key === USER_DATA_STORAGE_INTERNAL_KEY ? stored : null,
  );
  setItem = jest.spyOn(SecureStorage, 'setItem').mockImplementation(async (key, value) => {
    if (key === USER_DATA_STORAGE_INTERNAL_KEY) stored = value;
  });
});

afterEach(() => {
  jest.restoreAllMocks();
});

const writesToUserRecord = () =>
  setItem.mock.calls.filter(([key]) => key === USER_DATA_STORAGE_INTERNAL_KEY);

describe('account record read null: writers refuse and write nothing', () => {
  it('setBiometryForAccounts (all accounts) throws ACCOUNT_LIST_UNREADABLE', async () => {
    await expect(setBiometryForAccounts(null, false)).rejects.toMatchObject({code: ACCOUNT_LIST_UNREADABLE});
    expect(getItem).toHaveBeenCalledWith(USER_DATA_STORAGE_INTERNAL_KEY);
    expect(writesToUserRecord()).toHaveLength(0);
    expect(stored).toBeNull();
  });

  it('setBiometryForAccounts (some accounts) throws ACCOUNT_LIST_UNREADABLE', async () => {
    await expect(setBiometryForAccounts(['a'], true)).rejects.toMatchObject({code: ACCOUNT_LIST_UNREADABLE});
    expect(writesToUserRecord()).toHaveLength(0);
    expect(stored).toBeNull();
  });

  it('setAccountOrder with an empty order throws ACCOUNT_LIST_UNREADABLE', async () => {
    await expect(setAccountOrder([])).rejects.toMatchObject({code: ACCOUNT_LIST_UNREADABLE});
    expect(writesToUserRecord()).toHaveLength(0);
    expect(stored).toBeNull();
  });

  it('setAccountPublicId throws ACCOUNT_LIST_UNREADABLE', async () => {
    await expect(setAccountPublicId('a', 'RAddress')).rejects.toMatchObject({code: ACCOUNT_LIST_UNREADABLE});
    expect(writesToUserRecord()).toHaveLength(0);
  });

  it('updateUsers with an updater that changes the list throws ACCOUNT_LIST_UNREADABLE', async () => {
    await expect(updateUsers(users => [...users])).rejects.toMatchObject({code: ACCOUNT_LIST_UNREADABLE});
    expect(writesToUserRecord()).toHaveLength(0);
    expect(stored).toBeNull();
  });

  it('updateUsers with an updater that keeps the list (a new phone) writes nothing and returns []', async () => {
    await expect(updateUsers(users => users)).resolves.toEqual([]);
    expect(writesToUserRecord()).toHaveLength(0);
  });
});

describe('a stored list: unchanged behaviour', () => {
  const record = () => JSON.stringify({extra: 'kept', users: [account('a'), account('b')]});

  it('setBiometryForAccounts sets the flag of the given accounts', async () => {
    useStored(record());
    const next = await setBiometryForAccounts(['b'], true);
    expect(next.map(user => user.biometry)).toEqual([false, true]);
    expect(writesToUserRecord()).toHaveLength(1);
    expect(JSON.parse(stored)).toEqual({extra: 'kept', users: next});
  });

  it('setBiometryForAccounts(null, false) clears every flag', async () => {
    useStored(JSON.stringify({users: [account('a', {biometry: true}), account('b', {biometry: true})]}));
    const next = await setBiometryForAccounts(null, false);
    expect(next.map(user => user.biometry)).toEqual([false, false]);
    expect(JSON.parse(stored).users).toEqual(next);
  });

  it('setAccountOrder writes the new order', async () => {
    useStored(record());
    const next = await setAccountOrder(['b', 'a']);
    expect(next.map(user => user.accountHash)).toEqual(['b', 'a']);
    expect(JSON.parse(stored)).toEqual({extra: 'kept', users: next});
  });

  it('setAccountPublicId writes the identifier', async () => {
    useStored(record());
    const next = await setAccountPublicId('a', 'RAddress');
    expect(next[0].publicId).toBe('RAddress');
    expect(JSON.parse(stored).users[0].publicId).toBe('RAddress');
  });

  it('updateUsers writes the changed list', async () => {
    useStored(record());
    const next = await updateUsers(users => users.map(user => ({...user, seen: true})));
    expect(next.every(user => user.seen)).toBe(true);
    expect(JSON.parse(stored)).toEqual({extra: 'kept', users: next});
  });

  it('a stored record with an empty list (every profile removed) is not refused', async () => {
    useStored(JSON.stringify({users: []}));
    await expect(setBiometryForAccounts(null, false)).resolves.toEqual([]);
    await expect(setAccountOrder([])).resolves.toEqual([]);
  });
});
