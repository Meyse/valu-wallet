import Store from "../../store";
import * as Keychain from 'react-native-keychain';
import { primitives } from "verusid-ts-client";
import { VALU_SERVICE_ID } from "../constants/services";
import { VRPC } from "../constants/intervalConstants";
import { AUTHENTICATE_VALU_SERVICE, DEAUTHENTICATE_VALU_SERVICE } from "../constants/storeType";
import { AccountBasedFintechApiTemplate } from "./ServiceTemplates";
import ValuService, { VALU_AUTH_CODES } from './ValuService'
import { coinsList } from '../CoinData/CoinsList'
import { signIdProvisioningRequest } from '../api/channels/vrpc/requests/signIdProvisioningRequest';
import { requestServiceStoredData } from '../auth/authBox';

// Keychain service name for one profile's v2 credentials on one network
const credentialService = (accountHash, network) => `valu.api.v2.${accountHash}.${network}`;

// The networks a profile can have a Valu login for (networkContext).
const LOGIN_NETWORKS = ['VRSC', 'VRSCTEST'];

// Refresh the attestation challenge this long before the server expires it
const ATTESTATION_CHALLENGE_MARGIN_MS = 60 * 1000;

const nowSeconds = () => Math.floor(Date.now() / 1000);

const LOGIN_SCOPE_CHANGED = "The profile changed while signing in to Valu";

export class ValuApi extends AccountBasedFintechApiTemplate {
  constructor() {
    super(VALU_SERVICE_ID, {
        authenticate: (seed) => this.authenticate(seed),
        reset: () => this.reset(),
        getAccount: (payload) => this.getAccount(payload),
        updateAccount: (payload) => this.updateAccount(payload),
        listPaymentMethods: (payload) => this.listPaymentMethods(payload),
        createPaymentMethod: (payload) => this.createPaymentMethod(payload),
        deletePaymentMethod: (payload) => this.deletePaymentMethod(payload),
        getTransferHistory: (payload) => this.getTransferHistory(payload),
        getRates: async (payload) => this.getRates(payload),
        sendTransaction: async (payload) => this.sendTransaction(payload),
        preflightTransaction: async (payload) => this.preflightTransaction(payload),
        getTransferInstructions: async (payload) => this.getTransferInstructions(payload),
        getAttestationPaymentStatus: async (payload) => this.getAttestationPaymentStatus(payload),
        getAttestationPaymentURL: async (payload) => this.getAttestationPaymentURL(payload), 
        getValuIdDeepLink: async (payload) => this.getValuIdDeepLink(payload),   
        getValuAttestationStatus: async (payload) => this.getValuAttestationStatus(payload),
        getOnRampOptions: async (payload) => this.getOnRampOptions(payload),
        getOnRampURL: async (payload) => this.getOnRampURL(payload),
        checkIdentityAvailable: async (payload) => this.checkIdentityAvailable(payload),
        startSumsubSession: async (payload) => this.startSumsubSession(payload),
        getSumsubSdkToken: async (payload) => this.getSumsubSdkToken(payload),
        checkPopEligibility: async (payload) => this.checkPopEligibility(payload),
        claimSponsoredAttestation: async (payload) => this.claimSponsoredAttestation(payload),
    });

    // In-memory credentials and logins, keyed by `${accountHash}:${network}`
    this.credentials = {};
    this.loginsInFlight = {};
    this.attestationChallenges = {};

    this.service = this.buildService();
  }

  buildService() {
    // sessionScope: the profile and session the request was signed for (see ValuService.signConfig).
    // Credential lookup and the login that recovers a rejected key stay with it.
    return ValuService.build(() => this.networkContext, {
      sessionScope: () => this.currentSessionScope(),
      getCredentials: (network, sessionScope) => this.getCredentials(network, sessionScope),
      onCredentialsRejected: (network, code, sessionScope) =>
        this.walletLogin(network, { replaceStored: true, sessionScope }),
    });
  }

  get network() {
    return this.networkContext.network;
  }

  get accountId() {
    return this.credentials[this.credentialKey(this.network)]?.accountId ?? null;
  }

  get apiKey() {
    return this.credentials[this.credentialKey(this.network)]?.apiKey ?? null;
  }

  get activeAccount() {
    const activeAccount = Store.getState().authentication.activeAccount;
    if (activeAccount == null || activeAccount.accountHash == null) {
      throw new Error("You must be signed in to use the Valu service");
    }
    return activeAccount;
  }

