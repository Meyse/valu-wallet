/* eslint-disable no-bitwise */
// The transaction of ../types/changeId.js: read the ID, find what pays, build, check and send. Every step
// is the code of the old screen (utils/deeplink/handlers, utils/identityUpdate, IdentityUpdateRequestInfo
// steps/ConfirmPayStep.js). New here is only the order and the words of what can stop it.
// The transaction is built before the page shows, and the page lists what is in it (changes.js).
// So what goes out is what was shown: the send takes that same transaction or stops.
import {GenericResponse, Identity, IdentityUpdateRequestDetails} from 'verus-typescript-primitives';
import {isNetworkFailure} from '../../credentials/credentialRequests';
import {PROBLEM, problemError, problemOf} from '../problems';
import {coinsOf, identityChanges} from './changes';

// The smallest fee of the network (0.0001). Less than this cannot pay any change.
const SMALLEST_FEE = 10000;
export const SEND_LIMIT_MS = 90000;

const LOOK_AGAIN = 'Nothing was sent. Tap Try again to see the changes as they are now.';
const stop = (title, text, more = {}) => problemError({kind: 'stopped', final: false, title, text, ...more});

const STOP = {
  changed: () => stop('Your ID changed', `Your ID changed after you opened this request. ${LOOK_AGAIN}`, {retry: true}),
  old: () => stop('Look at this again', `The network moved on after you opened this request. ${LOOK_AGAIN}`, {retry: true}),
  pending: () => stop('A change is on its way', 'An earlier change of this ID waits for the network. This takes a few minutes. Then tap Try again.', {retry: true}),
  low: ticker => stop('Balance too low', `The network fee is paid in ${ticker}, and this profile has too little of it. Add ${ticker}, then tap Try again.`, {retry: true, payer: true, low: true}),
  notYours: name => stop('Not controlled by this profile', `This profile does not have the keys of ${name}. Open the profile that has them.`),
  otherId: name => stop('Another ID must approve', `${name} must approve this change, and this profile does not have its keys.`),
  multisig: (name, have, need) => stop('More signatures needed', `${name} needs ${need} signatures, and this profile has ${have}. Valu Wallet cannot collect signatures from other wallets.`),
  revoked: name => stop('ID revoked', `${name} is revoked, so it cannot approve this change.`),
  locked: name => stop('ID locked', `${name} must approve this change, and it is locked. Unlock it, then open the request again.`, {retry: true}),
  lockedSource: () => stop('ID locked', 'The ID that pays the fee is locked. Unlock it or add money to another address, then tap Try again.', {retry: true, payer: true}),
  control: () => stop('Not possible here', 'A currency or a control token controls this ID. Valu Wallet cannot make this change.'),
  lockRule: () => stop('Time lock cannot change', 'This request wants to end or shorten the time lock of this ID too early. The network does not allow that.'),
  selfRevoke: () => stop('Cannot revoke this ID', 'This ID is its own recovery ID, so nobody could bring it back. The network does not allow that.'),
  oldKind: () => stop('Not possible here', 'This ID has an old format that Valu Wallet cannot change.'),
  noCoin: ticker => stop(`${ticker} is not on`, `Turn on ${ticker} in Money, then tap Try again.`, {retry: true}),
  // needsPrivate: the sheet offers the step that adds it (privateAddress/usePrivateStep.js).
  noPrivate: () => stop('No private address', 'Credentials are saved encrypted on this ID, so it needs a private address, and it has none.', {needsPrivate: 'id'}),
  otherPrivate: () => stop('Other private address', 'The private address of this ID is not from this profile, so Valu Wallet cannot encrypt the credentials for you.'),
  noSeed: () => stop('No private address', 'Credentials are saved encrypted, so this profile needs a private address, and it has none.', {needsPrivate: 'id'}),
  manyInputs: () => stop('Too many small payments', 'This address received too many payments to pay a fee from. Pay from another address.', {retry: true, payer: true}),
  spent: () => stop('This money is not ready', 'The money that pays the fee waits for the network. Pay from another address, or wait a few minutes and tap Try again.', {retry: true, payer: true}),
  payerBlocked: () => stop('This address cannot pay', 'This profile cannot sign alone for the address that pays the fee. Pay from another address.', {retry: true, payer: true}),
  payerUnfit: () => stop('This address cannot pay', 'Valu Wallet could not take only the network fee from this address. Nothing was sent. Pay from another address.', {retry: true, payer: true}),
  notPaid: () => stop('The fee could not be paid', 'Valu Wallet could not get the fee ready. Check the balance and your connection, then tap Try again.', {retry: true, payer: true}),
  server: () => stop('The network did not answer', 'A server of the network answered with an error. Nothing was sent. Wait a minute, then tap Try again.', {retry: true}),
  notBuilt: () => stop('This change is not ready', 'Valu Wallet could not prepare this change. Nothing was sent. Try again later.', {retry: true}),
  notSent: () => stop('Not sent', `Valu Wallet could not finish the last checks. ${LOOK_AGAIN}`, {retry: true}),
  session: () => stop('The profile changed', 'Nothing was sent. Open the request again.', {retry: true}),
  slow: () => stop('This takes too long', `The network did not answer in time. ${LOOK_AGAIN}`, {retry: true}),
  refused: () => stop('Change not accepted', `The network did not accept this change. ${LOOK_AGAIN}`, {retry: true}),
};

