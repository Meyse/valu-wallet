// Asks the requester to make an ID (provisioning). The steps, the signed order and the check of the
// answer are the ones of the old screens (components/SendModal/ProvisionIdentity): the same
// LoginConsentProvisioningRequest, signIdProvisioningRequest and handleProvisioningResponse. Added: the
// ID is written down before the order goes out (store.js), so it is never asked for twice, and an
// answer that says nothing clear leaves it "asked": the chain decides then.
import {primitives} from 'verusid-ts-client';
import {
  LOGIN_CONSENT_PROVISIONING_ERROR_KEY_NAMETAKEN,
  nameAndParentAddrToIAddr,
  RecipientConstraint,
} from 'verus-typescript-primitives';
import {CoinDirectory} from '../../../utils/CoinData/CoinDirectory';
import {getSystemNameFromSystemId} from '../../../utils/CoinData/CoinData';
import VrpcProvider from '../../../utils/vrpc/vrpcInterface';
import {getIdentity} from '../../../utils/api/channels/verusid/callCreators';
import {signIdProvisioningRequest} from '../../../utils/api/channels/vrpc/requests/signIdProvisioningRequest';
import {handleProvisioningResponse, PROVISIONING_FAILED} from '../../../utils/api/channels/vrpc/requests/handleProvisioningResponse';
import {appEncryptionIdentityMatchesConstraints, getAppEncryptionIdentityConstraints} from '../../../utils/deeplink/validator/appEncryptionIdentityConstraints';
import {assertSecurePostResponseUri} from '../../../utils/deeplink/genericResponse/responseDeliverySecurity';
import {isTestProfile} from '../../../utils/deeplink/requestAccounts';
import {convertFqnToDisplayFormat} from '../../../utils/fullyqualifiedname';
import getUid from '../../../utils/uid';
import {requestServiceStoredData} from '../../../utils/auth/authBox';
import {VERUSID_SERVICE_ID} from '../../../utils/constants/services';
import {withTimeLimit} from '../../credentials/credentialRequests';
import {readValuIdStrict} from '../../state/profileLook';
import {PROBLEM, problemError} from '../problems';
import {answersOrder, ASKED_BEFORE, loadNewIds, mayAskAgain, mayKeep, newIdsOf, orderFacts, orderRef, patchNewId, releaseNewId, reserveNewId, sameId} from './store';

export const ASK_TIME_LIMIT_MS = 45000;

// "Identity not found": the one answer of the network that says an ID does not exist.
const NOT_FOUND = -5;
const lookup = async (systemID, id) => {
  const res = await getIdentity(systemID, id);
  if (res?.result?.identity) return res.result;
  if (res?.error?.code === NOT_FOUND) return null;
  // The network did not say (an error of the server, a reply the wallet cannot read).
  throw problemError(PROBLEM.offline);
};

const linkChainOf = (constraints, testnet) => {
  for (const c of constraints.filter(x => x.type === RecipientConstraint.REQUIRED_SYSTEM)) {
    try {
      const name = getSystemNameFromSystemId(c.identity.toIAddress());
      if (name) return name;
    } catch (e) {
      // Not a system this wallet knows.
    }
  }
  return testnet ? 'VRSCTEST' : 'VRSC';
};

const CANNOT_MAKE = problemError.bind(null, {title: 'ID not available', text: 'Valu Wallet cannot ask for an ID on this network.'});