  // Verus + EVM network the active profile is on, sent to the Valu API with every request
  get networkContext() {
    const testnetOverrides = Store.getState().authentication.activeAccount?.testnetOverrides || {};
    const isTestnet = Object.keys(testnetOverrides).length > 0;
    const ethCoinId = isTestnet && testnetOverrides.ETH ? testnetOverrides.ETH : 'ETH';

    return {
      network: isTestnet ? "VRSCTEST" : "VRSC",
      evmNetwork: coinsList[ethCoinId]?.network || (isTestnet ? "sepolia" : "homestead"),
    };
  }

  credentialKey(network, accountHash = this.activeAccount.accountHash) {
    return `${accountHash}:${network}`;
  }

  // The wallet's primary R-address on `network`: the address the Valu account is bound to
  getWalletRAddress(network = this.network) {
    const address = this.activeAccount.keys?.[network]?.[VRPC]?.addresses?.[0];
    if (!address) throw new Error(`No ${network} wallet address is available to sign in to Valu`);
    return address;
  }

  // Signs a LoginConsentProvisioningRequest with the wallet's R-address key.
  // Returns the request as base64, the format the Valu API expects.
  // requestContext (optional): {sessionScope} binds the key read to that profile and session.
  async signWalletChallenge(network, challengeId, name = '', requestContext = null) {
    const provisionRequest = new primitives.LoginConsentProvisioningRequest({
      signing_address: this.getWalletRAddress(network),
      challenge: new primitives.LoginConsentProvisioningChallenge({
        challenge_id: challengeId,
        created_at: nowSeconds(),
        name,
      }),
    });

    const signed = await signIdProvisioningRequest({ id: network }, provisionRequest, requestContext);
    return signed.toBuffer().toString('base64');
  }

  // ── Credential store (Keychain / Android Keystore) ───────────────────────────

  async readStoredCredentials(network, accountHash = this.activeAccount.accountHash) {
    try {
      const stored = await Keychain.getGenericPassword({
        service: credentialService(accountHash, network),
      });
      if (!stored || !stored.username || !stored.password) return null;

      const { apiSecret, accountId } = JSON.parse(stored.password);
      if (typeof apiSecret !== 'string' || apiSecret.length === 0) return null;

      return { apiKey: stored.username, apiSecret, accountId: accountId ?? null };
    } catch (e) {
      console.warn("Could not read stored Valu credentials:", e?.message);
      return null;
    }
  }

  // accountHash: the profile the login ran for (never the one that is active by the time it ends)
  async writeStoredCredentials(network, { apiKey, apiSecret, accountId }, accountHash = this.activeAccount.accountHash) {
    await Keychain.setGenericPassword(apiKey, JSON.stringify({ apiSecret, accountId }), {
      service: credentialService(accountHash, network),
      accessible: Keychain.ACCESSIBLE.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
    });
  }

  clearCredentials = async (network = this.network) => {
    const key = this.credentialKey(network);
    delete this.credentials[key];
    delete this.attestationChallenges[key];
    try {
      await Keychain.resetGenericPassword({
        service: credentialService(this.activeAccount.accountHash, network),
      });
    } catch (e) {
      console.warn("Could not clear stored Valu credentials:", e?.message);
    }
  };

  // A profile removed, or its name taken by a new profile: its login goes from memory and secure
  // storage. Account hashes come from profile names, so another wallet under this name would else
  // sign its requests with this login (review 2026-12-18). Throws when a stored login could not be
  // removed; logs nothing.
  forgetLogin = async (accountHash) => {
    if (!accountHash) return;
    for (const network of LOGIN_NETWORKS) {
      const key = this.credentialKey(network, accountHash);
      delete this.credentials[key];
      delete this.attestationChallenges[key];
    }
    await Promise.all(
      LOGIN_NETWORKS.map(network => Keychain.resetGenericPassword({ service: credentialService(accountHash, network) }))
    );
  };

  // Old app versions kept the seed-derived login's apiKey in the service's stored data.
  // It is useless now (and its secret leaked), so drop it once the wallet login works.
  async removeLegacyLoginDetails() {
    try {
      const serviceData = await requestServiceStoredData(VALU_SERVICE_ID);
      if (serviceData?.loginDetails == null) return;

      // Required lazily: the services dispatcher imports ValuProvider (circular import)
      const { modifyServiceStoredDataForUser } = require('../../actions/actions/services/dispatchers/services');
      const { loginDetails, ...rest } = serviceData;
      await modifyServiceStoredDataForUser(rest, VALU_SERVICE_ID, this.activeAccount.accountHash);
    } catch (e) {
      console.warn("Could not remove legacy Valu login details:", e?.message);
    }
  }

  // ── Auth service ─────────────────────────────────────────────────────────────

