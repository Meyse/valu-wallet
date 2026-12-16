// Dev and QA builds only (Android QA 2026-12-15): the new flow never claims a free ValuID or opens
// the Sumsub identity check on mainnet (VRSC) by accident. A new profile is a mainnet profile
// unless the hidden testnet switch was used (7 taps on the logo of the start screen,
// onboarding/screens/Welcome.js), and on VRSC the server uses the mainnet Sumsub level and the
// mainnet provisioning service. Release builds (__DEV__ false) are unchanged.

// The Valu network of a profile, as ValuApi.networkContext sends it in x-valu-network.
export const valuNetworkOf = account => (Object.keys(account?.testnetOverrides ?? {}).length > 0 ? 'VRSCTEST' : 'VRSC');

const isDev = () => typeof __DEV__ !== 'undefined' && __DEV__ === true;

// true when this build must not run a mainnet ID claim or identity check for this profile.
export const blocksMainnetInDev = (account, dev = isDev()) => dev && valuNetworkOf(account) === 'VRSC';

export const DEV_MAINNET_BLOCK = Object.freeze({
  title: 'Testnet only in this build',
  body: 'This test build does not use mainnet for your ID or the identity check. Make a testnet profile: tap the logo on the start screen 7 times.',
});

// The same rule for a profile that is not made yet ("I'm new to Valu", Create your Valu ID): the
// network it will have.
export const blocksNetworkInDev = (network, dev = isDev()) => dev && network !== 'VRSCTEST';
