import {
  setAccounts,
  signOut,
  updateAccountKeys,
  authenticateUser,
} from '../actionCreators';
import {
  storeUser,
  getActiveCoinList,
  checkPinForUser,
  resetUserPwd,
  addEncryptedKeyToUser,
  deleteUser,
  setUserBiometry,
  setUserKeyDerivationVersion,
  setUserDisabledServices,
  setUserTestnetOverrides,
  setUserHideSeedWarnings,
  updateUsers,
  assertProfileNameFree,
} from '../../utils/asyncStore/asyncStore';
import {deleteAttestationDataForUser} from '../../utils/nativeStore/attestationDataStorage';
import {clearIdentityRecord} from '../../redesign/state/identityState';
import {clearProfileLook} from '../../redesign/state/profileLook';
import {deleteConversionsForUser} from '../../utils/asyncStore/conversionsStorage';
import {deleteUnclearPaymentsForUser} from '../../utils/asyncStore/unclearPaymentsStorage';
import {deriveKeyPair} from '../../utils/keys';
import {decryptkey, encryptkey} from '../../utils/seedCrypt';
import {hashAccountId} from '../../utils/crypto/hash';
import {
  CHANNELS,
  ELECTRUM,
  ERC20,
  ETH,
  DLIGHT_PRIVATE,
  IS_PBAAS,
  VRPC,
  WYRE_SERVICE,
} from '../../utils/constants/intervalConstants';
import {
  KEY_DERIVATION_VERSION,
  SERVICES_DISABLED_DEFAULT,
} from '../../../env/index';
import {
  BIOMETRIC_AUTH,
  HIDE_SEED_WARNINGS,
  SET_ACCOUNTS,
  UPDATE_ACCOUNT_DISABLED_SERVICES,
  UPDATE_ACCOUNT_TESTNET_OVERRIDES,
} from '../../utils/constants/storeType';
import {removeExistingCoin} from './coins/Coins';
import {
  initSession,
  requestPassword,
  requestSeeds,
} from '../../utils/auth/authBox';
import {
  captureAccountTeardownContext,
  clearActiveAccountLifecycles,
} from './account/dispatchers/account';
import {WYRE_SERVICE_ID} from '../../utils/constants/services';
import store from '../../store';
import {
  captureSessionScope,
  scopeSessionAction,
  sessionScopeIsCurrent,
} from './updates/sessionRequests';
import {removeSessionCredential} from '../../utils/keychain/keychain';
import {
  clearDlightTeardownSeed,
} from '../../utils/dlightTeardownSeed';

const getRequestSessionScope = requestContext =>
  requestContext?.sessionScope ||
  (requestContext?.sessionScoped ? requestContext : null) ||
  captureSessionScope(store.getState());

const assertRequestSessionCurrent = (sessionScope, requestContext) => {
  if (
    requestContext?.signal?.aborted === true ||
    !sessionScopeIsCurrent(store.getState(), sessionScope)
  ) {
    const error = new Error(
      'Account changed while wallet keys were being generated.',
    );
    error.code = 'SESSION_CHANGED';
    throw error;
  }
};

// After the account record is gone: its attestations and its identity check memory (the Verify now
// flag, a hidden row, a kept SDK outcome) go too. A failure is logged; the account stays removed,
// and addUser removes them before an account with this name is made again.
const removeAttestationsOfDeletedAccount = async accountHash => {
  try {
    await deleteAttestationDataForUser(accountHash);
  } catch (error) {
    console.warn('The attestations of the removed account could not be removed');
  }
  try {
    await clearIdentityRecord(accountHash);
  } catch (error) {
    console.warn('The identity check memory of the removed account could not be removed');
  }
  try {
    await clearProfileLook(accountHash);
  } catch (error) {
    console.warn('The profile look of the removed account could not be removed');
  }
  try {
    await deleteUnclearPaymentsForUser(accountHash);
  } catch (error) {
    console.warn('The unclear payments of the removed account could not be removed');
  }
  try {
    await deleteConversionsForUser(accountHash);
  } catch (error) {
    console.warn('The conversions of the removed account could not be removed');
  }
  // Its Valu login: addUser removes it too before an account with this name is made again.
  try {
    await forgetValuLogin(accountHash);
  } catch (error) {
    // Nothing logged (credentials).
  }
};

