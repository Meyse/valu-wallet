// The request types of the new sheets. ONE FILE PER TYPE (types/<id>.js) AND ONE LINE IN `TYPES` BELOW.
//
// A request is a signed envelope (GenericRequest) with one or more details. Each detail has one type.
// RequestSheet.js draws every request; it asks the type for the words, the rows and the answer.
// It does by itself, for every type: the checks (signature, grouping, network, expiry), who asks and
// the Requester page, the ID that answers and the choice page, loading and every problem page, the
// confirm and result sheets, one signed reply and its delivery, the retry, Home and Activity.
//
// THE CONTRACT. A type is a plain object:
//
//   id           'pay'. Also the kind of its Home row.
//   status       'ready': the new sheet. 'stub': the old screens (DeepLink). 'unsupported': the app cannot
//                do it at all, the sheet says "Request not supported". A request with one stub in it goes to
//                the old screens as a whole when these can do all of it, else it is not supported.
//   detailKeys   [vdxfid]: the details it answers.
//   takes(detail, request)   optional. False: another type takes this detail (same key, other flags).
//   absorbs      optional [vdxfid]: details that are no step of their own when this type is in the
//                request (the ID constraints of a sign-in next to a payload it belongs to).
//   link         optional, for an older link that is no GenericRequest. See "Older links" below.
//   secret       optional. True, or secret(detail) -> boolean: the request holds a key that spends or
//                private data in readable form. It is never kept: no Home row, no
//                storage, no log.
//   noReply      optional. True: its answer never has details (a payment, a claim, a backup): nothing goes back.
//   pays         optional. True: it pays from this wallet. The button of its confirm sheet asks for Face ID or fingerprint,
//                else the Valu password (components/useConfirmUser.js), before `answer` runs: once for each payment, and
//                not again for a transaction that a later look goes on with.
//   repeats(request)  optional. True: the same request may be answered more than once (a standing QR code).
//
//   title        the title of the sheet: 'Sign In'.
//   needsId      true: a VerusID signs the answer. The sheet picks it by the request's ID constraints.
//   allowsId({request, detail, view, identity}) -> boolean   optional: this step takes only some IDs (an ID
//                change: the ID it changes). The sheet offers only the IDs that every step takes. One ID
//                signs the whole reply.
//   signs(request)  optional. False: this one request of the type needs no signature, so no ID and no ID row.
//   needs(view) -> [{label, iAddress}]   optional, with allowsId: the IDs to name on the "no fitting ID" page.
//   idVerb       optional, for screen readers: 'Sign in as'.
//
//   read({request, detail, index}) -> view
//                What the detail says, as plain values. No network, no React. Throw problemError() to refuse.
//   check({request, detail, index})   optional, async: a check of its own, with the checks of the sheet: before
//                anything of the request shows, is offered or is kept on Home. Throws as `load`. What it returns
//                is added to the view (a request that ended is finished without it: then `view` has none of it).
//   load(a) -> loaded          optional, async: what the page needs from the network (a balance, a fee).
//                A connection failure shows "No connection" with Try again; problemError() refuses. It runs
//                again when the ID changes.
//
//   needsPrivate({loaded}) -> 'profile' or null   optional: the page can offer the step that adds a private address to the
//                profile (privateAddress/usePrivateStep.js); it gets it as `a.step`. A problem of `load` with needsPrivate:
//                'id' or 'profile' offers it by itself. After the step everything is looked up again.
//
//   loadsInTurn  optional. True: load runs only when the steps before it are done (what it looks up depends
//                on them), so `loaded` is null in `step` until then.
//
//   topic(a) -> 'Sign in'      the heading is "Request: <topic>".
//   summary(a) -> string or null   optional: one line under it, only when it says something new. Never who asks
//                and what again: the pill says who asks, the heading says what.
//   verb         'sign in': the Home row of a request with more steps says "Asks you to sign in and then pay".
//   step(a) -> {icon, tone, label, value, sub}   its row in a request with more than one step.
//   inline       true: that row says every fact (what leaves, where it goes), so in such a
//                request it has no page of its own.
//   Page(a)      a React component: the cards between the ID and the button, from requests/parts.js only.
//                It may read and set `choice` (setChoice(patch)), and open one page one level down with
//                openDetail(param).
//                choice is kept in the profile's file with a sent transaction: never put a key in it.
//   DetailPage(a)              optional: that page. It gets `param`. detailTitle(param) -> its title.
//   button(a) -> 'Sign in' or {label, disabled, opens, onPress, loading}   the blue button; it names the
//                result. opens: a param for DetailPage (the user must look there first). onPress: the tap
//                stays on the page and does this (open a locked key), with `loading` while it runs.
//   confirm(a) -> null or {title, body, facts, note, button, warning}   optional: the second confirm sheet.
//                Only for payments and ID changes; share a credential keeps the one it has (Max, 2026-12-29).
//
//   answer({...a, assertActive, assertInTime, sessionScope, broadcast, resumed}) -> {details, value, choice}   async.
//                choice: optional, in the place of a.choice for a later look at a done step (what the page
//                picked by itself, so that a later look answers with that same thing).
//                details: the response details (ordinal VDXF objects), [] when it adds none. Build them
//                from view, loaded and choice: what the page showed is what goes out. Call assertActive()
//                after each await. The sheet signs and delivers; a type never does.
//                assertInTime(): the end of the request itself; call it right before a transaction goes out.
//                broadcast(fn): the ONLY way to send a transaction, at most once per step. fn broadcasts and
//                returns a JSON value (the txid and all that `details` needs from it). The sheet keeps that
//                value before it goes on. When answer runs again (a retry of the reply, the app was closed),
//                broadcast returns the kept value and does not call fn. Then `resumed` is true and `loaded`
//                is null: use the value. An error of fn counts as "result not known" and the step never runs
//                again, unless it has code 'NOT_SENT' (nothing left the phone; `went`: [{txid, systemId}] of a part that
//                did, and that is not done again).
//                An error with `reload: true` looks everything up again and shows its message over the page
//                (a price that changed after the review).
//   resumes      optional. True: a transaction whose result is not known can go on. fn gets {kept, keep}:
//                await keep(value) writes the SIGNED transaction down before it goes out (JSON, never a
//                key); after that, "Try again", a second look or a restart runs answer again with
//                `resumed`, and fn gets that value as `kept`. fn may then only look that transaction up and
//                send those same bytes, never make another one.
//   unfinished(kept) -> {title, text}   optional: the words of that page (PROBLEM.unfinished).
//   transactions(kept) -> [{txid, systemId}]   optional: the transactions in a kept value (of `broadcast` or `keep`)
//                that went out or may have. The result sheet shows them, and every page that says that a step
//                went through or that its result is not known.
//
//   result({...a, value, delivered}) -> {title, body, icon}   optional: the words of the result sheet.
//   afterword({value}) -> string or null   optional: what the user must still know after it. A request with
//                more steps shows it on each page after the step and in the result.
//   doneLine({...a, value, delivered}) -> 'You paid 5 VRSC to shop@' or null   optional: what the step did, in the
//                result of a request with more steps. No full stop. Without it: activityLine.
//   leftOut({...a, value}) -> {title, text} or null   optional: the step was passed without doing it (a claim with no
//                backup). The result of a request with more steps says so first, with this title.
//   noResult     optional. True: a request with only this step closes after its button, with no result sheet.
//   homeLine(a) -> 'Asks you to sign in'     the line of the open request on Home.
//   release({view, choice, identity, assertActive})   optional, async: the last look at an answer that waited for the
//                other steps, right before the reply is signed, also on a retry. It throws to stop the reply. It can
//                return a function (not async) that throws too: it runs again up to the moment of the send.
//   activityLine({...a, delivered}) -> string or null   the Activity row, words only. null: no row.
//   offerOf(request) -> offer or null   only on newId (and `offerOf` of a link): the requester can make an
//                ID (newId/offer.js). The sheet then offers it by itself.
//   flow         optional: this type owns its approval and its reply (types/connectApp.js: its engine keeps the
//                request, pays once and sends its own answer). Such a type is always the one step of its
//                request. The sheet still draws the pill, the heading, Page, DetailPage, the button, the problem
//                pages and the result; it does not call read, load, confirm, answer or result, picks no ID,
//                sends no reply, and writes no Home row, progress or answered mark for it.
//                  flow.open({request, hex, sessionScope}) -> {requester, ...}   async, in place of the checks
//                                of the sheet: it runs every check itself, and it throws to refuse.
//                  flow.hexOf(jobId) -> hex   async: the request of a Home row (route param jobId).
//                  flow.use({request, hex, opened, sessionScope, close}) -> state   a hook. opened: what `open`
//                                returned, null until then. The sheet reads from the state:
//                                loading, working (the button spins and nothing closes the sheet), problem
//                                ({title, text, retry, final}), title (of the sheet, in the place of the type's), error (text above the button), retry(),
//                                addPrivate ({systemID, identity} or null: the private address step runs for it, as `a.step`),
//                                leave() (the user closes the sheet), tap() (the blue button), done (null or {title, body, icon, buttons, onClose}).
//                                All functions of the type get the state as `a.flow`.
//
// `a` holds: request, detail, index, view, loaded (null until it is there), choice, setChoice, identity
// ({iAddress, name, chainId, systemID} or null), requester ({name, signature, signer, app}; app: {id, name} of the connected app
// for which a phone asks), destination
// ({kind: 'post' | 'redirect' | 'none', host}), last (the last step of the sheet: its button ends the request), others
// (the type ids of the other steps), openDetail.
//
// Older links (a login or an invoice link from before GenericRequest): the type also has
//   link: {
//     id,                     the deeplink id.
//     hexOf(data) -> hex      the parsed deeplink data as bytes; parse(hex) reads them back.
//     parse(hex) -> request   any object; it comes back as `request` everywhere.
//     detailOf(request)       what `read` gets as `detail`.
//     check(request) -> {name, signature, signer}   async: every check of the old screen; throws.
//     assertInTime(request)   the expiry check, synchronous; it runs again at the tap.
//     constraintsOf(request)  optional: a GenericRequest-like object with the ID constraints.
//     destinationOf(request)  as `destination`.
//     offerOf(request)        optional: the offer to make an ID (newId/offer.js), or null.
//     deliver({request, details, identity, sessionScope, assertActive, deadline}) -> 'post' | 'redirect' | 'none'
//   }
import {
  CREATE_WALLET_BACKUP_DETAILS_VDXF_KEY,
  DATA_PACKET_REQUEST_VDXF_KEY,
  GENERIC_REQUEST_DEEPLINK_VDXF_KEY,
  GenericRequest,
  VERUSPAY_INVOICE_DETAILS_VDXF_KEY,
} from 'verus-typescript-primitives';
import {validateGenericRequestGroupings} from '../../utils/deeplink/validator/allowedGenericRequestGroupings';
import {classifyRequest, REQUEST_KIND} from '../credentials/credentialOffer';
import backup from './types/backup';
import changeId from './types/changeId';
import claimFunds from './types/claimFunds';
import connectApp from './types/connectApp';
import encryptionAddress from './types/encryptionAddress';
import newId from './types/newId';
import olderLogin from './types/olderLogin';
import pay from './types/pay';
import readData from './types/readData';
import shareCredential from './types/shareCredential';
import signData from './types/signData';
import signIn from './types/signIn';

