// The network of the profile that Add profile makes next. By default it is the network of the open
// profile (as before 2026-12-17, when the Add profile name step took it from there). The hidden
// switch (7 taps on the title of the Add profile sheet, TestnetSheet) can set it to testnet or
// mainnet for the next profile only: `chosen` is true, false, or null when the user did not touch it.
export const addProfileIsTest = (chosen, openIsTest) => (typeof chosen === 'boolean' ? chosen : openIsTest === true);

// The route params of RedesignAddAccount. testProfile is only set when the user chose; the
// navigator falls back to the open profile's network otherwise.
export const addAccountParams = (path, chosen) =>
  typeof chosen === 'boolean' ? {path, testProfile: chosen} : {path};