// The app's own words for an expired request and for another network. A server's words come through the
// same way (a certificate can expire too), so only these exact ones end the request.
const EXPIRED = new Set([
  'This identity update request has expired.',
  'This identity update request has expired or leaves fewer than four blocks for inclusion. Request a new update.',
  'The identity update request has an invalid or expired expiry height.',
  'Authentication request has expired.',
]);
const OTHER_NETWORK = 'The identity update request is for a different network.';

// For the log: the code of an error, else a fixed word for it. Never its text: that can hold a name or an address.
const LOG_WORDS = [
  [/^Couldn't verify prevout/, 'PREVOUT_NOT_FOUND'],
  [/^Couldn't fund|insufficient/i, 'NOT_FUNDED'],
  [/no such mempool|no information available about transaction/i, 'TX_NOT_FOUND'],
  [/network returned an invalid response|unable to verify the identity update network/i, 'NO_ANSWER'],
  [/^The prepared /, 'PREPARED_DIFFERS'],
  [/expir/i, 'EXPIRY'],
  [/\bfees?\b/i, 'FEE'],
  [/funding|currency/i, 'FUNDING_CHECK'],
  [/signature|signing|authority/i, 'AUTHORITY_CHECK'],
];
const logCode = e => {
  if (/^[A-Z][A-Z0-9_]*$|^-?\d+$/.test(String(e?.code))) return e.code;
  return LOG_WORDS.find(([words]) => words.test(String(e?.message ?? '')))?.[1] ?? (e instanceof TypeError ? 'TYPE_ERROR' : 'UNKNOWN');
};
const logStop = e => {
  if (!e?.problem) console.warn(`Change ID stopped: ${logCode(e)}`);
};

// Why the update code stopped, as a page of the sheet. `payer` in it: only this way to pay is the matter.
function stopFor(e) {
  if (e?.problem) return e;
  if (e?.code === 'TIMEOUT' || isNetworkFailure(e)) return problemError({final: false, ...problemOf(e)});
  const message = String(e?.message ?? '');
  if (e?.code === 'SESSION_CHANGED') return STOP.session();
  if (e?.code === 'SERVER') return STOP.server();
  // The server does not find the transaction that the money of the fee comes from: it is too new for it.
  if (/^Couldn't verify prevout/.test(message)) return STOP.spent();
  // Nor the transaction of the ID (it changed just now), or it gives no answer that can be read.
  if (/no such mempool|no information available about transaction|network returned an invalid response|unable to verify the identity update network/i.test(message)) return STOP.server();
  if (e?.code === 'LOCKED_AUTHORITY') return STOP.lockedSource();
  if (e?.code === 'FUND_RAW_TRANSACTION_MANY_UTXOS') return STOP.manyInputs();
  if (EXPIRED.has(message)) return problemError(PROBLEM.expired);
  if (e?.code === 'REVIEW_CHANGED') return /identity changed|authority changed/i.test(message) ? STOP.changed() : STOP.old();
  if (e?.code === 'CREDENTIAL_NO_PRIVATE_ADDRESS') return STOP.noPrivate();
  if (e?.code === 'CREDENTIAL_PRIVATE_ADDRESS_MISMATCH') return STOP.otherPrivate();
  if (/shielded address\) seed/i.test(message)) return storeState().authentication.activeAccount?.seeds?.dlight_private != null ? problemError(PROBLEM.keyNotLoaded) : STOP.noSeed();
  if (/update has expired/i.test(message)) return STOP.old();
  if (/identity lock cannot|pending identity unlock|pending unlock/i.test(message)) return STOP.lockRule();
  if (/self-recovering/i.test(message)) return STOP.selfRevoke();
  if (/pre-PBaaS/i.test(message)) return STOP.oldKind();
  if (/control-token authorization/i.test(message)) return STOP.control();
  return null;
}

// The library gives a lost connection or a time-out as an error of the server too.
const rpc = response => {
  const error = response?.error;
  if (isNetworkFailure(error)) throw Object.assign(new Error('Network error.'), {code: 'ERR_NETWORK'});
  if (error || response?.result === undefined) {
    // For the log only: the number tells why, the text can hold a name.
    console.warn(`Change ID: the server answered with error ${Number(error?.code) || 'unknown'}.`);
    throw Object.assign(new Error('The server answered with an error.'), {code: 'SERVER'});
  }
  return response.result;
};

const storeState = () => require('../../../store').default.getState();
const activeCoin = systemID => storeState().coins?.activeCoinsForUser?.find(c => c.currency_id === systemID) ?? null;

const walletAddresses = coin => {
  const keys = storeState().authentication.activeAccount?.keys;
  const list = (keys?.[coin.id]?.vrpc?.addresses ?? []).map(a => (typeof a === 'string' ? a : a?.address)).filter(Boolean);
  return list;
};

// The addresses that can pay: the wallet cards of this coin on its own network.
function payingCards(coin, systemID) {
  const cards = storeState().coinMenus?.allSubWallets?.[coin.id] ?? [];
  return cards
    .filter(card => card.network)
    .map(card => {
      const [channel, address, network] = (card.api_channels?.send ?? card.channel ?? '').split('.');
      return {key: `${coin.id}:${address}`, name: card.name || address, address, channel, network};
    })
    .filter((card, i, all) => card.channel === 'vrpc' && card.address && card.network === systemID && all.findIndex(c => c.key === card.key) === i);
}

// Who must approve on the chain, and whether this wallet can (the send checks it again, with the keys).
async function assertControl({systemID, current, updated, wallet, names, height}) {
  const {requiredIdentityAuthorities} = require('../../../utils/identityUpdate/verifiedSubmission');
  const {getIdentity} = require('../../../utils/api/channels/verusid/callCreators');
  const own = current.getIdentityAddress();
  let authorities;
  try {
    authorities = requiredIdentityAuthorities(current, updated);
  } catch (e) {
    throw STOP.control();
  }
  for (const address of authorities) {
    const id = address === own ? null : rpc(await getIdentity(systemID, address))?.identity;
    const name = names[address] ?? address;
    const primary = id ? id.primaryaddresses : current.primaryAddresses.map(a => a.toAddress());
    const need = id ? id.minimumsignatures : current.minSigs.toNumber();
    const flags = id ? id.flags : current.flags.toNumber();
    const have = primary.filter(a => wallet.includes(a)).length;
    if (flags & 0x8000) throw STOP.revoked(name);
    if (!have) throw id ? STOP.otherId(name) : STOP.notYours(name);
    if (have < need) throw STOP.multisig(name, have, need);
    if (id && (flags & 2 || id.timelock > height)) throw STOP.locked(name);
  }
}

// Can this wallet spend from the address that pays? (The send checks it again, with the keys.)
async function assertPayer({systemID, card, wallet, height}) {
  const {getIdentity} = require('../../../utils/api/channels/verusid/callCreators');
  if (!card.address.startsWith('i')) {
    if (!wallet.includes(card.address)) throw STOP.payerBlocked();
    return;
  }
  const id = rpc(await getIdentity(systemID, card.address))?.identity;
  if (!id || id.flags & 0x8000 || id.primaryaddresses.filter(a => wallet.includes(a)).length < id.minimumsignatures) throw STOP.payerBlocked();
  if (id.flags & 2 || id.timelock > height) throw STOP.lockedSource();
}

// The identity in the bytes that get signed.
function identityIn(hex, address) {
  const {Transaction, networks} = require('@bitgo/utxo-lib');
  const {extractIdOutputFromTx} = require('../../../utils/api/channels/verusid/requests/updateIdentity');
  const found = Transaction.fromHex(hex, networks.verus).outs.flatMap((_, i) => {
    try {
      const id = extractIdOutputFromTx(hex, i);
      return id.getIdentityAddress() === address ? [id] : [];
    } catch (e) {
      return [];
    }
  });
  if (found.length !== 1) throw new Error('The prepared transaction does not hold the reviewed identity.');
  return found[0];
}

// One way to pay: the finished transaction with its fee and its changes. As handleSelectSource of the
// old ConfirmPayStep.js, with the check of the payer that Verus Mobile added.
async function buildUpdate({card, base}) {
  const {details, props, systemID, isTestnet, identityAddress, coinObj, coin, current, wallet, name} = base;
  const submission = require('../../../utils/identityUpdate/verifiedSubmission');
  const {isAppAuthorizationEnabled} = require('../../../utils/appAuthorization/enabled');
  const {createUpdateIdentityTx} = require('../../../utils/api/channels/verusid/requests/updateIdentity');
  const {assertIdentityFundingSource} = require('../../../utils/identityManagement/identityFunds');
  const abort = new AbortController();
  const context = submission.captureIdentityUpdateContext({
    systemId: systemID,
    isTestnet,
    request: details,
    changeAddress: card.address,
    identityAddress,
    signal: abort.signal,
  });
  const assertActive = () => submission.assertIdentityUpdateContext(context);
  const activeHeight = await submission.validateIdentityUpdateContext(context);
  await assertPayer({systemID, card, wallet, height: activeHeight});
  if (isAppAuthorizationEnabled()) {
    const {assertNoDirectAuthorizationBucketUpdates} = require('../../../utils/appAuthorization/requestPolicy');
    await assertNoDirectAuthorizationBucketUpdates(details, props.subjectIdentity, coinObj, {...context, assertActive, cmmDataKeys: props.cmmDataKeys});
    assertActive();
  }
  let sent = details;
  if (props.hasEncryptedKeys) {
    // Credentials are encrypted on the phone, before the network sees anything.
    const {processEncryptedKeys} = require('../../../utils/crypto/encryptCredentials');
    sent = await processEncryptedKeys(systemID, details, props.subjectIdentity, coinObj, assertActive);
    assertActive();
  }
  let crypto;
  let built;
  try {
    if (sent.signDataMap?.size) {
      const {createLocalIdentityUploadCrypto} = require('../../../utils/identityUpdate/localUploadCrypto');
      crypto = await createLocalIdentityUploadCrypto({systemId: systemID, request: sent, assertActive});
      assertActive();
    }
    built = await createUpdateIdentityTx(systemID, sent, card.address, props.subjectIdTxHex, props.subjectIdentity.blockheight, true, isTestnet, crypto, activeHeight);
  } finally {
    crypto?.dispose();
  }
  assertActive();
  const height = await submission.validateIdentityUpdateContext(context, built);
  const approval = submission.requireIdentityFundingApproval(built, {chainId: systemID, nextBlockHeight: height + 1});
  // An entry for each currency in the coins that pay, zero when all of it comes back to this address (the library checked
  // where the change goes). Only the native fee may leave.
  const leaves = [...built.deltas].filter(([, amount]) => !amount.isZero());
  if (leaves.length !== 1 || leaves[0][0] !== systemID) throw new Error('Unexpected currency debits');
  assertIdentityFundingSource(built, systemID, card.address);
  const updated = identityIn(built.hex, identityAddress);
  if (!updated.toBuffer().equals(built.identity.toBuffer())) throw new Error('The prepared identity differs from its transaction.');
  if (base.expected && !updated.toBuffer().equals(base.expected.toBuffer())) throw new Error('The prepared identity changes more than its private address.');
  await assertControl({systemID, current, updated, wallet, names: props.friendlyNames, height});
  // The one key that the encryption added.
  const keysOf = id => (id.containsContentMultiMap() ? [...id.contentMultiMap.kvContent.entries()].map(([key]) => key.toIAddress()) : []);
  const newKeys = keysOf(sent.identity).filter(key => !keysOf(details.identity).includes(key));
  return {
    card,
    built,
    context,
    abort,
    fee: `${coinsOf(approval.nativeFee)} ${coin.display_ticker}`,
    changes: identityChanges({
      current,
      updated,
      details,
      content: props.subjectIdentity.identity.contentmultimap,
      names: props.friendlyNames,
      keyNames: props.cmmDataKeys,
      encryptedKey: newKeys.length === 1 ? newKeys[0] : null,
      wallet,
      height,
      blockSeconds: coinObj.seconds_per_block,
      name,
    }),
  };
}

// What the page needs. Returns {id, cards, built: {key: update}, first, prepare(key)}.
// built grows when the user picks another way to pay; an update in it never changes.
export async function loadUpdate(a) {
  try {
    return await readUpdate(a);
  } catch (e) {
    logStop(e);
    const known = stopFor(e);
    if (known) throw known;
    // The server's own words come through the same way, so none of these ends the request for good.
    if (e?.message === OTHER_NETWORK) throw e;
    throw REFUSALS.test(e?.message ?? '') ? problemError({...PROBLEM.invalid, final: false, retry: true}) : STOP.notBuilt();
  }
}

// The refusals of the request handler and of the library that builds the update.
const REFUSALS = /^(Cannot update with |Encrypted credentials in |Identity content does not match |Identity requires |Identity [\w ]+ must |An identity update cannot |Unsupported identity |Invalid identity |Invalid private addresses|Identity uploads? )/;

let loads = 0;

async function readUpdate({request, index, view, identity, choice}) {
  const coin = activeCoin(view.systemID);
  const {CoinDirectory} = require('../../../utils/CoinData/CoinDirectory');
  if (!coin) throw STOP.noCoin(CoinDirectory.getBasicCoinObj(view.systemID).display_ticker);
  const {handleIdentityUpdateRequestDetailsVDXFObject} = require('../../../utils/deeplink/handlers/identityUpdateRequestDetailsHandler');
  const {extractIdOutputFromTx} = require('../../../utils/api/channels/verusid/requests/updateIdentity');

  let props;
  try {
    // Every check of the old screen, the ID from its own transaction, and all its content.
    ({displayProps: props} = await handleIdentityUpdateRequestDetailsVDXFObject(request, new GenericResponse(), index));
  } catch (e) {
    if (/active currency status|tokenized id control/i.test(e?.message ?? '')) throw STOP.control();
    throw e;
  }
  const {subjectIdentity, coinObj} = props;
  if (coinObj.system_id !== view.systemID || subjectIdentity.identity.identityaddress !== view.identityAddress || identity.iAddress !== view.identityAddress) throw problemError(PROBLEM.invalid);
  const details = new IdentityUpdateRequestDetails();
  details.fromBuffer(Buffer.from(props.detailsBufferString, 'hex'), 0, true, request.isTestnet() ? 'VRSCTEST' : 'VRSC');
  const current = extractIdOutputFromTx(props.subjectIdTxHex, subjectIdentity.vout);
  const base = {
    details,
    props,
    systemID: view.systemID,
    isTestnet: request.isTestnet(),
    identityAddress: view.identityAddress,
    coinObj,
    coin,
    current,
    wallet: walletAddresses(coin),
    name: identity.name,
  };
  return waysToPay({base, updated: Identity.fromJson({...props.identityUpdates, contentmultimap: {}}), choice});
}

// The wallet's own change, with no request (privateAddress/step.js): the ID gets this private address, and every other
// byte of it stays. Returns what loadUpdate returns. Throws code HAS_PRIVATE when the ID has a private address by now:
// that one is never replaced.
export async function loadPrivateAddressUpdate({systemID, identity, privateAddress}) {
  try {
    const coin = activeCoin(systemID);
    const {CoinDirectory} = require('../../../utils/CoinData/CoinDirectory');
    const coinObj = CoinDirectory.getBasicCoinObj(systemID);
    if (!coin) throw STOP.noCoin(coinObj.display_ticker);
    const VrpcProvider = require('../../../utils/vrpc/vrpcInterface').default;
    const {getInfo} = require('../../../utils/api/channels/vrpc/callCreators');
    const {getIdentity} = require('../../../utils/api/channels/verusid/callCreators');
    const {getUpdatableIdentity} = require('../../../utils/api/channels/verusid/requests/updateIdentity');
    const {buildModifiedIdentity} = require('../../../utils/identityManagement/identityDefinition');
    const {identityToDisplayJson} = require('../../../utils/identityUpdate/identityDisplay');
    const {authorizationFee} = require('../../../utils/appAuthorization/funding');
    VrpcProvider.initEndpoint(coinObj.system_id, coinObj.vrpc_endpoints[0]);
    const chainInfo = rpc(await getInfo(systemID));
    const found = rpc(await getIdentity(systemID, identity.iAddress));
    // From its own transaction, not from the words of the server.
    const {identity: current, tx} = await getUpdatableIdentity(systemID, found);
    if (current.getIdentityAddress() !== identity.iAddress) throw problemError(PROBLEM.invalid);
    if (current.isRevoked()) throw STOP.revoked(identity.name);
    if (current.privateAddresses?.length) throw Object.assign(new Error('The ID has a private address.'), {code: 'HAS_PRIVATE'});
    const expected = buildModifiedIdentity(current, {privateaddress: privateAddress});
    expected.upgradeVersion();
    const json = identityToDisplayJson(current);
    const details = IdentityUpdateRequestDetails.fromCLIJson({name: json.name, parent: json.parent, privateaddress: privateAddress}, {systemid: systemID});
    const base = {
      details,
      props: {subjectIdentity: {...found, identity: json}, subjectIdTxHex: tx, coinObj, chainInfo, cmmDataKeys: {}, hasEncryptedKeys: false, friendlyNames: {[identity.iAddress]: identity.name}},
      systemID,
      isTestnet: !!coinObj.testnet,
      identityAddress: identity.iAddress,
      coinObj,
      coin,
      current,
      wallet: walletAddresses(coin),
      name: identity.name,
      expected,
      feeAbout: authorizationFee([{identity: expected}], 0, 1),
    };
    return await waysToPay({base, updated: expected, choice: {}});
  } catch (e) {
    if (e?.code === 'HAS_PRIVATE') throw e;
    logStop(e);
    throw stopFor(e) ?? STOP.notBuilt();
  }
}

// The checks of the money in the finished transaction (the client library, identityFunds.js and buildUpdate).
const PAYER_UNFIT = /funding|identity funds|currency (delta|debits)|change (destinations|smart|only)|^Cannot send currency/i;

// From an ID and the change of it to the ways to pay, the first with its finished transaction.
async function waysToPay({base, updated, choice}) {
  const {props, current, wallet, coin, systemID} = base;
  const {subjectIdentity, chainInfo, friendlyNames} = props;
  const view = {systemID};
  const {getSpendableUtxos} = require('../../../utils/api/channels/vrpc/callCreators');
  const VrpcProvider = require('../../../utils/vrpc/vrpcInterface').default;
  const feeAbout = base.feeAbout ?? SMALLEST_FEE;
  // address: where the money for the fee can go.
  const low = () => {
    const e = STOP.low(coin.display_ticker);
    Object.assign(e.problem, {feeAbout: `${coinsOf(feeAbout)} ${coin.display_ticker}`, ticker: coin.display_ticker, address: wallet[0]});
    return e;
  };

  // First who controls the ID: with no control the balance does not matter.
  await assertControl({systemID, current, updated, wallet, names: friendlyNames, height: chainInfo.blocks});
  if (!rpc(await VrpcProvider.getEndpoint(view.systemID).getTxOut(subjectIdentity.txid, subjectIdentity.vout, true))) throw STOP.pending();

  const cards = (
    await Promise.all(
      payingCards(coin, view.systemID).map(async card => {
        try {
          const utxos = await getSpendableUtxos(view.systemID, view.systemID, [card.address]);
          const total = utxos.reduce((sum, u) => sum + u.satoshis, 0);
          return {...card, total, balance: `${coinsOf(total)} ${coin.display_ticker}`};
        } catch (error) {
          return {...card, total: null, balance: 'Balance not known', error};
        }
      }),
    )
  ).filter(card => card.total !== 0);
  if (!cards.length) throw low();
  if (cards.every(card => card.error)) throw cards[0].error;

  // An input is gone: the ID itself (another change went out just now), or the money of this address.
  const stopForInput = async () => {
    const own = await VrpcProvider.getEndpoint(view.systemID).getTxOut(subjectIdentity.txid, subjectIdentity.vout, true);
    throw rpc(own) ? STOP.spent() : STOP.pending();
  };
  const built = {};
  const running = {};
  const prepare = key => {
    if (built[key]) return Promise.resolve(built[key]);
    const card = cards.find(c => c.key === key);
    running[key] =
      running[key] ??
      buildUpdate({card, base}).then(
        update => (built[key] = update),
        e => {
          delete running[key];
          logStop(e);
          if (/no longer available|mining reward/i.test(e?.message ?? '')) return stopForInput();
          // Who must approve the change was checked before, so this is about the payer.
          if (/cannot satisfy this identity|multiple controllers/i.test(e?.message ?? '')) throw STOP.payerBlocked();
          const known = stopFor(e);
          if (known) throw known;
          if (/couldn't fund|insufficient/i.test(e?.message ?? '')) throw card.total != null && card.total < feeAbout ? low() : STOP.notPaid();
          if (PAYER_UNFIT.test(e?.message ?? '')) throw STOP.payerUnfit();
          throw STOP.notBuilt();
        },
      );
    return running[key];
  };
  // The way to pay that was picked before, else the first one that works.
  const rank = card => (card.key === choice.source ? 0 : card.total == null ? 2 : 1);
  const order = [...cards].sort((a, b) => rank(a) - rank(b));
  let first = null;
  let failure = null;
  for (const card of order) {
    try {
      await prepare(card.key);
      first = card.key;
      break;
    } catch (e) {
      // "Balance too low" only when that is so for every address.
      if (!failure || failure.problem?.low) failure = e;
      // Only what is wrong with this way to pay leads to the next one.
      if (!e?.problem?.payer) throw e;
    }
  }
  if (!first) throw failure;
  loads += 1;
  return {
    id: loads,
    cards,
    built,
    first,
    prepare,
  };
}

// The transaction the page shows. A pick counts only for the load it was made in, once its transaction
// is ready (the page sets it then): what is built later never takes the place of what is shown.
export const updateOf = ({loaded, choice}) => (loaded ? loaded.built[choice?.load === loaded.id ? choice.source : loaded.first] : null);

// Signs and sends that transaction, for `broadcast` (registry.js). Code NOT_SENT: nothing left the phone.
// assertInTime: a sign-in in the same request may not expire on the way.
// onTxid(txid): async, runs before the last checks of the network; when it throws, nothing goes out.
export async function sendUpdate({update, assertActive, assertInTime = () => {}, onTxid = async () => {}, limit = SEND_LIMIT_MS}) {
  const {submitReviewedIdentityUpdate} = require('../../../utils/identityUpdate/verifiedSubmission');
  const {requestPrivKey} = require('../../../utils/auth/authBox');
  const {built, context, card, abort} = update;
  // handed: the next step gives the transaction to the network.
  let handed = false;
  let timer;
  const late = new Promise((_, reject) => {
    timer = setTimeout(() => {
      // An aborted context stops the submission at its next check, always before it sends.
      if (!handed) abort.abort();
      reject(Object.assign(new Error('The network did not answer in time.'), {code: 'LATE', submitted: handed}));
    }, limit);
  });
  const send = submitReviewedIdentityUpdate({
    built,
    context,
    getKeys: async () => {
      assertActive();
      const key = await requestPrivKey(card.key.split(':')[0], card.channel, context);
      assertInTime();
      return built.utxos.map(() => [key]);
    },
    onSigned: onTxid,
    beforeSend: () => {
      assertActive();
      assertInTime();
      handed = true;
    },
  });
  try {
    const {txid} = await Promise.race([send, late]);
    return {txid};
  } catch (e) {
    // It may have gone out, except when the node itself refused it.
    if (e?.submitted && !e.nodeRejected) throw e;
    logStop(e);
    const known = e?.nodeRejected ? STOP.refused() : e?.code === 'LATE' ? STOP.slow() : stopFor(e) ?? STOP.notSent();
    throw Object.assign(known, {code: 'NOT_SENT'});
  } finally {
    clearTimeout(timer);
    send.catch(() => {});
  }
}
