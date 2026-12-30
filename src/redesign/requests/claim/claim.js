// The key of a claim link: what is on it, the transactions that move it to the open profile, and the one
// claim. All of it is the code of the old screen (utils/spendableKey, SpendableKeyRequestInfo.js).
// The key is a secret. It lives only in the memory of the open sheet: here in `opened`, and in the plan of
// `loaded.key`. It is never logged, kept, or part of an error: errors of the libraries stop here.
import BigNumber from 'bignumber.js';
import store from '../../../store';
import {setUserCoins, expireCoinData} from '../../../actions/actionCreators';
import {updateVerusIdWallet} from '../../../actions/actions/channels/verusid/dispatchers/VerusidWalletReduxManager';
import {clearChainLifecycle, refreshActiveChainLifecycles} from '../../../actions/actions/intervals/dispatchers/lifecycleManager';
import {linkVerusId} from '../../../actions/actions/services/dispatchers/verusid/verusid';
import {networks, smarttxs, Transaction} from '@bitgo/utxo-lib';
import {getAddressDeltas, getAddressMempool} from '../../../utils/api/channels/vrpc/callCreators';
import {API_GET_BALANCES, API_GET_FIATPRICE, API_GET_TRANSACTIONS} from '../../../utils/constants/intervalConstants';
import {convertFqnToDisplayFormat} from '../../../utils/fullyqualifiedname';
import {linkClaimedIdentitiesForSession} from '../../../utils/spendableKey/claimMetadataSession';
import {reconcileSpendableKeyClaimResults} from '../../../utils/spendableKey/claimResultReconciliation';
import {
  addRedeemedCurrenciesForSession,
  getCurrentPendingClaimWalletBinding,
  getIdentityAuthorityIssues,
  getSystemDestinationMap,
  getSystemPrivateAddressMap,
} from '../../../utils/spendableKey/claimToWallet';
import {getIdentityFromResult} from '../../../utils/spendableKey/claimHelpers';
import {verifiedClaimFees} from '../../../utils/spendableKey/reviewFees';
import {
  broadcastSpendableKeyClaim,
  discoverSpendableKeyClaims,
  preflightSpendableKeyClaim,
  spendableKeyDetailsOrdinalToMnemonic,
  spendableKeyDetailsRequiresPassword,
  sumUtxoBalances,
} from '../../../utils/spendableKey/spendableKey';
import {isNetworkFailure, sentFor} from '../../credentials/credentialRequests';
import {problemError} from '../problems';
import {addMaps, amountText} from '../amounts';
import {knownTicker, resultOf} from '../pay/invoice';
import {sendBatch} from '../signedBatch';

// The words of a key that a password opened, by the detail of the open request: a second look of the same
// sheet does not ask again. It goes with the sheet.
const opened = new WeakMap();

const plain = message => Object.assign(new Error(message), {plain: true});
const problem = (title, text, more) => problemError({kind: 'claim', final: false, title, text, ...more});
const offline = () => Object.assign(new Error('Network Error'), {code: 'ERR_NETWORK'});

export const isLocked = detail => spendableKeyDetailsRequiresPassword(detail) && !opened.has(detail);

const wordsOf = detail => {
  if (opened.has(detail)) return opened.get(detail);
  try {
    return spendableKeyDetailsOrdinalToMnemonic({spendableKeyOrdinal: detail});
  } catch (e) {
    throw problem('Request not valid', 'The key in this link cannot be read. Ask for a new link.', {final: true});
  }
};

export function unlock(detail, password) {
  try {
    opened.set(detail, spendableKeyDetailsOrdinalToMnemonic({spendableKeyOrdinal: detail, password}));
  } catch (e) {
    throw plain('This password does not open the key. Check it and try again.');
  }
}

const holds = system => system.currencies.length > 0 || system.identities.length > 0;

// The transactions that are not in a block yet and spend from (or pay to) the key.
async function waiting(system, spends) {
  try {
    const list = resultOf(await getAddressMempool(system.systemId, [system.claimAddress])) || [];
    return list.filter(d => (d.spending === true || new BigNumber(d.satoshis ?? 0).isNegative()) === spends).map(d => d.txid);
  } catch (e) {
    return []; // The network decides at the claim.
  }
}
const waitingOn = async (systems, spends) => (await Promise.all(systems.map(s => waiting(s, spends)))).flat();
const someAsync = async (list, check) => (await Promise.all(list.map(check))).some(Boolean);

