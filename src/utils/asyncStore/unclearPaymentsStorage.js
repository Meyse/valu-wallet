// Payments of each profile whose result is not known (redesign/transfer/engine/unclear.js), under the encryption of the
// other records with addresses: {[accountHash]: [entry]}. A failed read or write rejects: the caller must know it.
import {UNCLEAR_PAYMENTS_STORAGE_INTERNAL_KEY} from '../../../env/index';
import {SecureStorage} from '../keychain/secureStore';

let queue = Promise.resolve();
const queued = work => {
  const result = queue.then(work);
  queue = result.catch(() => {});
  return result;
};
const load = async () => JSON.parse((await SecureStorage.getItem(UNCLEAR_PAYMENTS_STORAGE_INTERNAL_KEY)) || '{}');

export const loadUnclearPaymentsForUser = accountHash => queued(async () => (await load())[accountHash] ?? []);

// change: the list of the profile => its new list (entries are added or taken out, never edited).
export const changeUnclearPaymentsForUser = (accountHash, change) =>
  queued(async () => {
    const {[accountHash]: before = [], ...others} = await load();
    const after = change(before);
    if (after.length === before.length) return;
    await SecureStorage.setItem(UNCLEAR_PAYMENTS_STORAGE_INTERNAL_KEY, JSON.stringify(after.length ? {...others, [accountHash]: after} : others));
  });

export const deleteUnclearPaymentsForUser = accountHash => changeUnclearPaymentsForUser(accountHash, () => []);