// What the page and the order need from the network: the chain, the parent (its full name), who makes the
// ID, the address of this profile that will own it, and the fixed name when the request gives one.
// account: the open profile. Throws problemError.
export async function prepareOffer({offer, request, account}) {
  let host;
  try {
    ({host} = new (require('react-native-url-polyfill').URL)(assertSecurePostResponseUri(offer.webhook)));
  } catch (e) {
    throw problemError(PROBLEM.insecure);
  }
  const testnet = isTestProfile(account);
  let coin;
  try {
    const constraints = (request.details || []).flatMap(d => d.data?.recipientConstraints || []);
    coin = offer.systemID ? CoinDirectory.findCoinObj(offer.systemID, null, true) : CoinDirectory.findCoinObj(linkChainOf(constraints, testnet));
  } catch (e) {
    throw CANNOT_MAKE();
  }
  const owner = account?.keys?.[coin.id]?.vrpc?.addresses?.[0];
  if (!!coin.testnet !== testnet || !owner) throw CANNOT_MAKE();
  VrpcProvider.initEndpoint(coin.system_id, coin.vrpc_endpoints[0]);

  const maker = await lookup(coin.system_id, offer.signerID);
  if (!maker) throw problemError(PROBLEM.invalid);
  // An ID that is on the chain already (the requester hands it over), or one with a known name.
  const existing = offer.identityID || offer.fqn ? await lookup(coin.system_id, offer.identityID ?? offer.fqn) : null;
  const parent = await lookup(coin.system_id, offer.parentID ?? existing?.identity.parent ?? coin.system_id);
  if (!parent) throw problemError(PROBLEM.invalid);
  const name = existing ? existing.identity.name : offer.fqn ? offer.fqn.replace(/@$/, '').split('.')[0] : null;
  const ctx = {
    offer,
    coin,
    owner,
    host,
    maker: maker.identity.name,
    parentID: parent.identity.identityaddress,
    parentName: parent.fullyqualifiedname,
    // ".club@": what stands behind the name in the field.
    tail: `.${convertFqnToDisplayFormat(parent.fullyqualifiedname)}`,
    fixed: name,
    exists: !!existing,
  };
  // The fixed name and the fixed address must be the same ID.
  if (name && offer.identityID && addressOf(ctx, name) !== offer.identityID) throw problemError(PROBLEM.invalid);
  return ctx;
}

export const addressOf = (ctx, name) => nameAndParentAddrToIAddr(name, ctx.parentID);
export const fqnOf = (ctx, name) => `${name}.${ctx.parentName}`;
export const shownFqn = (ctx, name) => convertFqnToDisplayFormat(fqnOf(ctx, name));