// The transactions with which this profile claimed the same link before, or null.
const claimedBefore = request => sentFor(request.toBuffer().toString('hex'));
const mineAlready = transactions =>
  problem('Already claimed', 'You claimed this link before, and nothing is left on it.', {transactions});

// Why there is nothing to claim. mine: see claimedBefore.
async function whyEmpty(systems, mine) {
  const failed = systems.find(s => s.identityLookupError && isNetworkFailure({message: s.identityLookupError}));
  if (failed) return offline();
  const unconfirmed = systems.some(s => s.observedUtxos.length > s.utxos.length) || (await waitingOn(systems, false)).length > 0;
  const leaving = await waitingOn(systems, true);
  if (leaving.length) return onItsWay(mine, leaving);
  if (unconfirmed) return problem('Not ready yet', 'The funds of this link are not confirmed yet. Try again in a few minutes.', {retry: true});
  if (systems.some(s => s.utxos.length)) return problem('Too little to claim', 'What is on this link is less than the network fee.');
  if (mine) return mineAlready(mine);
  const used = await someAsync(systems, async s => (resultOf(await getAddressDeltas(s.systemId, [s.claimAddress], true, 1)) || []).length > 0);
  return used
    ? problem('Already claimed', 'Somebody claimed this link before. Nothing is left on it.', {final: true})
    : problem('Nothing on this link', 'This link holds no funds. If somebody sent it to you just now, try again in a few minutes.', {retry: true});
}
// leaving: what spends from the link now. Only a transaction of this profile is "you claimed": a link can be filled again,
// and then somebody else can claim it.
const onItsWay = (mine, leaving) => (mine?.some(t => leaving.includes(t.txid)) ? problem('Already claimed', 'You claimed what was on this link, and the network has not confirmed it yet. If more was sent to the link after that, open it again in a few minutes.', {transactions: mine}) : problem('Claim not confirmed yet', 'What was on this link is on its way. If you claimed it, it shows in your wallet in a few minutes.', {retry: true}));

const cannotPrepare = e => {
  if (e?.problem) return e;
  if (e?.code === 'SESSION_CHANGED') return e;
  const message = String(e?.message ?? '');
  if (isNetworkFailure(e)) return offline();
  if (/native f(unds|ee)|sweep fee/i.test(message)) return problem('Cannot claim this link', 'The link does not hold enough of the network’s own currency for the network fee. Nothing was claimed.');
  if (/no destination address/i.test(message)) return problem('Cannot claim this link', 'This profile has no address on the network of these funds. Add that network to your assets, then try again.', {retry: true});
  return problem('Cannot claim this link', 'Valu Wallet could not prepare the claim. Nothing was claimed. Try again.', {retry: true});
};

const idName = i => (i.fullyQualifiedName ? convertFqnToDisplayFormat(i.fullyQualifiedName) : i.identityAddress);
const nameIn = system => id => knownTicker(id) ?? system.currencies.find(c => c.currencyId === id)?.display?.name ?? id;

// Where the funds of a transaction land: {address|currency: sats}, read from the transaction that is signed.
// What the claimed VerusID holds and the transaction does not spend stays on it.
function landsAt(tx, identities) {
  const out = {};
  const add = (address, id, sats) => {
    if (new BigNumber(sats).isGreaterThan(0)) out[`${address}|${id}`] = new BigNumber(out[`${address}|${id}`] ?? 0).plus(sats).toFixed(0);
  };
  for (const o of Transaction.fromHex(tx.txHex, networks.verus).outs) {
    const {values, destinations} = smarttxs.unpackOutput(o, tx.systemId, false, true);
    for (const [id, v] of Object.entries(values)) add(destinations[0], id, v.toString());
  }
  const claimed = tx.identity && identities.find(i => i.identityAddress === tx.identity.identityAddress);
  const left = (claimed?.utxos ?? []).filter(u => !tx.inputs.some(i => i.txid === u.txid && i.outputIndex === u.outputIndex));
  for (const [id, sats] of sumUtxoBalances(tx.systemId, left)) add(claimed.identityAddress, id, sats);
  return out;
}

