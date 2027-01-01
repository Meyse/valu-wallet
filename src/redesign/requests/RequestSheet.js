// The one sheet of every request type (DESIGN.md, "Request sheets"): the checks, who asks, the ID that
// answers, the page of the type, the confirm sheet, one signed reply and the result. What differs per
// type comes from its file (registry.js has the contract). A request with more than one step shows the
// steps first, then a page for each step that needs one, in the order of the request.
// Bound to the request it opened with: a later request never changes an open review (getId in
// home/HomeShell.js gives each its own screen).
import React, {useContext, useEffect, useMemo, useRef, useState} from 'react';
import {ReactReduxContext, useSelector} from 'react-redux';
import {BackHandler, View} from 'react-native';
import Sheet from '../components/Sheet';
import Icon from '../components/Icon';
import {NATIVE_SHEET} from '../components/nativeSheet';
import {useConfirmUser} from '../components/useConfirmUser';
import {useConfirmIcon} from '../logic/confirmUser';
import {Text} from '../components/Text';
import {type as textType} from '../theme/tokens';
import {themedStyles} from '../theme/theme';
import {TxList} from '../money/TxRows';
import LineIcon from '../transfer/icons';
import SheetScreen, {SheetButton} from '../credentials/SheetScreen';
import {
  assertRequestTimesValid,
  CHECK_TIME_LIMIT_MS,
  closeRequest,
  dropUnnamedRequest,
  isNetworkFailure,
  keptRequestsSettled,
  markAnswered,
  openRequests,
  progressOf,
  rememberAnswered,
  rememberRequest,
  requestAnswered,
  requestRef,
  sentFor,
  validateIncomingRequest,
  withTimeLimit,
} from '../credentials/credentialRequests';
import {answeringIdentities} from '../credentials/shareResponse';
import {useIdentityNamesOn} from '../credentials/identityNames';
import {NETWORK_SYSTEM} from '../credentials/credentialOffer';
import {useLinkedIdentities} from '../credentials/useLinkedIdentities';
import {assertResponseDestination, describeDestination, sendDeadlineFromNow} from './delivery';
import {idKey, neededIds, parentOfIdentity, systemOfChain} from './identity';
import {useHoldSheet} from './oneSheet';
import {createSheetPages} from './pages';
import {Choice, FactsCard, Heading, IdRow, InfoRow, LoadingState, Notice, ProblemState, RequesterPage, RequesterPill, RowsCard, SheetError} from './parts';
import {PROBLEM, problemOf} from './problems';
import {openSource, REQUEST_ROUTE, secretIn, STEPS_KIND} from './registry';
import {createRun} from './runRequest';
import connectApp from './types/connectApp';
import {useNewIdForm} from './newId/form';
import {newIdOfRequest, useNewIds} from './newId/store';
import newId from './types/newId';
import {usePrivateStep} from '../privateAddress/usePrivateStep';
import StepNotices from '../privateAddress/StepNotices';
import {inOrder, NOTHING_SENT} from './words';

const PAGES = createSheetPages('Request', {main: null, requester: 'Requester', ids: 'Choose an ID', detail: null});
const UNKNOWN_REQUESTER = 'Unknown requester';
// The choice "Request a new ID" on the ID page, in the place of an ID.
const NEW_ID = 'new';
// The requests whose answer is on its way, by profile and a hash of the request, also through a lock. Android: a drag takes a sheet away while it
// sends (react-native-screens cannot refuse it), and the same request can open again before that ends.
const underWay = new Set();
// Answered before: with the transactions that went out for it, as this profile kept them.
const answeredProblem = hex => ({...PROBLEM.answered, transactions: sentFor(hex)});
const FLOW_OF_JOBS = connectApp.flow;

const NO_FLOW = {use: () => null};

// Every check of the old screens before a request shows, then who asked.
async function checkGeneric(request) {
  const {delegated} = (await validateIncomingRequest(request)) ?? {};
  // A POST address the wallet cannot send to: refused now, not after the user signs.
  assertResponseDestination(request);
  if (!request.isSigned()) return {name: UNKNOWN_REQUESTER, signature: 'unsigned', signer: {}};
  const {getSignedRequestDisplayProps} = require('../../utils/deeplink/handlers/requestDisplayUtils');
  const p = await getSignedRequestDisplayProps(request);
  return {
    name: p.signerFqn || p.signerIdentityID || UNKNOWN_REQUESTER,
    signature: 'valid',
    signer: {identityID: p.signerIdentityID, systemID: p.signerSystemID, systemName: p.signerSystemName, sigtime: p.sigtime},
    // A phone of a connected app asks for that app (./connectedApp.js).
    ...(delegated ? {app: await require('./connectedApp').appOf(request)} : null),
  };
}

// What the user reads when the reply was not delivered. after: a step of this request went through.
function notDelivered(error, after) {
  const known = problemOf(error);
  // The user disconnected the app meanwhile: no retry can deliver this answer.
  if (known.kind === 'notConnected') return known;
  const own = error?.plain || error?.code === 'SEND_TIMEOUT' || error?.code === 'SEND_RESULT_UNKNOWN' || /^(The answer was|No app on this phone|The signed answer)/.test(error?.message ?? '');
  // A step that was approved before can stop the answer in its own words.
  const reason = error?.problem && known.kind !== 'expired' ? known.text : known.kind === 'expired' ? 'The request expired before the answer went out.' : known === PROBLEM.moved ? known.text : isNetworkFailure(error) ? PROBLEM.offline.text : own ? error.message : 'Valu Wallet could not sign or send the answer. Try again.';
  return {
    kind: 'undelivered',
    title: 'Answer not delivered',
    // "Nothing was sent" and "This change was not sent" are about the answer only.
    text: after ? `${reason.replace(/(Nothing was|This change was not) sent\./, 'The answer was not sent.')} What you approved before went through. Valu Wallet does not do it again.` : reason,
    retry: known.kind !== 'expired',
    final: known.kind === 'expired',
  };
}