// The stored and kept Valu login of an account hash (ValuApi forgetLogin). Required when used, as
// ValuApi requires the services dispatcher: no import cycle at load.
const forgetValuLogin = accountHash => require('../../utils/services/ValuProvider').default.forgetLogin(accountHash);

export const addUser = async (
  userName,
  seeds,
  password,
  users,
  biometry = false,
  keyDerivationVersion = KEY_DERIVATION_VERSION,
  disabledServices = SERVICES_DISABLED_DEFAULT,
  testnetOverrides = {},
  // Redesign Add account: {passwordOf, publicId} (see storeUser). deviceLock: option B (the
  // password is the phone lock secret).
  extra = {},
) => {
  const sessionScope = captureSessionScope(store.getState());
  // The account hash comes from the name: attestations stored under it belong to a removed account
  // with this name, never to the new one. A name that is taken changes nothing (checked first).
  // When they cannot be removed, the account is not made. A damaged file with no complete copy
  // reads as empty (no entry), and nothing is written.
  await assertProfileNameFree(userName);
  await deleteAttestationDataForUser(hashAccountId(userName));
  // The same for the identity check memory of a removed account with this name (the Verify now
  // flag would sign the new profile in to Valu; a hidden row would stay hidden).
  await clearIdentityRecord(hashAccountId(userName));
  // The look (shown name, icon, photo) of a removed account with this name.
  await clearProfileLook(hashAccountId(userName));
  // The payments with an unknown result of a removed account with this name.
  await deleteUnclearPaymentsForUser(hashAccountId(userName));
  await deleteConversionsForUser(hashAccountId(userName));
  // The Valu login of a removed account with this name (stored under the account hash).
  await forgetValuLogin(hashAccountId(userName));
  const res = await storeUser(
    {
      seeds,
      password,
      userName,
      biometry,
      keyDerivationVersion,
      disabledServices,
      testnetOverrides,
      passwordOf: extra.passwordOf,
      publicId: extra.publicId,
      deviceLock: extra.deviceLock === true,
    },
    users,
  )

  return scopeSessionAction(setAccounts(res), sessionScope);
};

export const resetPwd = (accountHash, newPwd, oldPwd) => {
  const sessionScope = captureSessionScope(store.getState(), accountHash);

  return new Promise((resolve, reject) => {
    resetUserPwd(accountHash, newPwd, oldPwd, sessionScope)
      .then(res => {
        if (res) {
          const postResetSessionScope = captureSessionScope(
            store.getState(),
            accountHash,
          );

          if (
            postResetSessionScope.sessionEpoch !==
              sessionScope.sessionEpoch + 1 ||
            !sessionScopeIsCurrent(store.getState(), postResetSessionScope)
          ) {
            throw new Error(
              'Account changed while the password reset was in progress.',
            );
          }

          resolve(scopeSessionAction({
            type: BIOMETRIC_AUTH,
            payload: {
              biometry: false,
              accountHash,
              accounts: res,
            },
          }, postResetSessionScope));
        } else {
          resolve(false);
        }
      })
      .catch(err => reject(err));
  });
};

export const addEncryptedKey = (accountHash, channel, seed, password) => {
  const sessionScope = captureSessionScope(store.getState(), accountHash);

  return new Promise((resolve, reject) => {
    addEncryptedKeyToUser(accountHash, channel, seed, password)
      .then(res => {
        if (res) {
          resolve(scopeSessionAction(setAccounts(res), sessionScope));
        } else {
          resolve(false);
        }
      })
      .catch(err => reject(err));
  });
};

export const setBiometry = (accountHash, biometry) => {
  return new Promise((resolve, reject) => {
    setUserBiometry(accountHash, biometry)
      .then(accounts => {
        // Biometry is persisted account metadata, not active-session data. The
        // reducer only updates activeAccount when this hash is actually active.
        resolve({
          type: BIOMETRIC_AUTH,
          payload: {biometry, accountHash, accounts},
        });
      })
      .catch(err => reject(err));
  });
};

export const setHideSeedWarnings = (accountHash, hideSeedWarnings) => {
  const sessionScope = captureSessionScope(store.getState(), accountHash);

  return new Promise((resolve, reject) => {
    setUserHideSeedWarnings(accountHash, hideSeedWarnings)
      .then(accounts => {
        resolve(scopeSessionAction({
          type: HIDE_SEED_WARNINGS,
          payload: {hideSeedWarnings, accountHash, accounts},
        }, sessionScope));
      })
      .catch(err => reject(err));
  });
};

