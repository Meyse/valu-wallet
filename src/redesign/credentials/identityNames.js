// Friendly on-chain names of identities (issuer, requester, recipient), looked up with the wallet's
// identity lookup (getidentity on the identity's own network) and kept in memory for this run of the
// app. The name never comes from the credential data. While the lookup runs, or when it fails, the
// caller shows the i-address.
import {useEffect, useState} from 'react';
import {convertFqnToDisplayFormat} from '../../utils/fullyqualifiedname';

const names = new Map(); // `${systemId}:${iAddress}` -> friendly name
const pending = new Map(); // same key -> Promise<string|null>

const keyOf = (systemId, iAddress) => `${systemId}:${iAddress}`;
const isIAddress = v => typeof v === 'string' && /^i[1-9A-HJ-NP-Za-km-z]{33}$/.test(v);

// A name the wallet already checked on chain (for example the issuer of a verified signature).
export function rememberIdentityName(systemId, iAddress, name) {
  if (systemId && isIAddress(iAddress) && typeof name === 'string' && name && name !== iAddress) {
    names.set(keyOf(systemId, iAddress), name);
  }
}

export const knownIdentityName = (systemId, iAddress) => names.get(keyOf(systemId, iAddress)) ?? null;

async function defaultLookup(systemId, iAddress) {
  // Late imports: these modules pull in the Redux store and native modules.
  const VrpcProvider = require('../../utils/vrpc/vrpcInterface').default;
  const {CoinDirectory} = require('../../utils/CoinData/CoinDirectory');
  const {getSystemNameFromSystemId} = require('../../utils/CoinData/CoinData');
  const {getIdentity} = require('../../utils/api/channels/verusid/callCreators');
  const systemName = getSystemNameFromSystemId(systemId);
  if (!systemName) return null;
  const coin = CoinDirectory.getBasicCoinObj(systemName);
  VrpcProvider.initEndpoint(coin.system_id, coin.vrpc_endpoints[0]);
  const res = await getIdentity(coin.system_id, iAddress);
  // getIdentity checks that the answer is for the identity asked for (validateLookupBinding).
  if (res?.error || res?.result?.identity?.identityaddress !== iAddress) return null;
  return convertFqnToDisplayFormat(res.result.fullyqualifiedname || res.result.friendlyname) || null;
}

// Resolves to the friendly name, or null when the lookup fails (a failure is not kept, so a later
// screen tries again).
export function lookupIdentityName(systemId, iAddress, lookup = defaultLookup) {
  if (!systemId || !isIAddress(iAddress)) return Promise.resolve(null);
  const key = keyOf(systemId, iAddress);
  if (names.has(key)) return Promise.resolve(names.get(key));
  if (!pending.has(key)) {
    pending.set(
      key,
      Promise.resolve()
        .then(() => lookup(systemId, iAddress))
        .then(
          name => {
            pending.delete(key);
            if (typeof name === 'string' && name) names.set(key, name);
            return name || null;
          },
          () => {
            pending.delete(key);
            return null;
          },
        ),
    );
  }
  return pending.get(key);
}

// The friendly name of iAddress on systemId, or iAddress until (or unless) the lookup gives one.
// A value that is not an i-address (already a name) is returned as it is.
export function useIdentityName(iAddress, systemId) {
  const [, setTick] = useState(0);
  const known = isIAddress(iAddress) ? knownIdentityName(systemId, iAddress) : null;
  useEffect(() => {
    if (known || !isIAddress(iAddress) || !systemId) return undefined;
    let alive = true;
    lookupIdentityName(systemId, iAddress).then(name => {
      if (alive && name) setTick(t => t + 1);
    });
    return () => {
      alive = false;
    };
  }, [iAddress, systemId, known]);
  return known ?? iAddress;
}

// The same for a list of i-addresses: returns a function iAddress -> shown name.
export function useIdentityNames(iAddresses, systemId) {
  const [, setTick] = useState(0);
  const list = (iAddresses || []).filter(isIAddress);
  const missing = list.filter(a => !knownIdentityName(systemId, a));
  const missingKey = missing.join(',');
  useEffect(() => {
    if (!systemId || !missingKey) return undefined;
    let alive = true;
    missingKey.split(',').forEach(a =>
      lookupIdentityName(systemId, a).then(name => {
        if (alive && name) setTick(t => t + 1);
      }),
    );
    return () => {
      alive = false;
    };
  }, [missingKey, systemId]);
  return a => (isIAddress(a) ? knownIdentityName(systemId, a) ?? a : a);
}

// The same for identities on several networks: entries [{iAddress, systemId}], each looked up on
// its own system. Returns (iAddress, systemId) -> shown name.
export function useIdentityNamesOn(entries) {
  const [, setTick] = useState(0);
  const missing = new Set();
  for (const e of entries || []) {
    if (e?.systemId && isIAddress(e.iAddress) && !knownIdentityName(e.systemId, e.iAddress)) missing.add(keyOf(e.systemId, e.iAddress));
  }
  const missingKey = [...missing].join(',');
  useEffect(() => {
    if (!missingKey) return undefined;
    let alive = true;
    missingKey.split(',').forEach(key => {
      const at = key.lastIndexOf(':');
      lookupIdentityName(key.slice(0, at), key.slice(at + 1)).then(name => {
        if (alive && name) setTick(t => t + 1);
      });
    });
    return () => {
      alive = false;
    };
  }, [missingKey]);
  return (a, systemId) => (isIAddress(a) && systemId ? knownIdentityName(systemId, a) ?? a : a);
}

export const __resetIdentityNamesForTests = () => {
  names.clear();
  pending.clear();
};
