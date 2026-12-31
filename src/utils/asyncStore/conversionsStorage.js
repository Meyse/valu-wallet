// The conversions, and the transfers to another network, of each profile (redesign/transfer/engine/conversions.js), under
// the encryption of the other records with addresses: {[accountHash]: {[txid]: record}}. A failed read or write rejects.
import {CONVERSIONS_STORAGE_INTERNAL_KEY} from '../../../env/index';
import {SecureStorage} from '../keychain/secureStore';

let queue = Promise.resolve();
const queued = work => {
  const result = queue.then(work);
  queue = result.catch(() => {});
  return result;
};
const load = async () => JSON.parse((await SecureStorage.getItem(CONVERSIONS_STORAGE_INTERNAL_KEY)) || '{}');

export const loadConversionsForUser = accountHash => queued(async () => (await load())[accountHash] ?? {});

// change: the records of the profile => its new records. The same object back: nothing is written.
export const changeConversionsForUser = (accountHash, change) =>
  queued(async () => {
    const {[accountHash]: before = {}, ...others} = await load();
    const after = change(before);
    if (after === before) return;
    await SecureStorage.setItem(CONVERSIONS_STORAGE_INTERNAL_KEY, JSON.stringify(Object.keys(after).length ? {...others, [accountHash]: after} : others));
  });

export const deleteConversionsForUser = accountHash => changeConversionsForUser(accountHash, before => (Object.keys(before).length ? {} : before));
