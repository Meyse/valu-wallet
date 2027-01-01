import {RESERVE_TRANSFER_DESTINATION} from 'verus-typescript-primitives';

// The outputs of a conversion, or of a transfer to another network. sent: of a spending row of getaddressdeltas or
// getaddressmempool (verbosity 1).
export const paysReserveTransfer = sent => {
  const reserveTransferAddress = RESERVE_TRANSFER_DESTINATION.getAddressString();
  return (sent?.outputs ?? []).some(out => [].concat(out.addresses ?? []).includes(reserveTransferAddress));
};