// A Home row of a type with a flow names its request by a job (route param jobId): the request itself comes
// from the profile's encrypted store.
export default function RequestSheet(props) {
  const {requestHex, jobId} = props.route.params ?? {};
  const [found, setFound] = useState({hex: requestHex ?? null, problem: null});
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (requestHex || !jobId) return undefined;
    let alive = true;
    setFound({hex: null, problem: null});
    FLOW_OF_JOBS.hexOf(jobId).then(
      hex => alive && setFound({hex, problem: null}),
      e => alive && setFound({hex: null, problem: {...problemOf(e), retry: true}}),
    );
    return () => {
      alive = false;
    };
  }, [requestHex, jobId, attempt]);
  if (found.hex || !jobId) return <OpenRequest {...props} hex={found.hex ?? undefined} />;
  const {problem} = found;
  const close = () => props.navigation.goBack();
  return (
    <SheetScreen
      title="Request"
      onClose={close}
      footer={
        problem ? (
          <>
            <SheetButton label="Try again" onPress={() => setAttempt(n => n + 1)} testID="request-retry" />
            <SheetButton second label="Close" onPress={close} testID="request-close-problem" />
          </>
        ) : null
      }
      testID="request-sheet">
      {problem ? <ProblemState title={problem.title} text={problem.text} /> : <LoadingState />}
    </SheetScreen>
  );
}