// Requires user to logout and log back in
export const setKeyDerivationVersion = async (accountHash, keyDerivationVersion) => {
  const sessionScope = captureSessionScope(store.getState(), accountHash);

  return new Promise((resolve, reject) => {
    setUserKeyDerivationVersion(accountHash, keyDerivationVersion)
      .then(accounts => {
        resolve(scopeSessionAction({
          type: SET_ACCOUNTS,
          payload: {accounts},
        }, sessionScope));
      })
      .catch(err => reject(err));
  });
};

export const setDisabledServices = async (accountHash, disabledServices) => {
  const sessionScope = captureSessionScope(store.getState(), accountHash);

  return new Promise((resolve, reject) => {
    setUserDisabledServices(accountHash, disabledServices)
      .then(accounts => {
        resolve(scopeSessionAction({
          type: UPDATE_ACCOUNT_DISABLED_SERVICES,
          payload: {disabledServices, accountHash, accounts},
        }, sessionScope));
      })
      .catch(err => reject(err));
  });
};

export const setTestnetOverrides = async (accountHash, testnetOverrides) => {
  const sessionScope = captureSessionScope(store.getState(), accountHash);

  return new Promise((resolve, reject) => {
    setUserTestnetOverrides(accountHash, testnetOverrides)
      .then(accounts => {
        resolve(scopeSessionAction({
          type: UPDATE_ACCOUNT_TESTNET_OVERRIDES,
          payload: {testnetOverrides, accountHash, accounts},
        }, sessionScope));
      })
      .catch(err => reject(err));
  });
};

// options.refuseLast (redesign): the storage refuses to remove the last account (also, with
// keepOpenableWith, the last one that this password opens).
export const deleteProfile = async (account, dispatch, options = {}) => {
  const sessionScope = captureSessionScope(
    store.getState(),
    account.accountHash,
  );
  const dispatchForAccount = action =>
    dispatch(scopeSessionAction(action, sessionScope));
  let dlightSeed = null;

  if (!sessionScopeIsCurrent(store.getState(), sessionScope)) {
    const error = new Error(
      'Account changed while preparing to delete the profile.',
    );
    error.code = 'SESSION_CHANGED';
    throw error;
  }

  const teardownContext = captureAccountTeardownContext({
    account,
    sessionScope,
    clearDb: true,
  });
  const needsDlightErase = teardownContext.activeCoinsForUser.some(coin =>
    (coin.compatible_channels || []).includes(DLIGHT_PRIVATE),
  );
  if (
    needsDlightErase &&
    account.seeds?.[DLIGHT_PRIVATE] != null
  ) {
    dlightSeed = (await requestSeeds())[DLIGHT_PRIVATE];
    if (!sessionScopeIsCurrent(store.getState(), sessionScope)) {
      dlightSeed = null;
      const error = new Error(
        'Account changed while preparing to delete the profile.',
      );
      error.code = 'SESSION_CHANGED';
      throw error;
    }
  }

  let teardownError = null;
  let accountDeleted = false;

  // Close/erase every native resource using the profile owner's captured
  // accountHash. This remains targeted even if another profile signs in.
  try {
    try {
      const lifecycleTeardown = clearActiveAccountLifecycles(
        teardownContext,
        dlightSeed,
      );
      // The lifecycle queue now owns a DLight-only holder. Do not retain a
      // duplicate plaintext reference in this generic profile-deletion frame.
      dlightSeed = null;
      await lifecycleTeardown;
    } catch (error) {
      teardownError = error;
      console.warn(error);
    }

    // Redesign (refuseLast): the account record goes first, in its journal, and its coin list after
    // it. A stop in between leaves coin entries of a removed account, never an account without coins.
    if (options.refuseLast === true && !teardownError) {
      let remainingAccounts;
      try {
        remainingAccounts = await deleteUser(account.accountHash, {
          refuseLast: true,
          assertOwner: options.assertOwner,
          keepOpenableWith: options.keepOpenableWith,
        });
        accountDeleted = true;
        await removeAttestationsOfDeletedAccount(account.accountHash);
      } catch (error) {
        // The account stays, with its coins. The finally block rethrows; it never retries the
        // removal without the last-account rule.
        teardownError = error;
      }
      if (accountDeleted) {
        try {
          dispatchForAccount(setAccounts(remainingAccounts));
        } catch (error) {
          console.warn(error);
        }
      }
    }

    // With refuseLast, the coins go only after the account record is gone. After a failed native
    // teardown (a DLight wallet not erased) the coins stay, so a retry erases that wallet again.
    if (!teardownError && (options.refuseLast !== true || accountDeleted)) {
      try {
        await removeExistingCoin(
          null,
          account.id,
          dispatchForAccount,
          true,
          {...teardownContext, skipTeardown: true},
        );
      } catch (error) {
        if (!accountDeleted) teardownError = error;
        console.warn(error);
      }
    }
  } finally {
    clearDlightTeardownSeed(teardownContext);
    dlightSeed = null;

    if (accountDeleted) {
      // Done above.
    } else if (!teardownError) {
      const remainingAccounts = await deleteUser(account.accountHash);
      await removeAttestationsOfDeletedAccount(account.accountHash);

      try {
        dispatchForAccount(setAccounts(remainingAccounts));
      } catch (error) {
        console.warn(error);
      }
    } else {
      throw teardownError;
    }
  }

  return;
};