export const TYPES = [
  signIn,
  newId,
  pay,
  claimFunds,
  changeId,
  signData,
  readData,
  encryptionAddress,
  shareCredential,
  connectApp,
  backup,
  olderLogin,
];

export const REQUEST_ROUTE = 'RedesignRequest';

// The two built types keep their own sheets for a request that asks only for that
// (credentials/ShareRequest.js, ReceiveCredential.js). Next to other steps, a share is a step (types/
// shareCredential.js), and a credential to receive goes to the old screens.
const OWN_SHEETS = {
  [REQUEST_KIND.offer]: 'RedesignReceiveCredential',
  [REQUEST_KIND.share]: 'RedesignShareRequest',
};

// The kind of a Home row: the type, or this one for a request with more than one step.
export const STEPS_KIND = 'steps';
export const isRequestKind = kind => kind === STEPS_KIND || TYPES.some(t => t.id === kind);

const typeOfDetail = (detail, request) => {
  const key = detail?.getIAddressKey?.();
  return TYPES.find(t => (t.detailKeys || []).includes(key) && (!t.takes || t.takes(detail, request))) ?? null;
};

// The request holds a key that spends, or private data in readable form (`secret` of the type).
export const secretIn = (type, detail) => (typeof type?.secret === 'function' ? type.secret(detail) === true : type?.secret === true);

