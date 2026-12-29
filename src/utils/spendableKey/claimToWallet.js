// What a claim of a spendable key changes in the open wallet: where the funds go, and the currencies the
// wallet did not show yet. Shared by the old claim screen and the claim sheet of the redesign.
import {addCoin, addKeypairs, setUserCoins} from '../../actions/actionCreators';
import {refreshActiveChainLifecycles} from '../../actions/actions/intervals/dispatchers/lifecycleManager';
import {getCurrency} from '../api/channels/verusid/callCreators';
import {CoinDirectory} from '../CoinData/CoinDirectory';
import {DLIGHT_PRIVATE, VRPC} from '../constants/intervalConstants';
import {
  assertClaimMetadataSessionCurrent,
  scopeClaimMetadataAction,
} from './claimMetadataSession';

const IDENTITY_DEFINITION_FIELDS = [
  'contentmap',
  'contentMap',
  'contentmultimap',
  'contentMultiMap',
  'flags',
  'identityaddress',
  'identityAddress',
  'minimumsignatures',
  'minimumSignatures',
  'name',
  'parent',
  'primaryaddresses',
  'primaryAddresses',
  'privateaddress',
  'privateAddress',
  'recoveryauthority',
  'recoveryAuthority',
  'revocationauthority',
  'revocationAuthority',
  'systemid',
  'systemId',
  'timelock',
  'txid',
  'txout',
  'version',
  'vout',
];

const getTopLevelIdentityFields = result => {
  return IDENTITY_DEFINITION_FIELDS.reduce((fields, field) => {
    if (result?.[field] !== undefined) fields[field] = result[field];
    return fields;
  }, {});
};

export const getSystemDestinationMap = (claimPlan, activeAccount) => {
  const destinations = {};

  if (!claimPlan || !activeAccount) return destinations;

  for (const system of claimPlan.systems) {
    const address =
      activeAccount.keys?.[system.coinObj.id]?.[VRPC]?.addresses?.[0];

    if (address) {
      destinations[system.systemId] = address;
    }
  }

  return destinations;
};

export const getSystemPrivateAddressMap = (claimPlan, activeAccount) => {
  const privateAddresses = {};

  if (!claimPlan || !activeAccount) return privateAddresses;

  for (const system of claimPlan.systems) {
    const address =
      activeAccount.keys?.[system.coinObj.id]?.[DLIGHT_PRIVATE]?.addresses?.[0];

    if (address) {
      privateAddresses[system.systemId] = address;
    }
  }

  return privateAddresses;
};

export const getCurrentPendingClaimWalletBinding = (pendingBroadcast, account) => {
  const expectedBinding = pendingBroadcast?.ownerWalletBinding;

  if (
    expectedBinding == null ||
    typeof expectedBinding !== 'object' ||
    Array.isArray(expectedBinding) ||
    Object.keys(expectedBinding).length === 0 ||
    account == null
  ) {
    return null;
  }

  return Object.entries(expectedBinding).reduce(
    (currentBinding, [systemId, expected]) => {
      const coinId = expected?.coinId;
      const destinationAddress =
        typeof coinId === 'string'
          ? account.keys?.[coinId]?.[VRPC]?.addresses?.[0]
          : null;

      currentBinding[systemId] = {
        coinId,
        destinationAddress,
      };

      if (typeof expected?.privateAddress === 'string') {
        currentBinding[systemId].privateAddress =
          account.keys?.[coinId]?.[DLIGHT_PRIVATE]?.addresses?.[0];
      }

      return currentBinding;
    },
    {},
  );
};

const getAddressString = value => {
  if (value == null) return null;
  if (typeof value === 'string') return value;
  if (typeof value.toAddress === 'function') return value.toAddress();
  return null;
};

const getIdentityDefinition = identityClaim => {
  const result = identityClaim?.result || {};

  if (!result.identity) return result;

  return {
    ...result.identity,
    ...getTopLevelIdentityFields(result),
  };
};

export const getIdentityAuthorityIssues = identityClaim => {
  const definition = getIdentityDefinition(identityClaim);
  const identityAddress = getAddressString(
    identityClaim?.identityAddress ||
      definition.identityaddress ||
      definition.identityAddress,
  );
  const recoveryAuthority = getAddressString(
    definition.recoveryauthority || definition.recoveryAuthority,
  );
  const revocationAuthority = getAddressString(
    definition.revocationauthority || definition.revocationAuthority,
  );
  const authorityNames =
    identityClaim?.authorityNames ||
    identityClaim?.result?.authorityNames ||
    {};
  const issues = [];

  if (!identityAddress) return issues;

  if (recoveryAuthority && recoveryAuthority !== identityAddress) {
    issues.push({
      label: 'Recovery ID',
      authority: recoveryAuthority,
      authorityDisplay: authorityNames[recoveryAuthority] || recoveryAuthority,
    });
  }

  if (revocationAuthority && revocationAuthority !== identityAddress) {
    issues.push({
      label: 'Revocation ID',
      authority: revocationAuthority,
      authorityDisplay: authorityNames[revocationAuthority] || revocationAuthority,
    });
  }

  return issues;
};

const coinMatchesCurrencyId = (coinObj, currencyId) => {
  return (
    coinObj != null &&
    (coinObj.id === currencyId || coinObj.currency_id === currencyId)
  );
};

const coinMatchesRedeemedCurrency = (coinObj, currencyId, isTestnet) => {
  return (
    coinMatchesCurrencyId(coinObj, currencyId) &&
    !!coinObj.testnet === !!isTestnet
  );
};

