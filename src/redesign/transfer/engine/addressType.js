// What kind of address a text is, and which kind a network takes.
import {ethers} from 'ethers';
import {fromBase58Check} from 'verus-typescript-primitives';
import {I_ADDRESS_VERSION, R_ADDRESS_VERSION} from '../../../utils/constants/constants';

export const ADDRESS_TYPE = Object.freeze({
  ETHEREUM: 'ethereum',
  VERUS: 'verus', // a VerusID name, an i-address or an R-address
  PRIVATE: 'private', // zs…, or "name@:private". Only a private card can send to it.
  GENERIC: 'generic', // Bitcoin types
});

const clean = value => String(value ?? '').trim();

// The same rule as the light wallet preflight, so both take one set.
export const isPrivateAddress = value => /^zs[a-zA-Z0-9]{65,85}$/.test(clean(value));
export const PRIVATE_SUFFIX = ':private';
export const isPrivateIdentity = value => /^[^@\s]+@:private$/.test(clean(value));
export const isPrivateRecipient = value => isPrivateAddress(value) || isPrivateIdentity(value);
export const isIdentityName = value => /^[^@]+@$/.test(clean(value));

// "R…" and "i…": the version byte, or null when it is no base58check address.
export const verusVersion = value => {
  try {
    const {version} = fromBase58Check(clean(value));
    return version === R_ADDRESS_VERSION || version === I_ADDRESS_VERSION ? version : null;
  } catch (e) {
    return null;
  }
};
export const isIAddress = value => verusVersion(value) === I_ADDRESS_VERSION;

// The checksummed form, or null. The review and the transfer use only this form: other accepted
// spellings (no "0x", ICAP) would be cut wrong when they become bytes.
export const ethereumAddress = value => {
  try {
    const text = clean(value);
    return ethers.isAddress(text) ? ethers.getAddress(text) : null;
  } catch (e) {
    return null;
  }
};

// An R-address or i-address counts as Verus, although some other chains share the R prefix.
export const addressTypeOf = value => {
  const text = clean(value);
  if (!text) return null;
  if (ethereumAddress(text)) return ADDRESS_TYPE.ETHEREUM;
  if (isPrivateRecipient(text)) return ADDRESS_TYPE.PRIVATE;
  if (isIdentityName(text) || verusVersion(text) != null) return ADDRESS_TYPE.VERUS;
  return text.length >= 20 && text.length <= 256 && !/[\s@]/.test(text) ? ADDRESS_TYPE.GENERIC : null;
};

// What a coin sends to on its own network.
export const ownAddressType = coin =>
  ['eth', 'erc20'].includes(coin?.proto) ? ADDRESS_TYPE.ETHEREUM : coin?.proto === 'vrsc' ? ADDRESS_TYPE.VERUS : ADDRESS_TYPE.GENERIC;

// "RVk7…q2Fd" for the screen. A name stays whole.
export const shortAddress = (value, keep = 4) => {
  const text = clean(value);
  return text.endsWith('@') || text.length <= keep * 2 + 3 ? text : `${text.slice(0, keep)}…${text.slice(-keep)}`;
};