// What the page shows, plain values only: it is compared with a new look at the tap.
function modelOf(plan, transactions, privateBySystem) {
  const systemOf = id => plan.systems.find(s => s.systemId === id);
  const received = new Map();
  for (const tx of transactions) {
    for (const [place, sats] of Object.entries(landsAt(tx, systemOf(tx.systemId).identities))) {
      const key = `${tx.systemId}|${place}`;
      received.set(key, new BigNumber(received.get(key) ?? 0).plus(sats));
    }
  }
  const funds = [...received]
    .filter(([, sats]) => sats.isGreaterThan(0))
    .map(([key, sats]) => {
      const [systemId, address, currencyId] = key.split('|');
      const on = systemOf(systemId).identities.find(i => i.identityAddress === address);
      // on: the claimed VerusID that holds them; null: an address of this wallet.
      return {key, systemId, currencyId, on: on ? idName(on) : null, sats: sats.toFixed(0), name: nameIn(systemOf(systemId))(currencyId)};
    });
  // The network's own currency first.
  funds.sort((a, b) => Number(b.systemId === b.currencyId) - Number(a.systemId === a.currencyId) || new BigNumber(b.sats).comparedTo(a.sats));
  const fees = Object.fromEntries(verifiedClaimFees(transactions).map(f => [f.currency, f.atomic]));
  const ids = plan.systems.flatMap(s =>
    s.identities.map(i => ({
      address: i.identityAddress,
      name: idName(i),
      others: getIdentityAuthorityIssues(i).map(x => ({role: x.label, name: x.authorityDisplay})),
      // hasPrivate: this profile has one for it. losesPrivate: the ID has one now, and the claim takes it away.
      hasPrivate: !!privateBySystem[s.systemId],
      losesPrivate: !privateBySystem[s.systemId] && !!getIdentityFromResult(i.result)?.privateaddress,
    })),
  );
  return {
    funds,
    fees,
    onLink: addMaps(...funds.filter(f => f.currencyId === f.systemId).map(f => ({[f.currencyId]: f.sats})), fees),
    ids,
    networks: plan.systems.map(s => s.coinObj.display_ticker || s.coinObj.id),
    names: Object.fromEntries(plan.systems.flatMap(s => [s.systemId, ...s.currencies.map(c => c.currencyId)].map(id => [id, nameIn(s)(id)]))),
  };
}

// Looks at the key on the network and prepares the claim: {model, preflight}. keepPrivate: the claimed ID
// keeps the private address it has. Throws a problem page.
export async function openKey({request, detail, keepPrivate = false}) {
  const testnet = request.isTestnet();
  const state = store.getState();
  const account = state.authentication.activeAccount;
  let found;
  const mnemonic = wordsOf(detail);
  try {
    found = await discoverSpendableKeyClaims({mnemonic, requestIsTestnet: testnet, activeCoinsForUser: state.coins?.activeCoinsForUser ?? []});
  } catch (e) {
    // Never its text.
    throw isNetworkFailure(e) ? offline() : problem('Cannot look at this link', 'Valu Wallet could not look up what is on this link. Nothing was claimed. Try again.', {retry: true});
  }
  const full = found.systems.filter(holds);
  const mine = claimedBefore(request);
  if (!full.length) throw await whyEmpty(found.systems, mine).catch(() => offline());
  const unsure = found.systems.find(s => s.identityLookupError && isNetworkFailure({message: s.identityLookupError}));
  // Funds move without their ID when the ID was not seen: look again first.
  if (unsure) throw offline();
  if (full.some(s => s.identities.some(i => i.unsupportedReason))) {
    throw problem('Cannot claim this link', 'It holds a VerusID that is not active, needs more than one signature, or is ruled by a control token. Nothing was claimed.');
  }
  const busy = await Promise.all(full.map(s => waiting(s, true)));
  const systems = full.filter((s, i) => !busy[i].length);
  if (!systems.length) throw onItsWay(mine, busy.flat());
  const plan = {...found, systems};
  const privateBySystem = getSystemPrivateAddressMap(plan, account);
  const chosen = {};
  for (const s of systems) {
    if (!s.identities.length) continue;
    // null: the profile has no private address there, so the ID must not keep the one of somebody else.
    if (!privateBySystem[s.systemId]) chosen[s.systemId] = null;
    else if (!keepPrivate) chosen[s.systemId] = privateBySystem[s.systemId];
  }
  try {
    const destinations = getSystemDestinationMap(plan, account);
    const preflight = await preflightSpendableKeyClaim({claimPlan: plan, destinationBySystem: destinations, privateAddressBySystem: chosen});
    const model = modelOf(plan, preflight.transactions, privateBySystem);
    return {model: {...model, to: [...new Set(Object.values(destinations))]}, preflight};
  } catch (e) {
    throw cannotPrepare(e);
  }
}

// ---- Words --------------------------------------------------------------------------------------

export const fundText = f => `${amountText(f.sats)} ${f.name}`;