const userHasCurrencyActive = (
  activeCoinList,
  currencyId,
  accountId,
  isTestnet,
) => {
  return (activeCoinList || []).some(
    coinObj =>
      coinMatchesRedeemedCurrency(coinObj, currencyId, isTestnet) &&
      Array.isArray(coinObj.users) &&
      coinObj.users.includes(accountId),
  );
};

const cloneActiveCoinList = activeCoinList => {
  return (activeCoinList || []).map(coinObj => ({
    ...coinObj,
    users: Array.isArray(coinObj.users) ? [...coinObj.users] : [],
  }));
};

const getRedeemedCurrencyRefs = results => {
  const refsByCurrency = new Map();

  for (const result of results || []) {
    const systemId = result.systemId || result.coinObj?.system_id;

    if (!systemId) continue;

    for (const output of result.outputs || []) {
      if (!output.currencyId) continue;

      const key = `${systemId}:${output.currencyId}`;

      if (!refsByCurrency.has(key)) {
        refsByCurrency.set(key, {
          systemId,
          currencyId: output.currencyId,
        });
      }
    }
  }

  return Array.from(refsByCurrency.values());
};

const resolveRedeemedCurrencyCoinObj = async ({
  activeCoinList,
  currencyId,
  isTestnet,
  requestContext,
  systemId,
}) => {
  assertClaimMetadataSessionCurrent(requestContext);
  const activeCoinObj = (activeCoinList || []).find(coinObj =>
    coinMatchesRedeemedCurrency(coinObj, currencyId, isTestnet),
  );

  if (activeCoinObj != null) return activeCoinObj;

  if (!CoinDirectory.coinExistsInDirectory(currencyId)) {
    const currencyRes = await getCurrency(systemId, currencyId);
    assertClaimMetadataSessionCurrent(requestContext);

    if (currencyRes.error) {
      throw new Error(currencyRes.error.message);
    }

    if (!currencyRes.result || !currencyRes.result.currencyid) {
      throw new Error(`Unable to resolve currency ${currencyId}.`);
    }

    await CoinDirectory.addPbaasCurrency(currencyRes.result, isTestnet, true);
    assertClaimMetadataSessionCurrent(requestContext);
  }

  assertClaimMetadataSessionCurrent(requestContext);
  const coinObj = CoinDirectory.findCoinObj(currencyId);

  if (!!coinObj.testnet !== !!isTestnet) {
    throw new Error(
      `${coinObj.display_ticker || currencyId} is not available on the active profile network.`,
    );
  }

  return coinObj;
};

// Adds each currency that the claim brought and the profile does not show yet.
export const addRedeemedCurrenciesForSession = async ({
  results,
  requestContext,
  activeAccount,
  activeCoinList,
  requestIsTestnet,
  dispatch,
}) => {
  assertClaimMetadataSessionCurrent(requestContext);
  const redeemedCurrencyRefs = getRedeemedCurrencyRefs(results);

  if (redeemedCurrencyRefs.length === 0) return;

  let nextActiveCoinList = cloneActiveCoinList(activeCoinList);
  let nextAccountKeys = {...(activeAccount.keys || {})};
  let addedAny = false;
  const errors = [];

  for (const {systemId, currencyId} of redeemedCurrencyRefs) {
    if (
      userHasCurrencyActive(
        nextActiveCoinList,
        currencyId,
        activeAccount.id,
        requestIsTestnet,
      )
    ) {
      continue;
    }

    try {
      assertClaimMetadataSessionCurrent(requestContext);
      const fullCoinData = await resolveRedeemedCurrencyCoinObj({
        activeCoinList: nextActiveCoinList,
        currencyId,
        isTestnet: requestIsTestnet,
        requestContext,
        systemId,
      });
      assertClaimMetadataSessionCurrent(requestContext);
      const keypairsAction = await addKeypairs(
        fullCoinData,
        nextAccountKeys,
        activeAccount.keyDerivationVersion == null
          ? 0
          : activeAccount.keyDerivationVersion,
        requestContext,
      );

      assertClaimMetadataSessionCurrent(requestContext);
      dispatch(scopeClaimMetadataAction(keypairsAction, requestContext));
      nextAccountKeys = keypairsAction.keys;

      assertClaimMetadataSessionCurrent(requestContext);
      const addCoinAction = await addCoin(
        fullCoinData,
        nextActiveCoinList,
        activeAccount.id,
        fullCoinData.compatible_channels,
        requestContext,
      );
      assertClaimMetadataSessionCurrent(requestContext);

      if (!addCoinAction) {
        throw new Error(`Error adding ${fullCoinData.display_ticker || currencyId}.`);
      }

      dispatch(scopeClaimMetadataAction(addCoinAction, requestContext));
      nextActiveCoinList = cloneActiveCoinList(addCoinAction.activeCoinList);
      addedAny = true;
    } catch (e) {
      if (e?.code === 'SESSION_CHANGED') throw e;
      errors.push(e.message || `Unable to add ${currencyId}.`);
    }
  }

  if (addedAny) {
    assertClaimMetadataSessionCurrent(requestContext);
    const setUserCoinsAction = setUserCoins(
      nextActiveCoinList,
      activeAccount.id,
    );
    dispatch(scopeClaimMetadataAction(setUserCoinsAction, requestContext));
    assertClaimMetadataSessionCurrent(requestContext);
    refreshActiveChainLifecycles(
      setUserCoinsAction.payload.activeCoinsForUser,
    );
  }

  if (errors.length > 0) {
    throw new Error(errors[0]);
  }
};