  // The given sessionScope, else the profile and session active now. Throws when signed out, or
  // (code SESSION_CHANGED) when the given scope is no longer the active one.
  scopeForCall(sessionScope, message) {
    const scope = sessionScope ?? this.currentSessionScope();
    this.assertSessionScope(scope, message);
    if (scope.accountHash == null) throw new Error("You must be signed in to use the Valu service");
    return scope;
  }

  // Credentials for `network`: memory, then secure storage, then a wallet login.
  // sessionScope (optional): the profile and session they are for; default the active ones.
  // Never returns, or logs in for, another profile.
  getCredentials = async (network = this.network, sessionScope = null) => {
    const scope = this.scopeForCall(sessionScope, LOGIN_SCOPE_CHANGED);
    const key = this.credentialKey(network, scope.accountHash);
    if (this.credentials[key]) return this.credentials[key];

    const stored = await this.readStoredCredentials(network, scope.accountHash);
    this.assertSessionScope(scope, LOGIN_SCOPE_CHANGED);
    if (stored) {
      this.credentials[key] = stored;
      this.markAuthenticated(network);
      return stored;
    }

    return await this.walletLogin(network, { sessionScope: scope });
  };

  // Whether a request for the profile of sessionScope (default the active one) on `network` needs no
  // new wallet login now: its credentials are in memory (a login or a stored login read in this app
  // run). Never throws; reads no storage.
  hasSession = (network = this.network, sessionScope = null) => {
    try {
      const scope = this.scopeForCall(sessionScope, LOGIN_SCOPE_CHANGED);
      return this.credentials[this.credentialKey(network, scope.accountHash)] != null;
    } catch (e) {
      return false;
    }
  };

  // Proves wallet ownership to the server and gets apiKey + apiSecret.
  // Only one login runs per profile and network; parallel callers share it.
  // sessionScope (optional): the profile and session to log in for; default the active ones. The
  // login stops (code SESSION_CHANGED) once another is active: nothing is signed, sent or stored
  // for the wrong profile.
  walletLogin = async (network = this.network, { replaceStored = false, sessionScope = null } = {}) => {
    const scope = this.scopeForCall(sessionScope, LOGIN_SCOPE_CHANGED);
    const key = this.credentialKey(network, scope.accountHash);

    if (this.loginsInFlight[key] == null) {
      const login = (async () => {
        if (replaceStored) {
          delete this.credentials[key];
          delete this.attestationChallenges[key];
        }

        const credentials = await this.runWalletLogin(network, scope);

        // Another profile or session opened while the login ran: keep nothing.
        this.assertSessionScope(scope, LOGIN_SCOPE_CHANGED);

        this.credentials[key] = credentials;
        this.markAuthenticated(network);
        await this.writeStoredCredentials(network, credentials, scope.accountHash);
        if (this.inSessionScope(scope)) await this.removeLegacyLoginDetails();

        return credentials;
      })().finally(() => {
        if (this.loginsInFlight[key] === login) delete this.loginsInFlight[key];
      });
      this.loginsInFlight[key] = login;
    }

    return await this.loginsInFlight[key];
  };

  // sessionScope: the profile and session the login is for. Checked before the challenge is
  // signed and before the signed challenge is sent.
  async runWalletLogin(network, sessionScope, attempt = 0) {
    try {
      const challenge = await this.service.requestLoginChallenge(network);
      if (!challenge?.success || !challenge.challengeId) {
        throw new Error(challenge?.error || "Could not get a Valu login challenge");
      }

      this.assertSessionScope(sessionScope, LOGIN_SCOPE_CHANGED);
      const request = await this.signWalletChallenge(network, challenge.challengeId, '', { sessionScope });
      this.assertSessionScope(sessionScope, LOGIN_SCOPE_CHANGED);
      const res = await this.service.submitWalletLogin(network, request);

      if (!res?.success || !res.apiKey || !res.apiSecret) {
        throw new Error(res?.error || "Valu login failed");
      }

      return { apiKey: res.apiKey, apiSecret: res.apiSecret, accountId: res.authenticatedAs ?? null };
    } catch (e) {
      // A used/expired challenge just needs a fresh one
      if (e?.code === VALU_AUTH_CODES.CHALLENGE_INVALID && attempt === 0) {
        return await this.runWalletLogin(network, sessionScope, attempt + 1);
      }
      if (e?.code === VALU_AUTH_CODES.INVALID) {
        throw new Error("Valu could not verify your wallet signature. Check that your device clock is correct and try again.");
      }
      throw e;
    }
  }