// The characters that a VerusID name cannot have. A dot would be another ID ("a.b" is b's child).
const NOT_IN_A_NAME = /[\\/:*?"<>|@.\u0000-\u001f\u007f]/;
const NAME_MAX_BYTES = 63;
export const NAME_TEXT = {
  characters: 'A name cannot have these: . @ / \\ : * ? " < > |',
  long: 'This name is too long.',
  other: 'The requester asks for another name.',
  unfit: 'This request needs another ID.',
};
// Why a typed name cannot be asked for (a sentence), or null. No network.
export function nameProblem(ctx, name, request) {
  if (NOT_IN_A_NAME.test(name)) return NAME_TEXT.characters;
  if (Buffer.byteLength(name, 'utf8') > NAME_MAX_BYTES) return NAME_TEXT.long;
  const iAddress = addressOf(ctx, name);
  if (ctx.offer.identityID && iAddress !== ctx.offer.identityID) return NAME_TEXT.other;
  // An ID that could never answer this request is not worth asking for.
  const constraints = getAppEncryptionIdentityConstraints({details: request.details || []});
  if (!appEncryptionIdentityMatchesConstraints(constraints, {identityID: iAddress, systemID: ctx.coin.system_id, parentID: ctx.parentID})) return NAME_TEXT.unfit;
  return null;
}

const refusal = kind => Object.assign(new Error(kind), {refusal: kind});

// The live check of a name: resolves when it is free. Throws with `refusal`: 'unavailable' (taken) or
// 'offline' (credentials/freeIdCheck.js reads it).
export async function assertNameFree(ctx, name) {
  let found;
  try {
    found = await withTimeLimit(lookup(ctx.coin.system_id, fqnOf(ctx, name)));
  } catch (e) {
    throw refusal('offline');
  }
  if (found) throw refusal('unavailable');
}

// Asked for in another way: on the old screens (their pending list), or as the free Valu ID. Read only. Also
// one that the list calls failed: the poller does not check which order that was about. Only an entry of an
// order that got a checked "no" (watch.js) does not count: the refused record has its uid.
async function assertNotAskedElsewhere(record, sessionScope, getState) {
  const service = await requestServiceStoredData(VERUSID_SERVICE_ID);
  const pending = service?.pending_ids?.[record.network]?.[record.iAddress];
  const valuId = await readValuIdStrict(sessionScope.accountHash);
  const free = valuId?.identityAddress === record.iAddress && ['claiming', 'registering', 'registered'].includes(valuId.status);
  const ids = newIdsOf(sessionScope) ?? (await loadNewIds(sessionScope, getState));
  const refused = ids.some(r => sameId(r, record) && mayAskAgain(r) && r.uid != null && r.uid === pending?.notificationUid);
  if (free || (pending && !refused)) throw Object.assign(new Error('Asked before'), {code: ASKED_BEFORE, record});
}

const plain = message => Object.assign(new Error(message), {plain: true});

// Asks for the ID. Resolves to {record, clear}: clear false when the requester gave no clear answer (the ID
// may still come). Throws, with nothing left behind, when the ID was not asked for or was refused:
//   refusal 'unavailable' | 'offline', plain (a sentence to show), code ASKED_BEFORE (with .record),
//   SESSION_CHANGED, or a time error of assertInTime.
export async function askForId({ctx, name, request, hex, link = null, requester, sessionScope, getState, assertActive, assertInTime}) {
  const {offer, coin} = ctx;
  const {system_id: systemID} = coin;
  assertActive();
  assertInTime();
  if (!ctx.exists) await assertNameFree(ctx, name);
  assertActive();
  const order = new primitives.LoginConsentProvisioningRequest({
    signing_address: ctx.owner,
    challenge: new primitives.LoginConsentProvisioningChallenge({
      challenge_id: offer.challengeID,
      created_at: Number((Date.now() / 1000).toFixed(0)),
      name,
      system_id: offer.systemID,
      parent: offer.parentID,
    }),
  });
  const requestContext = {sessionScope};
  const signed = await withTimeLimit(signIdProvisioningRequest(coin, order, requestContext));
  assertActive();
  const fqn = fqnOf(ctx, name);
  const record = {
    iAddress: addressOf(ctx, name),
    network: coin.id,
    systemID,
    fqn: convertFqnToDisplayFormat(fqn),
    requester,
    ref: orderRef(offer),
    uid: getUid(),
    order: orderFacts(order),
    // The bytes of a request with a secret (a key that spends) are never kept: the user opens the link again.
    hex: mayKeep({hex, link}) ? hex : null,
    link,
    only: offer.only,
    at: Date.now(),
  };
  let replaced;
  try {
    await assertNotAskedElsewhere(record, sessionScope, getState);
    assertActive();
    replaced = await reserveNewId(sessionScope, getState, record);
  } catch (e) {
    if (e?.code === ASKED_BEFORE || e?.code === 'SESSION_CHANGED') throw e;
    throw plain('Valu Wallet could not save this, so it asked for nothing. Try again.');
  }
  const release = () => releaseNewId(sessionScope, getState, record, replaced).catch(() => {});
  try {
    // The wait for the file can take the request past its session or its expiry.
    assertActive();
    assertInTime();
  } catch (e) {
    await release();
    throw e;
  }

  const axios = require('axios').default ?? require('axios');
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), ASK_TIME_LIMIT_MS);
  let reply;
  try {
    reply = await axios.post(assertSecurePostResponseUri(offer.webhook), signed, {signal: abort.signal});
  } catch (e) {
    const status = Number(e?.response?.status);
    // The requester said no. Not 408, 409 and 429: those do not say that nothing was made.
    if (status >= 400 && status < 500 && ![408, 409, 429].includes(status)) {
      await release();
      throw plain(`${requester} did not take the request. Try again later.`);
    }
    return {record, clear: false};
  } finally {
    clearTimeout(timer);
  }
  try {
    // Checks the signature, the signer and that the answer is about this ID, then keeps it as pending in
    // the wallet, as the old screens do.
    await withTimeLimit(handleProvisioningResponse(coin, reply.data, ctx.maker, record.uid, record.iAddress, fqn, offer.signerID, () => {}, requestContext));
  } catch (e) {
    // Its signature holds, but it can be the answer to another order.
    if (e?.code !== PROVISIONING_FAILED || !answersOrder(reply.data, record.order)) return {record, clear: false};
    await release();
    if (e.errorKey === LOGIN_CONSENT_PROVISIONING_ERROR_KEY_NAMETAKEN.vdxfid) throw refusal('unavailable');
    throw plain(`${requester} could not make this ID. Try another name, or try again later.`);
  }
  await patchNewId(sessionScope, getState, record, {status: 'pending'}).catch(() => {});
  return {record, clear: true};
}