// A credential to receive (a data packet with a download address): no type here takes it.
const isOffer = s => !s.type && s.key === DATA_PACKET_REQUEST_VDXF_KEY.vdxfid;

// True when the old screens do the whole request. They took fewer combinations than the wallet admits now, and
// their invoice screen ends the request: next to it nothing else is done and no reply goes out.
const oldScreensDo = request => {
  const {details} = request;
  if (details.length > 1 && details.some(d => d.getIAddressKey() === VERUSPAY_INVOICE_DETAILS_VDXF_KEY.vdxfid)) return false;
  try {
    validateGenericRequestGroupings(details);
    return true;
  } catch (e) {
    return false;
  }
};

// What the app does with a request:
//   {kind: 'own', route}       one of the two built sheets.
//   {kind: 'old'}              the old screens (a stub or a credential to receive is in it, and they do the
//                              whole request).
//   {kind: 'unsupported'}      the new sheet says so.
//   {kind: 'steps', steps: [{type, detail, index}]}   the new sheet, in the order of the request.
// skipBackup: the caller asked for no wallet backup step (utils/deeplink, skipWalletBackupRequests).
export function planOf(request, {skipBackup = false} = {}) {
  const own = OWN_SHEETS[classifyRequest(request)];
  if (own) return {kind: 'own', route: own};
  const all = (request?.details || []).map((detail, index) => ({detail, index, type: typeOfDetail(detail, request), key: detail?.getIAddressKey?.()}));
  // An app on another chain: assertSupportedGenericRequest (envelopeValidator.js) refuses it.
  if (!all.length || request.hasDelegatorSystemID?.()) return {kind: 'unsupported'};
  // The old screens store or show what they get: never a request with a secret in it.
  const old = () => ({kind: !all.some(s => secretIn(s.type, s.detail)) && oldScreensDo(request) ? 'old' : 'unsupported'});
  if (all.some(s => (!s.type && !isOffer(s)) || s.type?.status === 'unsupported')) return {kind: 'unsupported'};
  if (all.some(isOffer)) return old();
  // A type with a flow answers its whole request alone, with the details that belong to it.
  const alone = all.find(s => s.type.flow && s.type.status === 'ready');
  if (alone) {
    const {type, detail, index} = alone;
    return all.every(s => s === alone || (type.absorbs || []).includes(s.key)) ? {kind: 'steps', steps: [{type, detail, index}]} : {kind: 'unsupported'};
  }
  if (all.some(s => s.type.status !== 'ready')) return old();
  const steps = all
    .filter(s => !all.some(o => o !== s && (o.type.absorbs || []).includes(s.key)))
    .filter(s => !(skipBackup && all.length > 1 && s.key === CREATE_WALLET_BACKUP_DETAILS_VDXF_KEY.vdxfid));
  return {kind: 'steps', steps: steps.map(({type, detail, index}) => ({type, detail, index}))};
}