// The hex, the link and the profile are fixed when the sheet opens.
function OpenRequest({navigation, route, hex: openedHex}) {
  const [{hex, link, skipBackup}] = useState(() => ({hex: openedHex, link: route.params?.link ?? null, skipBackup: route.params?.skipBackup === true}));
  const reduxStore = useContext(ReactReduxContext)?.store;
  // The profile and its session: a lock or a switch ends the review, also when the same profile opens
  // again.
  const [{owner, sessionScope}] = useState(() => {
    const state = reduxStore?.getState?.();
    const {captureSessionScope} = require('../../actions/actions/updates/sessionRequests');
    return state?.authentication ? {owner: state.authentication.activeAccount?.accountHash ?? null, sessionScope: captureSessionScope(state)} : {owner: null, sessionScope: null};
  });
  const source = useMemo(() => {
    try {
      return openSource({hex, link, skipBackup});
    } catch (e) {
      return null;
    }
  }, [hex, link, skipBackup]);
  const request = source?.request ?? null;
  const steps = useMemo(() => (source?.plan.kind === 'steps' ? source.plan.steps : []), [source]);
  const linkType = source?.link ?? null;
  const secret = useMemo(() => steps.some(s => secretIn(s.type, s.detail)), [steps]);
  const signs = step => !!step.type.needsId && step.type.signs?.(request) !== false;
  const needsId = steps.some(signs);
  const combined = steps.length > 1;
  const single = combined ? null : steps[0]?.type;
  // A type that owns its approval and its reply (registry.js, `flow`). Fixed for the life of the sheet.
  const ownFlow = single?.flow ?? null;

  const linked = useLinkedIdentities();
  // {phase: 'checking' | 'ready' | 'problem', requester, views, problem}
  const [check, setCheck] = useState({phase: 'checking'});
  // Try again runs every check and lookup again.
  const [attempt, setAttempt] = useState(0);
  const [answering, setAnswering] = useState({loaded: false, ids: [], unchecked: []});
  // signWith: the ID that Home opened this request for (an ID that was just made for it).
  const [pickedKey, setPickedKey] = useState(route.params?.signWith ?? null);
  // What each step needs from the network: {[pos]: {key, data}} (key: the attempt and the ID it is for).
  const [loads, setLoads] = useState({});
  const [choices, setChoices] = useState({});
  // The step whose page shows; null: the list of steps.
  const [pos, setPos] = useState(null);
  const [view, setView] = useState('main');
  const [detailParam, setDetailParam] = useState(null);
  // The confirm sheet: {pos, args, ...words}: what it shows is what the step gets.
  const [confirm, setConfirm] = useState(null);
  // Face ID, fingerprint or the Valu password, before a step that pays (`pays` in registry.js).
  const user = useConfirmUser({body: 'Enter your Valu password to confirm this payment.', action: 'Confirm', holdsAction: true});
  const confirmWith = useConfirmIcon(navigation);
  const [send, setSend] = useState({phase: 'idle'});
  const deadlineRef = useRef(0);
  const runRef = useRef(null);
  // The next check starts a new run from what is kept (another review went on meanwhile).
  const renewRun = useRef(false);
  const busy = useRef(false);
  const leaving = useRef(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const destination = useMemo(() => {
    if (!request) return null;
    try {
      return linkType ? linkType.destinationOf(request) : describeDestination(request);
    } catch (e) {
      return null;
    }
  }, [request, linkType]);
  const repeats = useMemo(() => {
    try {
      return !!request && steps.length > 0 && steps.every(s => s.type.repeats?.(request) === true);
    } catch (e) {
      return false;
    }
  }, [request, steps]);

  // Nothing goes back to the requester (a payment, a claim): the page of the requester names no address for it.
  const noReply = steps.length > 0 && steps.every(s => s.type.noReply === true);

  const assertTimes = () => (linkType ? linkType.assertInTime(request) : assertRequestTimesValid(request));

  // 1. The checks.
  useEffect(() => {
    let alive = true;
    deadlineRef.current = Date.now() + CHECK_TIME_LIMIT_MS;
    (async () => {
      if (!source) return setCheck({phase: 'problem', problem: PROBLEM.invalid});
      if (source.plan.kind !== 'steps') return setCheck({phase: 'problem', problem: PROBLEM.unsupported});
      setCheck({phase: 'checking'});
      try {
        if (ownFlow) {
          const opened = await withTimeLimit(ownFlow.open({request, hex, sessionScope}));
          if (alive) setCheck({phase: 'ready', requester: opened.requester, views: [null], opened});
          return;
        }
        const requester = await withTimeLimit(linkType ? linkType.check(request) : checkGeneric(request));
        // The answered marks and the sent transactions of this profile are known after this.
        await keptRequestsSettled();
        if (!alive) return;
        if (!repeats && requestAnswered(hex)) return setCheck({phase: 'problem', problem: answeredProblem(hex), requester});
        const views = steps.map(s => s.type.read({request, detail: s.detail, index: s.index}));
        if (!runRef.current || renewRun.current) runRef.current = createRun({hex, owner, steps, link: linkType, saved: progressOf(hex), session: sessionScope?.sessionEpoch});
        renewRun.current = false;
        // A transaction with no known result comes first, whatever the other steps find now: they are checked after it.
        const outstanding = runRef.current.isUnknown() || !!runRef.current.unfinished();
        for (const [p, s] of steps.entries()) {
          if (!s.type.check || outstanding) continue;
          const more = await withTimeLimit(Promise.resolve(s.type.check({request, detail: s.detail, index: s.index})));
          if (!alive) return;
          views[p] = {...views[p], ...more};
        }
        if (!secret && !leaving.current) {
          const first = {view: views[0], requester, destination, request};
          rememberRequest(
            hex,
            {
              route: REQUEST_ROUTE,
              kind: combined ? STEPS_KIND : steps[0].type.id,
              title: requester.name,
              body: combined ? `Asks you to ${inOrder(steps.map(s => s.type.verb))}` : steps[0].type.homeLine(first),
              ...(link ? {link} : null),
              skipBackup,
            },
            owner,
          );
        }
        if (runRef.current.isUnknown()) return setCheck({phase: 'problem', problem: PROBLEM.notKnown, requester});
        setCheck({phase: 'ready', requester, views, checked: !outstanding});
      } catch (e) {
        const found = problemOf(e);
        // What went out before is never hidden behind a step that cannot go on.
        if (found.kind !== 'expired') return alive && setCheck(c => ({phase: 'problem', requester: c.requester, problem: e?.problem && found.kind !== 'offline' && runRef.current?.hasSent() ? notDelivered(e, true) : found}));
        // Expired, but it was answered, or a transaction of it went out: never "nothing was sent".
        await keptRequestsSettled();
        const kept = createRun({hex, owner, steps, link: linkType, saved: progressOf(hex), session: sessionScope?.sessionEpoch});
        // Its page names what went out.
        runRef.current = runRef.current ?? kept;
        // A payment whose result is not known yet, or that only misses its result page, goes on: else the
        // user would pay a new request a second time.
        // Not after this sheet did that already: then the request is over.
        const goesOn = kept.unfinished() || steps.some((s, p) => s.type.noReply && kept.wasDone(p) && !runRef.current?.answered(p));
        if (alive && goesOn && !kept.isUnknown() && !requestAnswered(hex)) {
          runRef.current = kept;
          return setCheck({phase: 'ready', late: true, requester: null, name: openRequests().find(r => r.hex === hex)?.title, views: steps.map(s => s.type.read({request, detail: s.detail, index: s.index}))});
        }
        const problem = !repeats && requestAnswered(hex) ? answeredProblem(hex) : kept.isUnknown() ? PROBLEM.notKnown : kept.hasSent() ? notDelivered(e, true) : found;
        if (alive) setCheck({phase: 'problem', problem});
      }
    })();
    return () => {
      alive = false;
    };
  }, [source, request, steps, linkType, hex, link, owner, skipBackup, attempt, repeats, combined, secret, destination, ownFlow, sessionScope]);
  const ready = check.phase === 'ready';

  const flow = (ownFlow ?? NO_FLOW).use({request, hex, opened: check.opened ?? null, sessionScope, close: () => navigation.goBack()});

  const fromApp = !!check.requester?.app && !ownFlow;
  // 2. The IDs that may answer. The lookups run only after the checks: they show the network the IDs.
  useEffect(() => {
    if (!ready || !needsId || !linked.loaded) return undefined;
    let alive = true;
    setAnswering(a => ({...a, loaded: false}));
    const left = () => Math.max(0, deadlineRef.current - Date.now());
    const constrained = linkType ? (linkType.constraintsOf?.(request) ?? {details: []}) : request;
    answeringIdentities({
      request: constrained,
      ids: linked.ids,
      systemOf: systemOfChain,
      parentOf: (systemID, iAddress) => withTimeLimit(parentOfIdentity(systemID, iAddress), left()),
    })
      .then(({ids, unchecked}) => ({ids: ids.map(i => ({...i, systemID: systemOfChain(i.chainId)})), unchecked}))
      // A phone of a connected app: only the IDs that approved it.
      .then(found => (fromApp ? require('./connectedApp').approvedIdentities(request, found, sessionScope) : found))
      .then(
        ({ids, unchecked}) => alive && setAnswering({loaded: true, ids, unchecked}),
        e => alive && setCheck(c => ({...c, phase: 'problem', problem: fromApp ? problemOf(e) : PROBLEM.unsupported})),
      );
    return () => {
      alive = false;
    };
  }, [ready, needsId, linked, request, linkType, fromApp, sessionScope]);

  const run = runRef.current;
  // An ID and choices that a sent transaction already used stay for the rest of the request.
  const keptKey = ready ? run?.identityKey() ?? null : null;
  // Every step must take the ID that signs (an ID change: the ID it changes).
  const ids = ready
    ? answering.ids.filter(i => steps.every((s, p) => !s.type.allowsId || s.type.allowsId({request, detail: s.detail, view: check.views[p], identity: i})))
    : answering.ids;
  const shownKey = keptKey ?? (ids.some(i => idKey(i) === pickedKey) ? pickedKey : ids.length ? idKey(ids[0]) : null);
  const identity = needsId ? ids.find(i => idKey(i) === shownKey) ?? null : null;
  const identityKey = identity ? idKey(identity) : null;
  const idReady = !needsId || (linked.loaded && answering.loaded);

  const requesterName = check.requester?.name ?? check.name ?? UNKNOWN_REQUESTER;
  const loadKey = `${attempt}|${identityKey ?? ''}`;
  const loadedOf = p => (loads[p]?.key === loadKey ? loads[p].data : null);
  const argsOf = p => {
    const step = steps[p];
    return {
      request,
      detail: step.detail,
      index: step.index,
      view: check.views[p],
      loaded: loadedOf(p),
      flow,
      step: privateStep,
      choice: run?.choiceAt(p) ?? choices[p] ?? {},
      setChoice: patch => setChoices(c => ({...c, [p]: {...c[p], ...patch}})),
      identity,
      // An ended request has no checked name: the page shows none, and the words never fail on it.
      requester: check.requester ?? {name: requesterName, signature: 'unsigned', signer: {}},
      destination,
      last: p === steps.length - 1,
      others: steps.filter(s => s !== step).map(s => s.type.id),
      openDetail: null,
    };
  };

  // A step whose lookups depend on the ones before it: these end first, also one that went out in an
  // earlier look (its answer brings what it claimed into the wallet) (`loadsInTurn`).
  const waitsTurn = p => steps[p].type.loadsInTurn === true && !steps.slice(0, p).every((s, q) => run?.answered(q));

  // 3. What the steps need from the network. Not for a step that is done: it uses what it kept.
  useEffect(() => {
    if (!ready || !idReady || (needsId && !identity)) return undefined;
    // A transaction with an open result comes first, whatever the other steps need; then all is looked up.
    if (run?.unfinished() || check.late) return undefined;
    let alive = true;
    setLoads({});
    steps.forEach((step, p) => {
      if (!step.type.load || run.usesKept(p) || waitsTurn(p)) return;
      withTimeLimit(
        Promise.resolve().then(() => step.type.load(argsOf(p))),
        CHECK_TIME_LIMIT_MS,
      ).then(
        data => alive && setLoads(l => ({...l, [p]: {key: loadKey, data}})),
        e => alive && setCheck(c => ({...c, phase: 'problem', problem: problemOf(e)})),
      );
    });
    return () => {
      alive = false;
    };
    // The arguments of load are all fixed by these.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, idReady, loadKey, steps]);
  const isLoaded = p => !steps[p].type.load || run?.usesKept(p) || waitsTurn(p) || loads[p]?.key === loadKey;

  // The steps of a request that sent a transaction before and was not answered: these go again without a
  // question (they get what they kept), then the first open one shows.
  const resume = ready && !ownFlow && !!run?.hasSent() && send.phase !== 'done';
  const shownPos = combined ? pos : steps.length ? 0 : null;

  // The requester can make an ID for the user (types/newId.js). Its page takes the place of the sign-in
  // page when no ID fits, when the user picks it, or when the request is only there for that.
  const offer = useMemo(() => {
    try {
      return (linkType ? linkType.offerOf?.(request) : request && newId.offerOf(request)) ?? null;
    } catch (e) {
      return null;
    }
  }, [request, linkType]);
  // One ID per request: not again once it is there.
  const {ids: newIds} = useNewIds(!!offer);
  const made = offer ? newIdOfRequest(newIds, offer) : null;
  const gotOne = made?.status === 'ready' || made?.reason === 'shared';
  const canOffer =
    !!offer && !gotOne && ready && !check.late && !run?.unfinished() && idReady && needsId && !linked.failed && !send.problem && send.phase === 'idle' && !keptKey && !answering.unchecked.length &&
    !linked.ids.some(i => offer.ownIDs.includes(i.iAddress)) && !steps.some((s, p) => run?.answered(p));
  const asksNewId = canOffer && (!identity || pickedKey === NEW_ID || (offer.only && !pickedKey));
  const sessionIsOpen = () => {
    const {sessionScopeIsCurrent} = require('../../actions/actions/updates/sessionRequests');
    return mounted.current && sessionScopeIsCurrent(reduxStore.getState(), sessionScope);
  };
  const newIdForm = useNewIdForm({
    active: asksNewId,
    offer,
    request,
    hex,
    link,
    requester: requesterName,
    why: offer?.only ? '' : !linked.ids.length ? 'This profile has no VerusID.' : identity ? '' : 'No ID in this profile fits.',
    sessionScope,
    assertActive: () => {
      if (!sessionIsOpen()) throw Object.assign(new Error('The profile changed.'), {code: 'SESSION_CHANGED'});
    },
    assertInTime: assertTimes,
    busy,
    mounted,
  });

  // The first problem that stops the page.
  let problem = check.phase === 'problem' ? check.problem : send.problem ?? flow?.problem ?? null;
  // A transaction of an earlier look with no known result: Try again goes on with that same one. Before all else.
  if (!problem && ready && idReady && send.phase === 'idle') problem = run?.unfinished() ?? null;
  if (!problem && ready && idReady && needsId && !identity && !asksNewId) {
    problem = linked.failed ? PROBLEM.idsUnread : answering.unchecked.length ? PROBLEM.offline : {
      kind: 'noId',
      title: 'No ID for this request',
      text: keptKey ? 'The ID you used for this request is not in this profile now.' : linked.ids.length ? 'No ID in this profile may answer this request.' : 'This profile has no VerusID to answer with.',
    };
  }
  // The private address step: for a problem page that says so (`needsPrivate`), for the page of a type that can use one
  // (`needsPrivate({loaded})`), or for a flow (`addPrivate`). 'id': on the chain for the ID that answers; 'profile': only in the profile.
  const wantsPrivate = problem?.needsPrivate ?? (!problem && ready && shownPos != null && loadedOf(shownPos) ? steps[shownPos].type.needsPrivate?.({loaded: loadedOf(shownPos)}) : null) ?? null;
  const readAgain = useRef(false);
  const privateStep = usePrivateStep({
    target: flow ? flow.addPrivate ?? null : wantsPrivate === 'id' && identity ? {systemID: identity.systemID, identity} : wantsPrivate ? {systemID: request.signature?.systemID?.toIAddress?.() ?? NETWORK_SYSTEM[request.isTestnet() ? 'testnet' : 'mainnet'], identity: null} : null,
    // A request that holds a secret has no row on Home. (Connect app keeps its own.)
    closing: secret && !ownFlow ? 'link' : 'home',
    onAdded: () => (flow ? flow.retry() : lookAgain()),
    // It was added after the request was read: the request is read again. Once, so two reads that never agree do not go round.
    onNothing: () => {
      if (flow) return flow.retry();
      if (readAgain.current) return;
      readAgain.current = true;
      lookAgain();
    },
  });
  const waitsForSteps = !problem && !asksNewId && ready && idReady && !run?.unfinished() && !check.late && steps.some((s, p) => !isLoaded(p));
  const loading = !problem && (!ready || !idReady || waitsForSteps || !!flow?.loading);
  // Ready to go on with a request that sent a transaction before.
  const allDone = resume && !loading && !problem && send.phase === 'idle' && steps.every((s, p) => run.wasDone(p));
  // The sign-in itself has ended: no answer can go out any more. (An invoice that ended does not stop it.)
  const over = allDone && !noReply && !!check.late && (() => {
    try {
      assertTimes();
      return false;
    } catch (e) {
      return true;
    }
  })();
  if (allDone && !noReply && !over) problem = notDelivered({plain: true, message: 'The answer did not go out yet.'}, true);
  const working = send.phase === 'working' || newIdForm.working || !!flow?.working || privateStep.working;

  // Another request takes the place of this sheet only when nothing is lost by it (oneSheet.js).
  // No connection before the check named it: it has no row on Home yet.
  const unnamed = check.phase === 'problem' && !!check.problem.retry && !openRequests().some(r => r.hex === hex && r.title);
  const holdPlace = useHoldSheet(
    // (Connect app keeps its request itself, and has a row on Home.)
    check.phase === 'checking' || unnamed || (secret && !ownFlow) || !!confirm || working || send.phase !== 'idle' || !!send.problem || !!send.error ||
      !!newIdForm.error || !!newIdForm.done || !!flow?.error || !!flow?.done || privateStep.asking || !!run?.hasSent() || !!run?.isUnknown() || !!run?.unfinished(),
    {isBusy: () => busy.current || flow?.isBusy?.() === true || privateStep.isBusy(), hex},
  );

  const close = () => {
    if (!busy.current && !flow?.working && !privateStep.working) navigation.goBack();
  };

  // Every check and lookup again. The old answers count no more from now on.
  const lookAgain = () => {
    if (linked.failed) linked.again();
    setCheck({phase: 'checking'});
    setAttempt(a => a + 1);
  };

  // The steps of `list` in order, then the next page or the reply.
  // fixed: the arguments that the confirm sheet showed.
  // shown: a problem page that stays while its Try again runs.
  const go = async (list, fixed = null, shown = null) => {
    if (busy.current) return;
    const mine = `${owner}|${requestRef(hex)}`;
    if (underWay.has(mine)) {
      setConfirm(null); // it would cover the page that says so
      return setSend({phase: 'idle', problem: PROBLEM.stillSending});
    }
    underWay.add(mine);
    busy.current = true;
    holdPlace();
    const store = require('../../store').default;
    const {sessionScopeIsCurrent} = require('../../actions/actions/updates/sessionRequests');
    const assertActive = () => {
      if (!mounted.current || !sessionScopeIsCurrent(store.getState(), sessionScope)) throw Object.assign(new Error('The profile changed.'), {code: 'SESSION_CHANGED'});
    };
    let delivering = false;
    // A step of an earlier look answers again: nothing new is approved or paid.
    let again = false;
    // The answers of an earlier look, before the checks of this one are complete.
    const recovers = !!run.unfinished();
    try {
      assertActive();
      // Answered meanwhile (another sheet of the same request), or expired while the sheet was open.
      if (!repeats && requestAnswered(hex)) throw Object.assign(new Error('Answered'), {problem: answeredProblem(hex)});
      if (!run.hasSent() && !run.unfinished()) assertTimes();
      setSend({phase: 'working', problem: shown});
      for (const p of list) {
        if (run.answered(p)) continue;
        again = run.usesKept(p);
        // Only what the user approved: before (kept), with this tap, or on the list of steps that says all of it. Any
        // other step stops here and shows its page, whatever this list holds.
        if (!again && fixed?.pos !== p && !steps[p].type.inline) break;
        // One question for each payment. Not for one of an earlier look: the user confirmed that transaction then. The
        // step looks everything up after it, so a price that changed during the question is not paid.
        if (!again && steps[p].type.pays) {
          const {status, reason} = await user.confirm({reason: 'Confirm the payment'});
          assertActive();
          // The confirm sheet is still there.
          if (status === 'cancelled') return setSend({phase: 'idle'});
          if (status !== 'confirmed') {
            const {NOT_CONFIRMED} = require('../transfer/words');
            throw Object.assign(new Error(NOT_CONFIRMED[reason] ?? NOT_CONFIRMED.error), {plain: true});
          }
        }
        await run.answer(p, {
          args: fixed && fixed.pos === p ? fixed.args : argsOf(p),
          identityKey,
          sessionScope,
          assertActive,
          assertInTime: assertTimes,
          resumed: run.usesKept(p),
        });
      }
      again = false;
      const next = run.next();
      if (next != null) {
        assertActive();
        setConfirm(null);
        setSend({phase: 'idle'});
        // The other steps get every check and lookup again before their page shows.
        // (An unfinished transaction held back all of them, also when a try in between failed.)
        if (recovers || !check.checked || steps[next].type.loadsInTurn) lookAgain();
        setPos(recovers || !check.checked ? null : next);
        return;
      }
      delivering = true;
      // The checks of the steps wait for a transaction with an open result, and an ended request has none: now, before
      // a reply leaves.
      if (!check.checked) {
        for (const s of steps) {
          if (s.type.check) await withTimeLimit(Promise.resolve(s.type.check({request, detail: s.detail, index: s.index})));
          assertActive();
        }
      }
      const delivered = await run.deliver({request, identity, views: check.views, sessionScope, assertActive, deadline: sendDeadlineFromNow()});
      // Kept also when the sheet is gone by now: the answer is out.
      const values = run.values();
      const lines = steps.map((s, p) => s.type.activityLine?.({...argsOf(p), value: values[p], delivered}) ?? null).filter(Boolean);
      rememberAnswered(hex, {requester: requesterName, line: lines.length > 1 ? `You finished ${lines.length} steps` : lines[0] ?? null, repeats, tx: run.transactions()}, owner);
      if (!mounted.current) return;
      if (single?.noResult) return navigation.goBack();
      setConfirm(null);
      setSend({phase: 'done', delivered, values});
    } catch (e) {
      if (e?.code === 'ALREADY_ANSWERED') markAnswered(hex, owner, false, run.transactions());
      if (!mounted.current) return;
      // The confirm sheet closes, so the page shows the error.
      setConfirm(null);
      if (e?.code === 'ALREADY_ANSWERED') return setSend({phase: 'idle', problem: answeredProblem(hex)});
      if (e?.code === 'SESSION_CHANGED') return setSend({phase: 'idle', error: run.hasSent() ? 'The profile changed. The answer was not sent.' : 'The profile changed. Nothing was sent.'});
      // Nothing went out, so this step is reviewed again: its page needs its lookups and a new approval.
      const reviewAgain = e?.reload || (again && e?.code === 'NOT_SENT');
      if ((again || delivering) && !reviewAgain && run.hasSent() && !run.isUnknown() && !run.unfinished() && !['answered', 'stale'].includes(e?.problem?.kind)) return setSend({phase: 'idle', problem: notDelivered(e, true)});
      if (e?.problem) return setSend({phase: 'idle', problem: e.problem});
      if (delivering) return setSend({phase: 'idle', problem: notDelivered(e, run.hasSent())});
      const known = problemOf(e);
      if (known.kind === 'expired') return setSend({phase: 'idle', problem: run.hasSent() ? notDelivered(e, true) : known});
      setSend({phase: 'idle', error: e?.plain ? e.message : isNetworkFailure(e) ? PROBLEM.offline.text : 'This did not work. Nothing was sent. Try again.'});
      // What the page showed is not true any more: it looks everything up again, under this message.
      if (reviewAgain) {
        if (again) setPos(null);
        lookAgain();
      }
    } finally {
      underWay.delete(mine);
      busy.current = false;
    }
  };

  // Steps done in an earlier look at this request come first, by themselves.
  // First a transaction with an open result, then what only the wallet needs (a claim), then the answers: these can
  // fail now, and must not hold back the others.
  const rank = p => (run.isOpen(p) ? 0 : steps[p].type.noReply ? 1 : 2);
  const doneBefore = () => steps.map((s, p) => p).filter(p => run.usesKept(p) && !run.answered(p)).sort((a, b) => rank(a) - rank(b) || a - b);
  // After the end of the sign-in: only the steps with no reply, for example a claim that the wallet must show.
  const toFinish = () => doneBefore().filter(p => !over || steps[p].type.noReply);
  const toFinishRef = useRef(toFinish);
  toFinishRef.current = toFinish;
  // Everything went out in an earlier look and nobody waits for a reply: the result shows at once.
  // The same for the steps that went out before the request ended (`late`); the check then runs again.
  const finish = (allDone && noReply) || (!!check.late && !loading && !problem && send.phase === 'idle' && toFinish().length > 0);
  const goRef = useRef(go);
  goRef.current = go;
  useEffect(() => {
    if (finish) goRef.current(check.late ? toFinishRef.current() : steps.map((s, p) => p));
  }, [finish, steps, check.late]);

  // From the page of step p on: this step and the ones after it that need no page of their own.
  const withInline = p => {
    const list = [p];
    while (list[list.length - 1] + 1 < steps.length && steps[list[list.length - 1] + 1].type.inline) list.push(list[list.length - 1] + 1);
    return list;
  };
  const leadingInline = () => (steps[0]?.type.inline ? withInline(0) : []);

  const tapStep = p => {
    if (busy.current) return;
    if (flow) {
      holdPlace();
      return flow.tap();
    }
    const args = argsOf(p);
    const words = steps[p].type.confirm?.(args) ?? null;
    if (words) return setConfirm({pos: p, args, ...words});
    go(withInline(p), {pos: p, args});
  };
  const tapOverview = () => {
    const list = resume ? doneBefore() : leadingInline();
    if (list.length) return go(list);
    setPos(run.next());
  };
  // Try again: the checks and lookups; after the steps are done, only the reply.
  const retry = () => {
    if (ready && flow) return flow.retry();
    // Without the views of a finished check nothing can answer: then the checks run again.
    if (ready && problem.kind === 'undelivered') return go(steps.map((s, p) => p), null, problem);
    if (problem.kind === 'unfinished') return go(doneBefore(), null, problem);
    if (problem.kind === 'stale') {
      renewRun.current = true;
      setPos(null);
    }
    setSend({phase: 'idle'});
    lookAgain();
  };

  // Leaving (X, Back, a swipe down): an open request stays on Home until it is answered, dismissed
  // or can never be answered. Decided once, when the user leaves. While an answer is on its way
  // nothing changes here: its end does it.
  const leave = () => {
    if (leaving.current || busy.current) return;
    leaving.current = true;
    if (send.phase === 'done' || secret) return;
    if (problem?.final) closeRequest(hex);
    else dropUnnamedRequest(hex);
  };
  const flowRef = useRef(flow);
  flowRef.current = flow;
  const leaveRef = useRef(leave);
  leaveRef.current = leave;
  useEffect(
    () =>
      navigation.addListener?.('beforeRemove', () => {
        if (!flowRef.current?.working) flowRef.current?.leave();
        leaveRef.current();
      }),
    [navigation],
  );
  useEffect(() => () => leaveRef.current(), []);
  // While an answer is on its way: no swipe down (iOS) and no Back (Android).
  useEffect(() => {
    if (NATIVE_SHEET) navigation.setOptions?.({gestureEnabled: !working});
    if (NATIVE_SHEET || !working) return undefined;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => true);
    return () => sub.remove();
  }, [navigation, working]);

  // While an answer runs its page stays: the page can hold what the answer needs (types/backup.js).
  const open = (name, nav) => !busy.current && PAGES.open(name, nav, setView);
  const toRequester = nav => (working ? undefined : () => open('requester', nav));
  const back = nav => PAGES.back(nav, setView);

  const testnet = request?.isTestnet?.() === true;
  const needed = useMemo(() => {
    const constrained = linkType ? linkType.constraintsOf?.(request) : request;
    return [...neededIds(constrained), ...steps.flatMap((s, p) => (check.views && s.type.needs?.(check.views[p])) || [])];
  }, [request, linkType, steps, check.views]);
  const network = NETWORK_SYSTEM[testnet ? 'testnet' : 'mainnet'];
  const nameOf = useIdentityNamesOn(ready ? needed.map(n => ({iAddress: n.iAddress, systemId: network})) : []);
  const neededRows = needed.map((n, i) => ({label: `${n.label}${needed.slice(0, i).some(o => o.label === n.label) ? ` (${i + 1})` : ''}`, value: nameOf(n.iAddress, network)}));

  const styles = useStyles();
  const title = flow?.title ?? (shownPos == null ? 'Request' : steps[shownPos].type.title);
  // A step that went out in an earlier look has nothing to show: its facts were not looked up again.
  const hollow = !problem && !loading && !asksNewId && shownPos != null && !!steps[shownPos].type.load && loadedOf(shownPos) == null;
  // An ended request only finishes what went out before: nothing to read or press until its result.
  const finishing = !!check.late && !problem && !loading && send.phase !== 'done';
  const okay = ready && !problem && !loading && !hollow && !finishing;

  const pill = (onPress, testID) =>
    check.requester ? (
      <RequesterPill name={requesterName} signature={check.requester.signature} onPress={onPress} testID={testID} />
    ) : null;

  // What the user must still know after the steps that are done.
  const afterwords = values => steps.map((s, p) => (values[p] == null ? null : s.type.afterword?.({value: values[p]}) ?? null)).filter(Boolean);

  // On each page after such a step, also a page with a problem: the user can stop there.
  const doneNotes = combined && run ? afterwords(run.values()) : [];
  const partly = run?.partly() ?? [];
  const doneNotice = (
    <>
      {doneNotes.length ? <Notice testID="request-afterword" text={doneNotes.join(' ')} /> : null}
      {privateStep.phase === 'added' && !flow && !problem?.needsPrivate ? <StepNotices step={privateStep} /> : null}
      {partly.length && !problem ? <TxList list={partly} testID="request-partly" /> : null}
    </>
  );

  // The transactions of this request, on the result and on every page that stops it.
  const sent = run?.transactions().length ? run.transactions() : (problem?.transactions ?? []);
  const sentList = sent.length ? <TxList list={sent} /> : null;

  const mainContent = nav => {
    // The step takes the place of the page that says what is missing.
    if (problem?.needsPrivate && privateStep.phase !== 'nothing') {
      const refused = privateStep.phase === 'refused';
      const waits = privateStep.phase === 'waiting';
      return (
        <>
          {pill(toRequester(nav))}
          {waits ? <Heading title="Adding your private address" /> : privateStep.phase === 'checking' ? null : <ProblemState title={refused ? privateStep.title : problem.title} text={refused ? privateStep.text : problem.text} />}
          {refused || (privateStep.phase === 'offer' && !privateStep.error) ? null : <StepNotices step={privateStep} />}
          {doneNotice}
        </>
      );
    }
    if (problem) {
      return (
        <>
          {problem.kind === 'untrusted' ? <RequesterPill name={UNKNOWN_REQUESTER} signature="invalid" /> : pill(ready ? toRequester(nav) : undefined)}
          <ProblemState title={problem.title} text={problem.text} />
          {doneNotice}
          {sentList}
          {problem.kind === 'noId' && neededRows.length ? <FactsCard rows={neededRows} testID="request-needed-ids" /> : null}
        </>
      );
    }
    if (loading || hollow || finishing) {
      return (
        <>
          {ready ? pill(toRequester(nav)) : null}
          {loading || finishing ? <LoadingState /> : null}
        </>
      );
    }
    if (asksNewId) {
      return (
        <>
          {pill(toRequester(nav))}
          {newIdForm.page(identity && !offer.only ? <IdRow identity={{name: 'A new ID', spoken: 'a new ID'}} verb="Sign in with" onPress={working ? undefined : () => open('ids', nav)} /> : null)}
        </>
      );
    }
    const fixedId = !!keptKey || steps.some((s, p) => run?.answered(p));
    const idRow =
      identity && (shownPos == null || signs(steps[shownPos])) ? (
        <IdRow identity={identity} verb={(single ?? steps[shownPos ?? 0].type).idVerb} onPress={(ids.length > 1 || canOffer) && !fixedId && !working ? () => open('ids', nav) : undefined} />
      ) : null;
    const unchecked = answering.unchecked.length && !fixedId ? (
      <Notice
        testID="request-ids-unchecked"
        text="Valu Wallet could not check all your IDs. Check your connection and try again."
        action={{label: 'Try again', onPress: () => setAttempt(a => a + 1), testID: 'request-ids-retry'}}
      />
    ) : null;
    if (shownPos == null) {
      return (
        <>
          {pill(toRequester(nav))}
          <Heading title={`Request: ${steps.length} steps`} />
          {doneNotice}
          {idRow}
          {unchecked}
          <RowsCard testID="request-steps">
            {steps.map((s, p) => {
              const row = s.type.step(argsOf(p));
              return <InfoRow key={`step-${p}`} {...row} label={`${p + 1}. ${row.label}`} word={run.wasDone(p) ? 'Done' : row.word} testID={`request-step-${p}`} />;
            })}
          </RowsCard>
        </>
      );
    }
    const args = {...argsOf(shownPos), openDetail: param => openDetail(param, nav)};
    const {type} = steps[shownPos];
    return (
      <>
        {pill(toRequester(nav))}
        <Heading title={`Request: ${type.topic(args)}`} body={type.summary?.(args)} />
        {doneNotice}
        {idRow}
        {unchecked}
        <type.Page {...args} />
      </>
    );
  };
  const openDetail = (param, nav) => {
    if (busy.current) return;
    setDetailParam(param);
    open('detail', nav);
  };

  // The one blue button at the bottom, or the buttons of a page with a problem.
  const buttonOf = nav => {
    // Under the result sheet of a flow the page has nothing left to press.
    if (!okay || flow?.done) return null;
    if (asksNewId) return newIdForm.button;
    // The page shows for a moment while one small sheet makes room for the next: nothing to press from the tap on the
    // confirm sheet to the result.
    const covered = (working && !!confirm) || send.phase === 'done';
    if (shownPos == null) {
      const list = leadingInline();
      const last = list.length === steps.length;
      const first = list.length && !resume ? steps[0].type.button(argsOf(0)) : null;
      const word = typeof first === 'string' ? first : first?.label;
      return {label: word ? (last ? word : `${word} and continue`) : 'Continue', disabled: first?.disabled || covered, onPress: tapOverview, testID: 'request-confirm', loading: working && !confirm};
    }
    const b = steps[shownPos].type.button(argsOf(shownPos));
    const words = typeof b === 'string' ? {label: b} : b;
    return {
      label: words.label,
      disabled: words.disabled || covered,
      onPress: words.onPress ?? (words.opens !== undefined ? () => openDetail(words.opens, nav) : () => tapStep(shownPos)),
      testID: 'request-confirm',
      loading: (working && !confirm) || !!words.loading,
    };
  };
  const footer = problem?.needsPrivate && privateStep.phase !== 'nothing' ? (
    <>
      {privateStep.phase === 'refused' ? null : <SheetButton label={privateStep.label} onPress={privateStep.tap} disabled={!privateStep.busy && (privateStep.phase !== 'offer' || !!privateStep.error)} loading={privateStep.busy && !privateStep.asking} testID="private-add" />}
      <SheetButton second={privateStep.phase !== 'refused'} alone={privateStep.phase === 'refused'} label="Close" onPress={close} disabled={working} testID="request-close-problem" />
    </>
  ) : problem ? (
    <>
      {problem.retry ? <SheetButton label="Try again" onPress={retry} loading={working} testID="request-retry" /> : null}
      <SheetButton second={!!problem.retry} alone={!problem.retry} label="Close" onPress={close} disabled={working} testID="request-close-problem" />
    </>
  ) : okay && asksNewId && !newIdForm.button ? (
    <SheetButton alone label="Close" onPress={close} testID="new-id-close" />
  ) : null;

  const result = () => {
    const {delivered, values} = send;
    if (combined) {
      // What each step did, in the words of its type, and what was left out: never only "done".
      const each = steps.map((s, p) => ({...argsOf(p), value: values[p], delivered}));
      const left = steps.map((s, p) => s.type.leftOut?.(each[p]) ?? null).filter(Boolean);
      const lines = steps.map((s, p) => (s.type.doneLine ?? s.type.activityLine)?.(each[p]) ?? null).filter(Boolean);
      const end = delivered === 'none' ? 'This request gives no address for the answer, so the signed answer was not sent.' : `${delivered === 'redirect' ? `Finish on ${destination.host}. ` : ''}${check.requester?.signature === 'valid' ? 'The request was from:' : ''}`;
      return {
        title: left[0]?.title ?? 'All steps done',
        body: [...left.map(l => l.text), ...lines.map(l => `${l}.`), ...afterwords(values), end].filter(Boolean).join(' '),
      };
    }
    return (
      single.result?.({...argsOf(0), value: values[0], delivered}) ??
      (delivered === 'none' ? {title: 'Answer signed', body: NOTHING_SENT} : {title: 'Done', body: 'Your answer went to:'})
    );
  };
  const done = newIdForm.done ?? (send.phase === 'done' ? result() : flow?.done ?? null);

  // The confirm step and the result: small in-app sheets over this one.
  const sheets = (
    <React.Fragment key="sheets">
      {privateStep.sheet}
      <Sheet
        visible={!!confirm && !user.open}
        onClose={() => !busy.current && setConfirm(null)}
        swipe={!working}
        // Android: drawn by the app, so no drag hides it while the action runs.
        holdsAction
        facts
        icon={<Icon name={confirm?.warning ? 'shieldAlertYellow' : 'send48'} />}
        title={confirm?.title ?? ''}
        body={confirm?.body}
        testID="request-confirm-sheet"
        buttons={[
          {label: confirm?.button ?? 'Continue', variant: 'accent', icon: confirmWith && steps[confirm?.pos]?.type.pays ? <LineIcon name={confirmWith} size={22} color="textOnAccent" /> : null, onPress: () => go(withInline(confirm.pos), confirm), loading: working, testID: 'request-confirm-send'},
          {label: 'Cancel', onPress: () => !busy.current && setConfirm(null), disabled: working, testID: 'request-confirm-cancel'},
        ]}>
        {pill(undefined, 'request-confirm-requester')}
        <FactsCard rows={confirm?.facts} testID="request-confirm-facts" />
        {confirm?.note ? <Text style={[textType.body, styles.muted]}>{confirm.note}</Text> : null}
      </Sheet>
      {user.element}
      <Sheet
        visible={!!done}
        onClose={done?.onClose ?? close}
        swipe={!working}
        holdsAction
        icon={<Icon name={done?.icon ?? 'personCheck48'} />}
        title={done?.title ?? ''}
        body={done?.body}
        testID="request-done"
        buttons={done?.buttons ?? [{label: 'Done', onPress: close, testID: 'request-done-button'}]}>
        {send.delivered === 'none' ? null : pill(undefined, 'request-done-requester')}
        {done && send.phase === 'done' ? sentList : null}
      </Sheet>
    </React.Fragment>
  );

  const pickId = (key, nav) => {
    // The ID that an answer on its way uses stays.
    if (busy.current) return;
    setPickedKey(key);
    back(nav);
  };
  const appID = (() => {
    try {
      return request?.hasAppOrDelegatorID?.() ? request.appOrDelegatorID.toIAddress() : null;
    } catch (e) {
      return null;
    }
  })();
  const pageContent = (name, nav) => {
    if (name === 'requester' && check.requester) {
      return (
        <RequesterPage
          name={requesterName}
          signature={check.requester.signature}
          signer={check.requester.signer}
          destination={noReply ? null : destination}
          extra={appID && appID !== check.requester.signer?.identityID ? [{label: 'For the app', value: check.requester.app?.name ?? appID, ...(check.requester.app ? {sub: appID} : null)}] : []}
        />
      );
    }
    if (name === 'ids' && okay) {
      const {way} = newIdForm;
      return (
        <>
          <View accessibilityRole="radiogroup" style={styles.choices} testID="request-ids">
            {ids.map(i => (
              <Choice key={idKey(i)} label={i.name} detail={i.chainId} selected={idKey(i) === shownKey && !asksNewId} onPress={() => pickId(idKey(i), nav)} testID={`request-id-${i.chainId}-${i.iAddress}`} />
            ))}
            {canOffer && !way ? <Choice label="Request a new ID" detail={`${requesterName} makes it for you`} selected={asksNewId} onPress={() => pickId(NEW_ID, nav)} testID="request-id-new" /> : null}
          </View>
          {way ? <Text style={[textType.body, styles.muted]}>{`${way.fqn} is on its way. Home shows when it is ready.`}</Text> : null}
          {ids.length < linked.ids.length ? <Text style={[textType.body, styles.muted]}>Your other IDs may not answer this request.</Text> : null}
        </>
      );
    }
    const type = shownPos == null ? null : steps[shownPos].type;
    if (name === 'detail' && okay && type?.DetailPage) return <type.DetailPage {...argsOf(shownPos)} param={detailParam} back={() => back(nav)} />;
    return null;
  };

  // A page one level down needs what it shows; else the first page is back.
  const pageHolds = view === 'main' || (view === 'requester' ? !!check.requester : okay);
  const shownView = pageHolds ? view : 'main';
  useEffect(() => {
    if (shownView !== view) setView(shownView);
  }, [shownView, view]);

  const sendError = asksNewId ? newIdForm.error : send.error ?? flow?.error;
  const error = okay && sendError ? <SheetError>{sendError}</SheetError> : null;
  const page = (name, nav) => {
    const withSheets = !PAGES.stacked || name === 'main';
    // Each page one level down has its own scroll position: the next item starts at its top.
    const pageKey = PAGES.stacked ? undefined : name === 'detail' ? `detail ${shownPos} ${JSON.stringify(detailParam)}` : name;
    const children = [<React.Fragment key="page">{name === 'main' ? mainContent(nav) : pageContent(name, nav)}</React.Fragment>, withSheets ? sheets : null];
    if (name === 'main') {
      return (
        <SheetScreen title={title} onClose={close} page={pageKey} footer={footer} confirm={buttonOf(nav)} confirmAtBottom notice={error} fields testID="request-sheet">
          {children}
        </SheetScreen>
      );
    }
    const names = {requester: 'Requester', ids: 'Choose an ID', detail: (shownPos == null ? null : steps[shownPos].type.detailTitle?.(detailParam)) ?? title};
    return (
      <SheetScreen title={names[name]} onClose={close} onBack={() => back(nav)} page={pageKey} fields testID="request-sheet">
        {children}
      </SheetScreen>
    );
  };
  return <PAGES.Pages view={shownView} render={page} />;
}

const useStyles = themedStyles(colors => ({
  muted: {color: colors.textSecondary},
  choices: {gap: 12},
}));
