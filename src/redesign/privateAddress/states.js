// What the Profile tab and the Private address page say: which IDs of the open profile have its private address.
import {systemOfChain} from '../requests/identity';
import {convertFqnToDisplayFormat} from '../../utils/fullyqualifiedname';
import {assertSession, loadedPrivateAddress, ownPrivateAddress, sessionNow} from './keys';
import {gapsOf, readIdentity} from './step';
import {sameId, sentUpdates} from './store';

// state: 'added', 'missing' (a tap can add it), 'cannot' (it has none, and this profile cannot add one), 'waiting' (sent),
// 'revoked' (it has none, and cannot get one while it is revoked), 'shared' (it has none, and other wallets must sign too),
// 'other' (an address that is not this profile's) or 'unknown' (the network did not say).
export const STATE_WORDS = {
  added: 'Added',
  missing: 'Not added',
  cannot: 'Not added',
  waiting: 'On its way',
  revoked: 'Revoked',
  shared: 'Not added. This ID needs signatures from other wallets too.',
  other: 'Has another private address, not from this profile',
  unknown: 'Could not be checked',
};

// ids: useLinkedIdentities(). Returns {own, list: [{iAddress, systemID, name, state}]}; own: ownPrivateAddress() of the network
// of the profile. quick: the loaded address is enough (the row on the Profile tab), so no seed is opened for it.
export async function privateStates(ids, systemID, {quick = false} = {}) {
  const scope = sessionNow();
  const readOwn = system => {
    const loaded = quick ? loadedPrivateAddress(system) : null;
    return loaded ? {address: loaded, loaded: true, fromWords: true} : ownPrivateAddress(system);
  };
  const own = await readOwn(systemID);
  const sent = await sentUpdates(scope).catch(() => null);
  const list = await Promise.all(
    ids.map(async id => {
      const at = {iAddress: id.iAddress, systemID: systemOfChain(id.chainId), name: convertFqnToDisplayFormat(id.name)};
      try {
        const [mine, {address: onChain, revoked, shared}] = await Promise.all([at.systemID === systemID ? own : readOwn(at.systemID), readIdentity(at)]);
        if (onChain && mine.address && onChain !== mine.address) return {...at, state: 'other'};
        const {refused, profile, id: lacks} = gapsOf(onChain, mine);
        // An ID with an address, in a profile that can have none: it is not this profile's.
        if (refused) return {...at, state: onChain ? 'other' : 'cannot'};
        if (lacks && (!sent || sent.some(r => sameId(r, at)))) return {...at, state: sent ? 'waiting' : 'unknown'};
        if (lacks && revoked) return {...at, state: 'revoked'};
        if (lacks && shared) return {...at, state: 'shared'};
        return {...at, state: lacks || profile ? 'missing' : 'added'};
      } catch (e) {
        return {...at, state: 'unknown'};
      }
    }),
  );
  assertSession(scope);
  return {own, list};
}

// The value of the row on the Profile tab, or null while it is not known. list: null until it was read.
export function rowValue(hasKey, list) {
  if (!hasKey) return STATE_WORDS.missing;
  if (!list) return null;
  const some = state => list.some(i => i.state === state);
  if (some('missing') || some('cannot') || some('revoked') || some('shared')) return STATE_WORDS.missing;
  if (some('waiting')) return STATE_WORDS.waiting;
  if (some('unknown')) return null;
  return some('other') ? 'Another on an ID' : STATE_WORDS.added;
}