export const fetchUsers = async () => {
  const users = await updateUsers(storedUsers => {
    let nextUsers = storedUsers;

    // Update for new user representation post v0.2.0 while the user-root
    // exclusion queue covers both the read and the eventual write.
    if (
      nextUsers.some(value => value.encryptedKeys == null && value.encryptedKey)
    ) {
      console.warn('Updating users to key structure post v0.2.0');

      nextUsers = nextUsers.map(user => {
        if (user.encryptedKeys == null && user.encryptedKey) {
          return {
            id: user.id,
            accountHash: hashAccountId(user.id),
            encryptedKeys: {
              [ELECTRUM]: user.encryptedKey,
            },
            biometry: false,
            keyDerivationVersion:
              user.keyDerivationVersion == null
                ? 0
                : user.keyDerivationVersion,
            disabledServices:
              user.disabledServices == null ? {} : user.disabledServices,
            testnetOverrides:
              user.testnetOverrides == null ? {} : user.testnetOverrides,
          };
        }

        return user;
      });
    }

    // Update testnet overrides to include ETH in the same queued transaction.
    if (
      nextUsers.some(
        value =>
          value.testnetOverrides != null &&
          value.testnetOverrides.hasOwnProperty('VRSC') &&
          !value.testnetOverrides.hasOwnProperty('ETH'),
      )
    ) {
      console.warn('Updating testnet profile to account for goerli ETH');

      nextUsers = nextUsers.map(user => {
        if (
          user.testnetOverrides != null &&
          user.testnetOverrides.hasOwnProperty('VRSC') &&
          !user.testnetOverrides.hasOwnProperty('ETH')
        ) {
          return {
            ...user,
            testnetOverrides: {...user.testnetOverrides, ETH: 'GETH'},
          };
        }

        return user;
      });
    }

    return nextUsers;
  });

  return setAccounts(users);
};

