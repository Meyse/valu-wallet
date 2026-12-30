// The step that adds a private address (DESIGN.md, "Private address"). No React. Two gaps, one step:
//   profile  the profile has no private seed: it is made from its own 24 words (keys.js). Free, at once.
//   id       the ID has no private address on the chain: one ID update with the network fee (requests/changeId/update.js).
// The order: the ID, the keys and the money are checked and the transaction is built (prepareStep), the user confirms, the
// seed is saved, then the update goes out (runStep). A stop after the seed leaves a good profile: the next try does only
// what is still missing.
// target: {systemID, identity: {iAddress, name} or null}. No identity: only the profile.
import {Transaction, networks} from '@bitgo/utxo-lib';
import {PROBLEM, problemError} from '../requests/problems';
import {isNetworkFailure} from '../credentials/credentialRequests';
import {addPrivateSeed, assertSession, ownPrivateAddress, sessionNow} from './keys';
import {dropUpdate, noteUpdate, sameId, sentUpdates} from './store';

export const REFUSED = {
  words: {title: 'Needs a profile with 24 words', text: 'A private address needs a profile whose recovery phrase has 24 words. Open such a profile, or add one, then try again.'},
  other: {title: 'Other private address', text: 'This ID has another private address, which is not from this profile. Valu Wallet does not replace it.'},
  shared: {title: 'More signatures needed', text: 'This ID needs more signatures than this profile can give. Valu Wallet cannot collect signatures from other wallets, so it cannot add a private address to this ID.'},
  // A private seed of its own, from the old screens: the recovery phrase does not bring it back.
  ownSeed: {title: 'Not from your recovery phrase', text: 'The private address of this profile was set up apart from its recovery phrase, so the phrase does not bring it back. Valu Wallet does not add it to an ID.'},
};

// What is missing for an ID whose private address on the chain is `onChain` (null: none; undefined: no ID at all).
// own: ownPrivateAddress(). Returns {refused} or {profile, id}: what the step must add.
export function gapsOf(onChain, own) {
  if (!own.address) return {refused: REFUSED.words};
  if (onChain && onChain !== own.address) return {refused: REFUSED.other};
  if (!own.fromWords && !own.loaded) return {refused: PROBLEM.keyNotLoaded};
  if (onChain === null && !own.fromWords) return {refused: REFUSED.ownSeed};
  return {profile: !own.loaded, id: onChain === null};
}

const api = () => require('../../utils/api/channels/vrpc/callCreators');
// The confirmed state of the ID: {address, revoked, shared}. address: its private address, or null. shared: it needs more
// than one signature, and this profile does not have all of them.
export async function readIdentity({systemID, iAddress}) {
  const VrpcProvider = require('../../utils/vrpc/vrpcInterface').default;
  const {CoinDirectory} = require('../../utils/CoinData/CoinDirectory');
  const {getIdentity} = require('../../utils/api/channels/verusid/callCreators');
  const coin = CoinDirectory.getBasicCoinObj(systemID);
  VrpcProvider.initEndpoint(coin.system_id, coin.vrpc_endpoints[0]);
  const found = await getIdentity(systemID, iAddress);
  if (found?.error || found?.result?.identity?.identityaddress !== iAddress) throw Object.assign(new Error('The ID could not be read.'), {rpc: found?.error});
  const {privateaddress, primaryaddresses, minimumsignatures} = found.result.identity;
  const mine = require('../requests/changeId/update').walletAddresses(coin);
  return {
    address: privateaddress || null,
    revoked: found.result.status === 'revoked',
    shared: minimumsignatures > 1 && primaryaddresses.filter(a => mine.includes(a)).length < minimumsignatures,
  };
}

// An update that went out before: 'added' (the ID has it), 'waiting', or 'over' (it can never confirm any more).
export async function followUpdate(record) {
  // First the transaction, then the ID: a block between the two reads cannot make a confirmed one look lost.
  const tx = await api().getTransaction(record.systemID, record.txid, 1);
  const info = await api().getInfo(record.systemID);
  const {address: onChain} = await readIdentity(record);
  if (onChain === record.address) return 'added';
  if (tx?.result) return tx.result.confirmations > 0 ? 'over' : 'waiting';
  if (tx?.error?.code !== -5) throw new Error('The transaction could not be looked up.');
  // `blocks`: what this node has read itself.
  const {blocks, longestchain, chainid} = info?.result ?? {};
  return chainid === record.systemID && blocks >= longestchain && blocks > record.expiry + SURE_BLOCKS ? 'over' : 'waiting';
}
const SURE_BLOCKS = 5;