  markAuthenticated(network) {
    if (network !== this.network) return;

    Store.dispatch({
      type: AUTHENTICATE_VALU_SERVICE,
      payload: {
        accountId: this.accountId,
      },
    });
  }

  // Kept for existing callers. The seed is no longer used: the login is proved with the
  // wallet's R-address key, and the server issues the signing secret.
  authenticate = async (_seed = null, reauthenticate = false) => {
    const network = this.network;
    const credentials = reauthenticate
      ? await this.walletLogin(network, { replaceStored: true })
      : await this.getCredentials(network);

    return { apiKey: credentials.apiKey, authenticatedAs: credentials.accountId };
  };

  // Clears in-memory state on sign out. Stored credentials stay so the next sign in
  // doesn't need a new wallet login.
  reset = () => {
    this.credentials = {};
    this.loginsInFlight = {};
    this.attestationChallenges = {};
    this.service = this.buildService();
    Store.dispatch({
      type: DEAUTHENTICATE_VALU_SERVICE,
    });
  };

  // ── /attestation-status ─────────────────────────────────────────────────────

  // The profile and session active now, as a sessionScope
  currentSessionScope() {
    const auth = Store.getState().authentication;
    return { sessionScoped: true, accountHash: auth.activeAccount?.accountHash ?? null, sessionEpoch: auth.sessionEpoch || 0 };
  }

  inSessionScope(sessionScope) {
    if (sessionScope == null) return true;
    const auth = Store.getState().authentication;
    return (
      sessionScope.accountHash === (auth.activeAccount?.accountHash ?? null) &&
      sessionScope.sessionEpoch === (auth.sessionEpoch || 0)
    );
  }

  // sessionScope (optional): {sessionScoped: true, accountHash, sessionEpoch}, the profile and
  // session a read or login began for (see sessionScopeOf). Throws an error with code
  // SESSION_CHANGED when another profile or session is active now: a read never goes on for the
  // profile that is active by then.
  assertSessionScope(sessionScope, message = "The profile changed while reading the Valu attestation status") {
    if (this.inSessionScope(sessionScope)) return;
    const error = new Error(message);
    error.code = 'SESSION_CHANGED';
    throw error;
  }

  // A server challenge for /attestation-status, reused until shortly before it expires
  getAttestationChallengeId = async ({ refresh = false, sessionScope = null } = {}) => {
    this.assertSessionScope(sessionScope);
    const key = this.credentialKey(this.network);
    const cached = this.attestationChallenges[key];

    if (!refresh && cached && cached.expiresAt - ATTESTATION_CHALLENGE_MARGIN_MS > Date.now()) {
      return cached.challengeId;
    }

    const res = await this.service.getAuthChallenge('attestation-status', {
      valuGuard: () => this.assertSessionScope(sessionScope),
    });
    // The challenge belongs to the api key of the profile it was asked for: never kept or used
    // for another.
    this.assertSessionScope(sessionScope);
    if (!res?.success || !res.challengeId) {
      throw new Error(res?.error || "Could not get a Valu attestation challenge");
    }

    this.attestationChallenges[key] = {
      challengeId: res.challengeId,
      expiresAt: Date.parse(res.expiresAt) || Date.now() + 5 * 60 * 1000,
    };
    return res.challengeId;
  };

  // Signs a fresh attestation-status proof and fetches the status. Returns the reply and
  // the signed request (also accepted by /attestation-retry-new-payment).
  // sessionScope (optional, default the profile and session active at entry): the read stays with
  // that profile and session through the challenge, the signature, the request and the retry; it
  // throws (code SESSION_CHANGED) once another is active, and sends nothing more.
  checkAttestationStatus = async ({ sessionScope: givenScope = null } = {}) => {
    const sessionScope = givenScope ?? this.currentSessionScope();
    const guard = () => this.assertSessionScope(sessionScope);
    const send = async (refresh) => {
      const challengeId = await this.getAttestationChallengeId({ refresh, sessionScope });
      guard();
      const request = await this.signWalletChallenge(
        this.network,
        challengeId,
        "Valu attestation session",
        { sessionScope }
      );
      guard();
      const reply = await this.service.getAttestationPaymentStatus({ request }, { valuGuard: guard });
      guard();
      return { reply, request };
    };

    let result = await send(false);
    if (result.reply?.success === false && result.reply.error === "Invalid or expired provisioning request.") {
      result = await send(true);
    }
    return result;
  };

  getAccount = async (accountId) => {

    let account = await this.service.getaccount(accountId || this.accountId);
    return account;
  };

  updateAccount = async ({ accountId, updateObj }) => {
    return await this.service.updateAccount(
      accountId == null ? this.accountId : accountId,
      updateObj
    );
  };