export function wordsOfClaim({funds, ids}) {
  // One currency can land in two places (the VerusID and the wallet).
  const sums = new Map();
  for (const f of funds) sums.set(`${f.systemId}|${f.currencyId}`, {name: f.name, sats: new BigNumber(sums.get(`${f.systemId}|${f.currencyId}`)?.sats ?? 0).plus(f.sats)});
  const money = sums.size === 1 ? fundText([...sums.values()][0]) : sums.size ? `${sums.size} currencies` : null;
  const people = ids.length === 1 ? ids[0].name : ids.length ? `${ids.length} VerusIDs` : null;
  return {what: [money, people].filter(Boolean).join(' and '), ids: ids.map(i => i.name)};
}

// ---- The claim -----------------------------------------------------------------------------------

// What the wallet needs of a sent transaction to show the ID and the currency (JSON, no key).
const receiptOf = tx => ({type: tx.type, systemId: tx.systemId, coinObj: {id: tx.coinObj?.id, system_id: tx.systemId}, txid: tx.txid, identity: tx.identity ?? null, outputs: tx.outputs ?? []});
const sentOf = batch => (batch?.transactions ?? []).filter(tx => tx.status === 'submitted').map(receiptOf);

// Links the claimed IDs and adds the currencies that the profile does not show yet. Resolves to false when
// a part did not work: the claim itself is out.
export async function showInWallet({receipts, testnet, sessionScope}) {
  if (!receipts.length) return true;
  const requestContext = {sessionScope};
  const now = () => store.getState();
  try {
    const {identityLinkError, currencyAddError} = await reconcileSpendableKeyClaimResults({
      results: receipts,
      requestContext,
      linkClaimedIdentities: (results, context) =>
        linkClaimedIdentitiesForSession({
          results,
          requestContext: context,
          activeAccount: now().authentication.activeAccount,
          activeCoinList: now().coins.activeCoinList,
          dispatch: store.dispatch,
          linkIdentity: linkVerusId,
          updateIdentityWallet: updateVerusIdWallet,
          clearLifecycle: clearChainLifecycle,
          createSetUserCoinsAction: setUserCoins,
          refreshLifecycles: refreshActiveChainLifecycles,
        }),
      addMissingRedeemedCurrencies: (results, context) =>
        addRedeemedCurrenciesForSession({
          results,
          requestContext: context,
          activeAccount: now().authentication.activeAccount,
          activeCoinList: now().coins.activeCoinList,
          requestIsTestnet: testnet,
          dispatch: store.dispatch,
        }),
    });
    for (const id of new Set(receipts.map(r => r.coinObj.id))) {
      for (const what of [API_GET_FIATPRICE, API_GET_TRANSACTIONS, API_GET_BALANCES]) store.dispatch(expireCoinData(id, what));
    }
    return !identityLinkError && !currencyAddError;
  } catch (e) {
    return false;
  }
}

// Sends the claim. kept: {batch, words} of an earlier look (signed transactions, no key), or null.
// Returns {words, receipts}.
export async function sendClaim({preflight, words, sessionScope, testnet, kept, keep, wait}) {
  let box = kept;
  const attempt = async batch => {
    const account = store.getState().authentication.activeAccount;
    await broadcastSpendableKeyClaim({
      preflightPlan: batch ? null : preflight,
      pendingBroadcast: batch,
      loadPendingBroadcast: async () => box.batch,
      ownerAccountHash: sessionScope.accountHash,
      currentOwnerWalletBinding: batch ? getCurrentPendingClaimWalletBinding(batch, account) : null,
      persistPendingBroadcast: async next => {
        const value = {batch: next, words: box?.words ?? words};
        await keep(value);
        box = value;
      },
    });
    return {words: box.words, receipts: box.batch.transactions.map(receiptOf)};
  };
  try {
    return await sendBatch({
      attempt,
      latest: () => box?.batch ?? null,
      resumed: !!kept,
      redoIsSafe: true,
      refused: () => (sentOf(box?.batch).length ? 'A part of the claim went out. The network did not take the rest. Look at what is left.' : 'The claim did not go out. Nothing was claimed. Look at it again.'),
      wait,
    });
  } catch (e) {
    // The part that is out already belongs to this wallet.
    const went = sentOf(box?.batch);
    await showInWallet({receipts: went, testnet, sessionScope});
    throw e?.code === 'NOT_SENT' ? Object.assign(e, {went: went.map(({txid, systemId}) => ({txid, systemId}))}) : e;
  }
}