export const authenticateAccount = async (
  account,
  password,
  deferSessionInitialization = false,
) => {
  let _keys = {};

  let seeds = account.encryptedKeys;

  return new Promise((resolve, reject) => {
    getActiveCoinList()
      .then(async activeCoins => {
        for (let i = 0; i < activeCoins.length; i++) {
          if (activeCoins[i].users.includes(account.id)) {
            _keys[activeCoins[i].id] = {};

            for (const channel of CHANNELS) {
             if (
                (activeCoins[i].compatible_channels.includes(channel) &&
                  seeds[channel]) ||
                (channel === DLIGHT_PRIVATE &&
                  seeds[DLIGHT_PRIVATE] &&
                  activeCoins[i].testnet &&
                  activeCoins[i].tags &&
                  activeCoins[i].tags.includes(IS_PBAAS)) ||
                channel === ETH ||
                channel === ERC20 ||
                channel === VRPC
              ) {
                try {
                  const seedChannel =
                    channel === ETH || channel === ERC20 || channel === VRPC
                      ? ELECTRUM
                      : channel;

                  if (seeds[seedChannel] == null) throw new Error('No seed for channel ' + seedChannel);

                  const decryptedSeed = decryptkey(password, seeds[seedChannel]);

                  if (!decryptedSeed) throw new Error('Failed to decrypt seed for channel ' + seedChannel);

                  const keyObj = await deriveKeyPair(
                    decryptedSeed,
                    activeCoins[i],
                    channel,
                    account.keyDerivationVersion == null
                      ? 0
                      : account.keyDerivationVersion,
                  );

                  _keys[activeCoins[i].id][channel] = {
                    pubKey: keyObj.pubKey,
                    encryptedPrivKey: await encryptkey(
                      password,
                      keyObj.privKey,
                    ),
                    encryptedViewingKey:
                      keyObj.viewingKey == null
                        ? null
                        : await encryptkey(password, keyObj.viewingKey),
                    addresses: keyObj.addresses,
                  };
                } catch (e) {
                  console.warn(
                    `Key generation failed for ${activeCoins[i].display_ticker} channel ${channel}`,
                  );
                  console.warn(e);
                }
              }
            }
          }
        }

        const activeAccount = {
              id: account.id,
              accountHash: account.accountHash
                ? account.accountHash
                : hashAccountId(account.id),
              seeds,
              keys: _keys,
              paymentMethods: {},
              biometry: account.biometry ? true : false,
              // "Lock your wallet" (option B): the session password is the phone lock secret.
              deviceLock: account.deviceLock === true,
              hideSeedWarnings: !!(account.hideSeedWarnings),
              keyDerivationVersion:
                account.keyDerivationVersion == null
                  ? 0
                  : account.keyDerivationVersion,
              disabledServices:
                account.disabledServices == null
                  ? account.encryptedKeys && account.encryptedKeys[WYRE_SERVICE]
                    ? {}
                    : {[WYRE_SERVICE_ID]: true}
                  : account.disabledServices,
              testnetOverrides:
                account.testnetOverrides == null
                  ? {}
                  : account.testnetOverrides,
            };

        let sessionKey = null;
        let sessionCredentialMutationStarted = false;

        try {
          if (!deferSessionInitialization) {
            sessionCredentialMutationStarted = true;
            sessionKey = await initSession(password);
          }

          resolve(authenticateUser(activeAccount, sessionKey));
        } catch (sessionError) {
          if (sessionCredentialMutationStarted) {
            try {
              await removeSessionCredential();
            } catch (credentialError) {
              console.warn(credentialError);
            }
            store.dispatch(signOut());
          }

          throw sessionError;
        }
      })
      .catch(err => reject(err));
  });
};

export const validateLogin = (
  account,
  password,
  deferSessionInitialization = false,
  alertOnFail = true,
) => {
  return new Promise((resolve, reject) => {
    checkPinForUser(password, account.id, alertOnFail, true)
      .then(() => {
        return authenticateAccount(
          account,
          password,
          deferSessionInitialization,
        );
      })
      .then(loginData => {
        resolve(loginData);
      })
      .catch(err => {
        reject(err);
        console.warn(err);
      });
  });
};

export const addKeypairs = async (
  coinObj,
  keys,
  derivationVersion = KEY_DERIVATION_VERSION,
  requestContext = null,
) => {
  const sessionScope = getRequestSessionScope(requestContext);
  const assertCurrent = () =>
    assertRequestSessionCurrent(sessionScope, requestContext);
  assertCurrent();
  let keypairs = {};
  const coinID = coinObj.id;
  const accountPass = await requestPassword();
  assertCurrent();
  const accountSeeds = await requestSeeds();
  assertCurrent();

  for (const seedType of CHANNELS) {
    assertCurrent();
    const seed = accountSeeds[seedType]
      ? accountSeeds[seedType]
      : accountSeeds[ELECTRUM];

    if (!seed) throw new Error('No seed found for account');
    
    if (
      (coinObj.compatible_channels.includes(seedType) &&
      (seedType !== DLIGHT_PRIVATE || accountSeeds[seedType])) ||
      (seedType === DLIGHT_PRIVATE &&
        accountSeeds[DLIGHT_PRIVATE] &&
        coinObj.testnet &&
        coinObj.tags &&
        coinObj.tags.includes(IS_PBAAS))
    ) {
      const keyObj = await deriveKeyPair(
        seed,
        coinObj,
        seedType,
        derivationVersion,
      );
      assertCurrent();

      keypairs[seedType] = {
        pubKey: keyObj.pubKey,
        encryptedPrivKey: await encryptkey(accountPass, keyObj.privKey),
        encryptedViewingKey:
          keyObj.viewingKey == null
            ? null
            : await encryptkey(accountPass, keyObj.viewingKey),
        addresses: keyObj.addresses,
      };
      assertCurrent();
    }
  }

  assertCurrent();
  return scopeSessionAction(
    updateAccountKeys({...keys, [coinID]: keypairs}),
    sessionScope,
  );
};