// What the step has to do: {refused}, {waiting: record}, or {profile, id, own} (both false: nothing is missing).
export async function checkStep({systemID, identity}) {
  const scope = sessionNow();
  if (identity) {
    const record = (await sentUpdates(scope)).find(r => sameId(r, {systemID, iAddress: identity.iAddress}));
    if (record) {
      const state = await followUpdate(record);
      if (state === 'waiting') return {waiting: record};
      await dropUpdate(scope, record);
    }
  }
  const [own, onChain] = await Promise.all([ownPrivateAddress(systemID), identity ? readIdentity({systemID, iAddress: identity.iAddress}) : undefined]);
  assertSession(scope);
  const gaps = gapsOf(onChain?.address, own);
  return {...(gaps.id && onChain.shared ? {refused: REFUSED.shared} : gaps), own};
}

// Everything that can stop the step, before the user confirms. Returns {profile, id, update, fee, payer}, or what checkStep
// returns when there is nothing to confirm. Throws a problem (requests/problems.js); `low` with feeAbout and address.
export async function prepareStep(target) {
  const found = await checkStep(target);
  if (!found.id) return found;
  const {loadPrivateAddressUpdate, updateOf} = require('../requests/changeId/update');
  try {
    const loaded = await loadPrivateAddressUpdate({...target, privateAddress: found.own.address});
    const update = updateOf({loaded});
    return {...found, update, fee: update.fee, payer: update.card};
  } catch (e) {
    // It got one meanwhile: this profile's, or another.
    if (e?.code !== 'HAS_PRIVATE') throw e;
    const now = await checkStep(target);
    // The server says that it has none, and its own transaction says that it has one: nothing to confirm.
    if (now.id) throw problemError(PROBLEM.moved);
    return now;
  }
}

// After the confirm. plan: prepareStep(). Returns {added: true} or {waiting: record}. assertActive() throws when the page or
// the profile is gone; nothing is sent then. An error means that no update is on its way.
export async function runStep({systemID, identity}, plan, assertActive) {
  const scope = sessionNow();
  assertActive();
  if (plan.profile) await addPrivateSeed(systemID);
  if (!plan.update) return {added: true};
  // The ID gets the address of the key that is loaded now, or nothing goes out.
  const own = await ownPrivateAddress(systemID);
  if (!own.loaded || own.address !== plan.own.address) throw problemError(PROBLEM.keyNotLoaded);
  const {sendUpdate} = require('../requests/changeId/update');
  const {built} = plan.update;
  let record = null;
  try {
    // The ID is compared again right before the signature: another state of it stops the send (verifiedSubmission.js).
    await sendUpdate({
      update: plan.update,
      assertActive,
      onTxid: async txid => {
        const next = {systemID, iAddress: identity.iAddress, address: own.address, txid, expiry: Transaction.fromHex(built.hex, networks.verus).expiryHeight};
        await noteUpdate(scope, next);
        record = {...next, at: Date.now()};
      },
    });
  } catch (e) {
    // Nothing left the phone, or the network refused it.
    if (e?.code === 'NOT_SENT' || !record) {
      if (record) await dropUpdate(scope, record).catch(() => {});
      throw e;
    }
    // It may have gone out: the wallet looks for it.
  }
  return {waiting: record};
}

// The words of an error of the step.
export const wordsOf = e =>
  e?.problem?.low
    ? {text: `Balance too low. Adding the private address costs about ${e.problem.feeAbout}. Send ${e.problem.ticker} to your address below.`, address: e.problem.address}
    : {text: e?.problem ? e.problem.text : isNetworkFailure(e) ? PROBLEM.offline.text : e?.code === 'SESSION_CHANGED' ? 'The profile changed. Nothing was sent.' : 'This did not work. Nothing was sent. Try again.'};