  getAccount = async (payload = {}) => {
    const { accountId } = payload;
    return await this.service.getAccount(accountId == null ? this.accountId : accountId);
  };

  loadValuCoinAddresses = async () => {};

  getAttestationPaymentStatus = async (payload) => {
    return await this.service.getAttestationPaymentStatus(payload);
  }

  getAttestationPaymentURL = async () => {  
    return await this.service.getAttestationPaymentURL();
  }

  // options (optional): {valuSessionScope, valuGuard} (ValuService.signConfig).
  getValuIdDeepLink = async (payload = {}, options = undefined) => {
    return await this.service.getValuIdDeepLink(payload, options);
  }

  // body (optional): {credential: "humanpass"} asks for the HumanPass offer (the new UI); the old
  // UI callers send no body. options (optional): {valuSessionScope, valuGuard} (ValuService.signConfig).
  getValuAttestationStatus = async (body = undefined, options = undefined) => {
    return await this.service.getValuAttestationStatus(body, options);
  }

  getOnRampOptions = async (payload) => {
    return await this.service.getOnRampOptions(payload);
  }

  getOnRampURL = async (payload) => {
    return await this.service.getOnRampURL(payload);
  } 

  getOnRampStatus = async (requestId) => {
    return await this.service.getOnRampStatus(requestId);
  }

  getOffRampOptions = async (payload) => {
    return await this.service.getOffRampOptions(payload);
  }

  getOffRampURL = async (payload) => {
    return await this.service.getOffRampURL(payload);
  } 

  authenticateRegisteredUser = async () => {
    return await this.service.authenticateRegisteredUser();
  }

  checkIdentityAvailable = async (identityName, options = undefined) => {
    return await this.service.checkIdentityAvailable(identityName, options);
  }

  provisionIdentityRequest = async (payload, options = undefined) => {
    return await this.service.provisionIdentityRequest(payload, options);
  }

  startSumsubSession = async (payload) => {
    return await this.service.startSumsubSession(payload);
  }

  getSumsubSdkToken = async (payload) => {
    return await this.service.getSumsubSdkToken(payload);
  }

  checkPopEligibility = async (payload) => {
    return await this.service.checkPopEligibility(payload);
  }

  claimSponsoredAttestation = async (payload) => {
    return await this.service.claimSponsoredAttestation(payload);
  }

  initiateIAPSession = async () => {
    return await this.service.initiateIAPSession();
  }

  confirmIAPPayment = async (payload) => {
    return await this.service.confirmIAPPayment(payload);
  }

  retryAttestationPayment = async (payload) => {
    return await this.service.retryAttestationPayment(payload);
  }

  // ── USDC → vUSDC onramp ──────────────────────────────────────────────────────

  getUsdcDepositInfo = async () => {
    return await this.service.getUsdcDepositInfo();
  };

  initiateUsdcToVerus = async (payload) => {
    return await this.service.initiateUsdcToVerus(payload);
  };

  getUsdcConversionStatus = async (conversionId) => {
    return await this.service.getUsdcConversionStatus(conversionId);
  };

  getActiveUsdcConversions = async () => {
    return await this.service.getActiveUsdcConversions();
  };

  getUsdcConversionHistory = async () => {
    return await this.service.getUsdcConversionHistory();
  };

  // ── Part A: vUSDC → EVM USDC (offramp from Verus) ────────────────────────────

  getVerusToEvmDepositInfo = async () => {
    return await this.service.getVerusToEvmDepositInfo();
  };

  initiateVerusToEvmOfframp = async (payload) => {
    return await this.service.initiateVerusToEvmOfframp(payload);
  };

  getVerusToEvmStatus = async (conversionId) => {
    return await this.service.getVerusToEvmStatus(conversionId);
  };

  getActiveVerusToEvmConversions = async () => {
    return await this.service.getActiveVerusToEvmConversions();
  };

  getVerusToEvmHistory = async () => {
    return await this.service.getVerusToEvmHistory();
  };

  // ── Part B: EVM USDC → Fiat (Paybis cashout) ─────────────────────────────────

  getEvmToFiatOptions = async (payload) => {
    return await this.service.getEvmToFiatOptions(payload);
  };

  initiateEvmToFiat = async (payload) => {
    return await this.service.initiateEvmToFiat(payload);
  };

  getEvmToFiatPaymentDetails = async (requestId) => {
    return await this.service.getEvmToFiatPaymentDetails(requestId);
  };

  getEvmToFiatStatus = async (requestId) => {
    return await this.service.getEvmToFiatStatus(requestId);
  };

}