export const parseGeneric = hex => {
  const request = new GenericRequest();
  request.fromBuffer(Buffer.from(hex, 'hex'), 0);
  return request;
};

const linkType = id => (id ? TYPES.find(t => t.link?.id === id) ?? null : null);

// A request as the sheet holds it: {request, plan, link}. link: null for a GenericRequest. Throws when
// the bytes cannot be read.
export function openSource({hex, link = null, skipBackup = false}) {
  if (!link) {
    const request = parseGeneric(hex);
    return {request, plan: planOf(request, {skipBackup}), link: null};
  }
  const type = linkType(link);
  if (type?.status !== 'ready') return {request: null, plan: {kind: type?.status === 'stub' ? 'old' : 'unsupported'}, link: null};
  const request = type.link.parse(hex);
  return {request, plan: {kind: 'steps', steps: [{type, detail: type.link.detailOf(request), index: 0}]}, link: type.link};
}

// The route of a request that is kept as bytes, or null for the old screens.
export function routeForSource(source) {
  let plan;
  try {
    ({plan} = openSource(source));
  } catch (e) {
    return REQUEST_ROUTE; // The sheet says "Request not valid".
  }
  if (plan.kind === 'own') return plan.route;
  return plan.kind === 'old' ? null : REQUEST_ROUTE;
}

// A parsed deeplink (reducers/deeplink.js: id, data, passthrough) as {route, hex, link, skipBackup}, or
// null for the old screens.
export function routeForDeeplink({id, data, passthrough = null}) {
  // "Link this ID" from a service notification: only the old screens link an ID. Never a link with a secret.
  if (passthrough?.fqnToAutoLink && !(typeof data === 'string' && holdsSecret({hex: data}))) return null;
  const skipBackup = passthrough?.skipWalletBackupRequests === true;
  let hex;
  let link = null;
  if (id === GENERIC_REQUEST_DEEPLINK_VDXF_KEY.vdxfid) {
    if (typeof data !== 'string') return null;
    hex = data;
  } else {
    const type = linkType(id);
    if (type?.status !== 'ready') return null;
    link = id;
    try {
      hex = type.link.hexOf(data);
    } catch (e) {
      return null;
    }
  }
  const route = routeForSource({hex, link, skipBackup});
  return route ? {route, hex, link, skipBackup} : null;
}

// True when the request holds a secret that must not be kept, also when nobody can tell: what cannot be read is
// never kept.
export function holdsSecret({hex, link = null}) {
  try {
    if (link) {
      const type = linkType(link);
      return !type || secretIn(type, null);
    }
    const request = parseGeneric(hex);
    return (request.details || []).some(d => secretIn(typeOfDetail(d, request), d));
  } catch (e) {
    return true;
  }
}
