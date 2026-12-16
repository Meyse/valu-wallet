import {addCoin, addUser, setBiometry} from '../../actions/actionCreators';
import {initializeAccountData} from '../../actions/actionDispatchers';
import {KEY_DERIVATION_VERSION, SERVICES_DISABLED_DEFAULT} from '../../../env/index';
import {CoinDirectory, getErc20CoinId} from '../CoinData/CoinDirectory';
import {START_COINS, START_ERC20_TOKENS, START_ERC20_TOKENS_TESTNET, TEST_PROFILE_OVERRIDES} from '../constants/constants';
import {CHANNELS, DLIGHT_PRIVATE, ELECTRUM} from '../constants/intervalConstants';
import {hashAccountId} from '../crypto/hash';
import {deriveKeyPair} from '../keys';
import {arrayToObject} from '../objectManip';
import {storeBiometricPassword} from '../keychain/biometrics';

export const buildProfileSeeds = (seed, includeDlightSeed = false) => {
  const seeds = {[ELECTRUM]: seed};

  if (includeDlightSeed) {
    seeds[DLIGHT_PRIVATE] = seed;
  }

  return seeds;
};

export const addStartingCoins = async ({
  accountId,
  activeCoinList,
  dispatch,
  testnetOverrides = {},
}) => {
  const testAccount = Object.keys(testnetOverrides).length > 0;

  for (const coinId of START_COINS) {
    if (testAccount && testnetOverrides[coinId] == null) {
      continue;
    }

    const coinKey = testnetOverrides[coinId] ? testnetOverrides[coinId] : coinId;
    const fullCoinData = CoinDirectory.findCoinObj(coinKey, accountId);

    dispatch(await addCoin(fullCoinData, activeCoinList, accountId, []));
  }

  const startingTokens = testAccount ? START_ERC20_TOKENS_TESTNET : START_ERC20_TOKENS;
  for (const token of startingTokens) {
    await CoinDirectory.addErc20Token(token, token.network);
    const coinId = getErc20CoinId(token.address, token.network);
    const fullCoinData = CoinDirectory.findCoinObj(coinId, accountId);
    dispatch(await addCoin(fullCoinData, activeCoinList, accountId, []));
  }
};

export const createProfileFromSeed = async ({
  profileName,
  password,
  seed,
  accounts,
  activeCoinList,
  dispatch,
  testProfile = false,
  includeDlightSeed = false,
  useBiometrics = false,
  // The key of the Face ID entry (the redesign keeps one entry for all accounts).
  biometricKey = null,
  // Android onboarding (one prompt): the handle of the prompt at "Turn on" (Use Face ID step,
  // prepareBiometricPasswordStore). The write then shows no prompt; without a valid one it asks.
  biometricHandle = null,
  // Redesign Add account: the Face ID flag of the record without a new entry, the account whose
  // stored keys the password must open (storeUser STALE_PASSWORD), the public id of the wallet,
  // and a step that closes the open account before the new one opens.
  biometryFlag = false,
  passwordOf = null,
  publicId = null,
  beforeOpen = null,
  // "Lock your wallet" (option B): `password` is the secret that the phone lock opens; the record
  // says so (the unlock asks the phone lock, never a typed password).
  deviceLock = false,
}) => {
  const seeds = buildProfileSeeds(seed, includeDlightSeed);

  try {
    for (const startCoin of START_COINS) {
      await deriveKeyPair(
        seed,
        CoinDirectory.findCoinObj(startCoin),
        ELECTRUM,
        KEY_DERIVATION_VERSION,
      );
    }
  } catch (e) {
    throw new Error(`Could not create keypair from seed: ${e.message}`);
  }

  if (seeds[ELECTRUM] == null) {
    throw new Error('Please configure at least a primary seed.');
  }

  const accountHash = hashAccountId(profileName);

  if (accounts.find(x => x.accountHash === accountHash) != null) {
    throw new Error('Cannot create duplicate account.');
  }

  const overrides = testProfile ? TEST_PROFILE_OVERRIDES : undefined;
  const action = await addUser(
    profileName,
    arrayToObject(CHANNELS, (acc, channel) => seeds[channel], true),
    password,
    accounts,
    !!biometryFlag,
    KEY_DERIVATION_VERSION,
    SERVICES_DISABLED_DEFAULT,
    overrides,
    {passwordOf, publicId, deviceLock: deviceLock === true},
  );

  dispatch(action);
  await addStartingCoins({
    accountId: profileName,
    activeCoinList,
    dispatch,
    testnetOverrides: overrides,
  });

  let newAccount = action.payload.accounts.find(
    x => x.accountHash === accountHash,
  );

  if (!newAccount) {
    throw new Error('Failed to create new account');
  }

  // Claim the profile in durable storage before touching its biometric
  // credential. A rejected duplicate must never replace an existing password.
  if (useBiometrics) {
    try {
      await storeBiometricPassword(biometricKey ?? accountHash, password, {vaultHandle: biometricHandle});
      const biometricAction = await setBiometry(accountHash, true);
      dispatch(biometricAction);
      newAccount = biometricAction.payload.accounts.find(
        account => account.accountHash === accountHash,
      );
    } catch (e) {
      // Password login remains available when biometric setup cannot finish.
      console.warn(e);
    }
  }

  if (beforeOpen) await beforeOpen(newAccount);
  await initializeAccountData(newAccount, password);

  return newAccount;
};
