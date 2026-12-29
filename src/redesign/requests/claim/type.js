// The words and the answer of the claim type (types/claimFunds.js, which loads this file when a claim link
// opens). The key and the work are in ./claim.js.
import {withTimeLimit} from '../../credentials/credentialRequests';
import {isLocked, openKey, sendClaim, showInWallet, unlock, wordsOfClaim} from './claim';
import {transactionsIn} from '../signedBatch';
import {ClaimDetailPage, ClaimPage} from './ClaimPage';

const MISSING = 'Valu Wallet could not add everything to your lists. Add the currency or link the VerusID yourself.';
const paint = () => new Promise(resolve => setTimeout(resolve, 50));

const kinds = ({funds, ids}) => [funds.length ? 'funds' : null, ids.length === 1 ? 'a VerusID' : ids.length ? 'VerusIDs' : null].filter(Boolean).join(' and ');

// Opens a key with the typed password, on the page. Only its own words reach the screen.
async function openLocked({request, detail, loaded, choice, setChoice}) {
  if (loaded.key.opening) return;
  loaded.key.opening = true;
  setChoice({busy: true, wrong: null, stopped: null});
  await paint(); // The key derivation blocks the app for a moment: show the spinner first.
  try {
    unlock(detail, loaded.key.password);
    const key = await withTimeLimit(openKey({request, detail, keepPrivate: choice.privateAddress === 'keep'}));
    loaded.key = key; // The password goes.
    loaded.locked = false;
    setChoice({busy: false});
  } catch (e) {
    loaded.key.opening = false;
    // The password was right, and the link itself has a problem: that is no error of the field.
    if (e?.problem) return setChoice({busy: false, stopped: {text: `${e.problem.title}. ${e.problem.text}`, transactions: e.problem.transactions ?? []}});
    setChoice({busy: false, wrong: e?.plain ? e.message : 'Valu Wallet could not reach the network. Check your connection and try again.'});
  }
}

export default {
  read: () => ({}),
  load: async ({request, detail, choice}) =>
    isLocked(detail) ? {locked: true, key: {}} : {locked: false, key: await openKey({request, detail, keepPrivate: choice.privateAddress === 'keep'})},

  topic: ({loaded}) => (loaded.locked ? 'Claim funds' : `Claim ${kinds(loaded.key.model)}`),
  summary: ({loaded}) => (loaded.locked ? 'A password protects this link. The person who sent it has the password.' : `This link holds ${kinds(loaded.key.model)} for you.`),
  step: ({loaded}) => ({icon: 'rowCoin', label: 'Claim funds', value: loaded?.key?.model ? wordsOfClaim(loaded.key.model).what : 'A password protects them'}),
  Page: ClaimPage,
  DetailPage: ClaimDetailPage,
  detailTitle: param => (param === 'scan' ? 'Scan the password' : 'Private address'),
  button: a => {
    const {loaded, choice} = a;
    if (loaded.locked) return {label: 'Open the link', disabled: !loaded.key.password, loading: !!choice.busy, onPress: () => openLocked(a)};
    const {funds, ids} = loaded.key.model;
    return funds.length + ids.length > 1 ? 'Claim all' : `Claim ${wordsOfClaim(loaded.key.model).what}`;
  },

  answer: async ({request, detail, loaded, choice, assertActive, broadcast, resumed, sessionScope}) => {
    const testnet = request.isTestnet();
    let fresh = null;
    if (!resumed) {
      // At the tap: the key is looked at again, and the claim made now is the one that the page showed.
      try {
        fresh = await withTimeLimit(openKey({request, detail, keepPrivate: choice.privateAddress === 'keep'}));
      } catch (e) {
        throw e?.problem ? e : Object.assign(e, {reload: true});
      }
      assertActive();
      if (JSON.stringify(fresh.model) !== JSON.stringify(loaded.key.model)) {
        throw Object.assign(new Error('What is on this link changed. Look at it again.'), {plain: true, reload: true});
      }
    }
    const value = await broadcast(({kept = null, keep}) => sendClaim({preflight: fresh?.preflight, words: fresh ? wordsOfClaim(fresh.model) : null, sessionScope, testnet, kept, keep}));
    const shown = await showInWallet({receipts: value.receipts, testnet, sessionScope});
    return {details: [], value: {...value, shown}};
  },
  unfinished: () => ({
    title: 'Claim not finished',
    text: 'The network did not say if the whole claim went out. Try again: Valu Wallet looks for it first and sends only what is missing. If you close this, open the link again to go on.',
  }),

  transactions: value => transactionsIn(value),

  afterword: ({value}) => {
    const {ids} = value.words;
    const wait = ids.length ? `Send nothing to ${ids.length === 1 ? ids[0] : 'the VerusIDs'} before the network confirms the claim.` : '';
    return [wait, value.shown === false ? MISSING : ''].filter(Boolean).join(' ') || null;
  },
  result: ({value, requester}) => {
    const from = requester?.signature === 'valid' ? ' The link was from:' : '';
    const {what, ids} = value.words;
    const wait = ids.length ? ` Send nothing to ${ids.length === 1 ? ids[0] : 'the VerusIDs'} before that.` : '';
    const missing = value.shown === false ? ` ${MISSING}` : '';
    return {title: 'Claim sent', body: `You claimed ${what}. The network confirms it in a few minutes.${wait}${missing}${from}`};
  },
  doneLine: ({value}) => `You claimed ${value.words.what}. The network confirms it in a few minutes`,
  homeLine: () => 'Holds funds for you',
  activityLine: ({value}) => `You claimed ${value.words.what}`,
};
