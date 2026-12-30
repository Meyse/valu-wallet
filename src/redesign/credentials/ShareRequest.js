// Share Pass & Credentials (Figma "Screens V3" 2078:31607, 2078:31784, 2078:32133; the proposal
// Max approved on 2026-12-15; the Figma "Share Request" layout, Max 2026-12-17): who asks (a pill
// with the tile, the name and a lock), "Request: <what>", the ID that answers (photo, profile name,
// the ID, profile icon), the credential to send, one row per field that leaves (round icon, the
// label, the value, "Required"), one Continue at the bottom, a confirm sheet, and the result.
// Supported: what shareResponse.js says (one credential, whole or only the asked fields). Before Send
// the sheet shows every field that leaves the wallet (from the same function that builds the
// response): the personal fields on the first page, every field on "All fields" one level down
// (shareFields.js). The confirm sheet says who gets it, the answering ID and what happens next.
// Two pages one level down, inside the same sheet (never a sheet on a sheet): "All fields" and
// "Requester". iOS 26 and later: a native stack inside the sheet (the system bar, its back button,
// the slide and the edge swipe). Android and iOS 15.1 to 18: the content of the sheet changes in
// place, the close button becomes a back button, and Android Back returns to the first page.
import React, {useContext, useEffect, useMemo, useRef, useState} from 'react';
import {ReactReduxContext} from 'react-redux';
import {ActivityIndicator, StyleSheet, View} from 'react-native';
import {Text} from '../components/Text';
import Sheet from '../components/Sheet';
import {NATIVE_SHEET} from '../components/nativeSheet';
import Icon from '../components/Icon';
import ValuButton from '../components/ValuButton';
import {radius, type} from '../theme/tokens';
import {themedStyles, useColors} from '../theme/theme';
import SheetScreen, {SheetButton} from './SheetScreen';
import {idKey, parentOfIdentity, resolveIdentityName, systemOfChain} from '../requests/identity';
import {createSheetPages} from '../requests/pages';
import {useHoldSheet} from '../requests/oneSheet';
import {hasSignIn} from '../requests/requestFacts';
import {Choice, IdRow, RequesterPage, RequesterPill} from '../requests/parts';
import {askLine, fieldsWord, firstPageFields, groupSentFields, keyDataNote, nextStepLine, orderAskedFields, requestTopic, sharedWithLine} from './shareFields';
import {assertRequestTimesValid, CHECK_TIME_LIMIT_MS, closeRequest, isNetworkFailure, keptRequestsSettled, markAnswered, parseRequestHex, rememberRequest, rememberShare, requestAnswered, validateIncomingRequest, withTimeLimit} from './credentialRequests';
import {
  answeringIdentities,
  anyItemMatchesSearch,
  assertResponseDestination,
  buildShareResponse,
  criterionSentence,
  deliverShareResponse,
  describeAsk,
  describeDestination,
  issuerSignsStoredItem,
  itemsAnsweringAsk,
  recipientNamesToResolve,
  sendDeadlineFromNow,
  shareableBy,
  shareCandidates,
  sentLeavesCarrySalts,
  sentLeavesKeyData,
  sharedFields,
  userDataDetailOf,
} from './shareResponse';
import {isExpired, leafValueKind} from './credentialFormat';
import {NETWORK_SYSTEM} from './credentialOffer';
import {useIdentityNamesOn} from './identityNames';
import {verifyIssuerSignature} from './issuerSignature';
import {AlsoConfirms, CredentialRows, FieldGroups, FirstFields, plainCriterion} from './shareParts';
import {useLinkedIdentities} from './useLinkedIdentities';
import {useStoredCredentials} from './useStoredCredentials';

// The requested issuer's name is looked up on the request's network.
const MAINNET_SYSTEM = NETWORK_SYSTEM.mainnet;
const TESTNET_SYSTEM = NETWORK_SYSTEM.testnet;

// The pages of the sheet (requests/pages.js): the first page, every field, who asks.
const PAGES = createSheetPages('ShareRequest', {main: null, fields: 'All fields', requester: 'Requester'});

// The refusal as the user reads it: the request validator's internal wording for a request type the
// wallet does not answer becomes plain words. Other reasons show as they are.
const UNSUPPORTED_REQUEST = /user data requests (are supported|must specify)/i;
export const plainRefusal = reason =>
  typeof reason === 'string' && UNSUPPORTED_REQUEST.test(reason)
    ? {title: 'Request not supported', text: 'Valu Wallet cannot answer this type of request.'}
    : {title: null, text: reason};

// A share request this wallet answered already (the words of the 409 reply, shareResponse.js).
const ANSWERED = 'This request was already answered.';
// An empty list of IDs says nothing when it could not be read.
const IDS_UNREAD = 'Valu Wallet could not read the IDs of this profile. Try again.';

export default function ShareRequest({navigation, route}) {
  const colors = useColors('sheet');
  const styles = useStyles('sheet');
  // Bound to the request this sheet opened with: a later request never changes an open review, and
  // Send acts only on the request that was checked and shown.
  const [hex] = useState(() => route.params?.requestHex);
  // The profile this sheet opened under: a result that ends after a switch is not kept for another.
  const reduxStore = useContext(ReactReduxContext)?.store;
  const [owner] = useState(() => reduxStore?.getState?.()?.authentication?.activeAccount?.accountHash ?? null);
  const request = useMemo(() => {
    try {
      return parseRequestHex(hex);
    } catch (e) {
      return null;
    }
  }, [hex]);
  const detail = request ? userDataDetailOf(request) : null;
  const ask = useMemo(() => (detail ? describeAsk(detail) : null), [detail]);
  const linked = useLinkedIdentities();
  const stored = useStoredCredentials();
  const [check, setCheck] = useState({phase: 'checking'});
  const [checkAttempt, setCheckAttempt] = useState(0);
  // The chosen ID record by idKey (chain and i-address): one ID can be linked on two chains.
  const [identityKey, setIdentityKey] = useState(null);
  const [chosenId, setChosenId] = useState(null);
  const [confirm, setConfirm] = useState(false);
  // The page of the sheet (Android, iOS 15.1 to 18): 'main', 'fields' (All fields), 'requester'.
  const [view, setView] = useState('main');
  const [send, setSend] = useState({phase: 'idle'});
  const [answering, setAnswering] = useState({loaded: false, ids: [], unchecked: [], error: null});
  const [names, setNames] = useState({loaded: false, map: null, failed: false});
  // checkAttempt counts the attempts of all three checks (the request signature, the ID parents, the
  // recipient names): any Try again runs all of them again.
  // One time limit per attempt, set when the attempt starts: a lookup that starts later gets only
  // the time that is left.
  const deadlineRef = useRef(0);
  const userPicked = useRef(false);
  // Set when the user leaves the sheet: a check that ends later does not put the request on Home.
  const leavingRef = useRef(false);
  const mounted = useRef(true);
  useEffect(() => () => (mounted.current = false), []);

  useEffect(() => {
    let alive = true;
    deadlineRef.current = Date.now() + CHECK_TIME_LIMIT_MS;
    (async () => {
      if (!request || !detail) return alive && setCheck({phase: 'refused', reason: 'This request is not valid.'});
      setCheck({phase: 'checking'});
      try {
        const requester = await withTimeLimit(
          (async () => {
            await validateIncomingRequest(request);
            // A POST address the wallet cannot send to: refused now, not after the user signs.
            assertResponseDestination(request);
            const {getSignedRequestDisplayProps} = require('../../utils/deeplink/handlers/requestDisplayUtils');
            const props = await getSignedRequestDisplayProps(request);
            // The Requester page shows only what the wallet knows of the signer.
            const signer = {identityID: props.signerIdentityID, systemID: props.signerSystemID, systemName: props.signerSystemName, sigtime: props.sigtime};
            return {name: props.signerFqn || props.signerIdentityID || 'The requester', signer};
          })(),
        );
        if (!alive) return;
        // Answered from this wallet already (this session, or kept for the profile, once its kept
        // copy is read): no second Send.
        await keptRequestsSettled();
        if (!alive) return;
        if (requestAnswered(hex)) return setCheck({phase: 'refused', reason: ANSWERED});
        if (!leavingRef.current) rememberRequest(hex, {kind: 'share', title: requester.name, body: `Asks for ${ask.labels.join(', ')}`}, owner);
        setCheck({phase: 'ready', requester: requester.name, signer: requester.signer});
      } catch (e) {
        if (!alive) return;
        if (isNetworkFailure(e)) {
          setCheck({
            phase: 'refused',
            retry: true,
            reason: e?.code === 'TIMEOUT' ? 'The check did not finish within 20 seconds. Check your connection and try again.' : 'Valu Wallet could not reach the network. Check your connection and try again.',
          });
        } else setCheck({phase: 'refused', reason: e?.message || 'This request is not valid.'});
      }
    })();
    return () => {
      alive = false;
    };
  }, [request, detail, ask, hex, checkAttempt, owner]);

  const storeData = useMemo(() => Object.fromEntries(stored.items.map(i => [i.id, i.entry])), [stored.items]);
  // Recipients written as friendly names, resolved before they are compared: only after the request
  // passed its checks, and only of the items that answer it (no lookup tells the network what else
  // the wallet holds).
  const ready = check.phase === 'ready';
  // The answering IDs: the linked IDs the request's recipient constraints allow. The parent lookups
  // run only after the request passed its checks (they show the network the wallet's IDs).
  useEffect(() => {
    if (!linked.loaded || !request || !ready) return undefined;
    let alive = true;
    setAnswering(a => ({...a, loaded: false}));
    // The time limit covers the parent lookups: an ID whose lookup has not finished in time counts
    // as not checked (the sheet offers Try again).
    const deadline = deadlineRef.current;
    const parentInTime = (systemID, iAddress) => withTimeLimit(parentOfIdentity(systemID, iAddress), Math.max(0, deadline - Date.now()));
    answeringIdentities({request, ids: linked.ids, systemOf: systemOfChain, parentOf: parentInTime}).then(
      ({ids: list, unchecked}) => alive && setAnswering({loaded: true, ids: list, unchecked, error: null}),
      () => alive && setAnswering({loaded: true, ids: [], unchecked: [], error: 'This request limits the answering ID in a way Valu Wallet does not support.'}),
    );
    return () => {
      alive = false;
    };
    // No checkAttempt: Try again runs the request check, and its new `ready` runs this again.
  }, [linked, request, ready]);

  useEffect(() => {
    if (!stored.loaded || !ready || !detail) return undefined;
    let alive = true;
    const toResolve = recipientNamesToResolve(itemsAnsweringAsk({detail, storeData, items: stored.items}));
    if (!toResolve.length) {
      setNames({loaded: true, map: null, failed: false});
      return undefined;
    }
    setNames(n => ({...n, loaded: false}));
    (async () => {
      const map = Object.create(null);
      let failed = false;
      // The time limit covers all the name lookups: a name not resolved in time counts as failed
      // (the sheet offers Try again).
      const deadline = deadlineRef.current;
      for (const {name, systemID, key} of toResolve) {
        try {
          map[key] = await withTimeLimit(resolveIdentityName(systemID, name), Math.max(0, deadline - Date.now()));
        } catch (e) {
          failed = true;
        }
      }
      if (alive) setNames({loaded: true, map, failed});
    })();
    return () => {
      alive = false;
    };
    // No checkAttempt: Try again runs the request check, and its new `ready` runs this again.
  }, [stored.loaded, stored.items, storeData, detail, ready]);

  const ids = answering.ids;
  // The matching items of each answering ID.
  const matchesByID = useMemo(() => {
    const out = new Map();
    if (!detail || !stored.loaded || !names.loaded) return out;
    for (const i of ids) {
      out.set(i.iAddress, shareCandidates({detail, storeData, items: stored.items, identityID: i.iAddress, names: names.map}));
    }
    return out;
  }, [detail, stored.loaded, stored.items, storeData, ids, names]);
  // Default: the first ID that holds a match, else the first ID. A choice of the user stays while
  // that ID may answer. Worked out in the render, not only in an effect: the frame in which the
  // lookups end already shows the ID and its credential. (Through an effect alone, one painted frame
  // had no credential: the headline "Asks for a credential or pass" and Continue off, then the real
  // ones; QA 2026-12-15, Android at 200 %.)
  // The record, not only the i-address: the signer is the chosen record (its chain).
  const preferredKey = ids.length ? idKey(ids.find(i => (matchesByID.get(i.iAddress) || []).length > 0) ?? ids[0]) : null;
  const shownKey = userPicked.current && ids.some(i => idKey(i) === identityKey) ? identityKey : preferredKey;
  useEffect(() => {
    if (shownKey && shownKey !== identityKey) setIdentityKey(shownKey);
  }, [shownKey, identityKey]);
  const identity = ids.find(i => idKey(i) === shownKey) ?? null;
  const shownID = identity?.iAddress ?? null;
  const candidates = useMemo(() => matchesByID.get(shownID) ?? [], [matchesByID, shownID]);
  const anyMatch = useMemo(() => [...matchesByID.values()].some(list => list.length > 0), [matchesByID]);
  const lookupFailed = answering.unchecked.length > 0 || names.failed;
  // The candidates are known only once the stored items and the recipient names are loaded. While a
  // lookup runs (Try again) the list is empty and nothing shows or can be sent; the user's choice
  // stays, and is dropped only when the loaded candidates no longer hold it.
  const candidatesLoaded = !!detail && stored.loaded && names.loaded;
  useEffect(() => {
    if (candidatesLoaded && !candidates.some(c => c.id === chosenId)) setChosenId(candidates[0]?.id ?? null);
  }, [candidatesLoaded, candidates, chosenId]);
  // The same in the render: the first match until the effect above has stored it.
  const chosen = candidates.find(c => c.id === chosenId) ?? candidates[0] ?? null;
  const sentFields = useMemo(() => {
    try {
      return chosen && detail ? sharedFields(detail, chosen.entry.data) : [];
    } catch (e) {
      return [];
    }
  }, [chosen, detail]);
  // "All fields": the salt row shows only when every field of the answer carries its own salt.
  const saltNote = useMemo(() => !!chosen && !!detail && sentLeavesCarrySalts(detail, chosen.entry.data), [chosen, detail]);
  // And the key data row: only when fields of the answer carry key data from the issuer.
  const keyNote = useMemo(() => (chosen && detail ? keyDataNote(sentLeavesKeyData(detail, chosen.entry.data)) : null), [chosen, detail]);
  const destination = useMemo(() => (request ? describeDestination(request) : null), [request]);
  // A request without a response address: the wallet only signs, nothing is sent.
  const signOnly = destination?.kind === 'none';
  // Issuers and recipients by their on-chain names (the i-address while the lookup runs or fails).
  // Each item's issuer is looked up on that item's own chain; the sent fields on the chosen item's.
  const chosenSystem = chosen?.signatureData?.systemID ?? null;
  const lookupName = useIdentityNamesOn([
    ...candidates.map(c => ({iAddress: c.card.issuer?.iAddress, systemId: c.signatureData?.systemID})),
    ...(ask?.issuerID ? [{iAddress: ask.issuerID, systemId: request?.isTestnet?.() ? TESTNET_SYSTEM : MAINNET_SYSTEM}] : []),
    ...sentFields.filter(f => leafValueKind(f.leafKey) === 'identity').map(f => ({iAddress: f.value, systemId: chosenSystem})),
  ]);
  // The lookup, else a name the wallet checked when it accepted the item, else the i-address.
  const nameOf = (iAddress, systemId, checkedName) => {
    const looked = lookupName(iAddress, systemId);
    if (looked !== iAddress) return looked;
    return checkedName && checkedName !== iAddress ? checkedName : iAddress;
  };
  const kindWord = chosen?.card.kind === 'pass' ? 'pass' : 'credential';
  const partial = !!ask?.partial;
  // The item the user reviews: the chosen one until the confirm sheet opens, then fixed.
  const reviewedRef = useRef(null);
  if (!confirm) reviewedRef.current = chosen ? {id: chosen.id, data: chosen.entry?.data} : null;

  const close = () => navigation.goBack();
  const decline = () => {
    closeRequest(hex);
    close();
  };

  const doSend = async () => {
    if (!chosen || !identity) return;
    // Only the reviewed item, as the store holds it now (read without an error, of the current store
    // text): if it changed or is gone, or the store is being read again, nothing is sent.
    const reviewed = reviewedRef.current;
    const item = stored.loaded && stored.current && !stored.error ? stored.items.find(i => i.id === reviewed?.id) : null;
    if (!item || item.entry?.data !== reviewed.data || chosen.id !== reviewed.id) {
      setConfirm(false);
      setSend({phase: 'idle', error: `This ${kindWord} changed or was removed. Nothing was sent.`});
      return;
    }
    // The request's own time checks again: it can expire while the sheet is open. Refused as a new
    // review would.
    try {
      assertRequestTimesValid(request);
    } catch (e) {
      setConfirm(false);
      setCheck({phase: 'refused', reason: e?.message || 'This request is not valid.'});
      return;
    }
    // Answered meanwhile (another sheet of the same request): nothing is sent twice.
    if (requestAnswered(hex)) {
      setConfirm(false);
      setCheck({phase: 'refused', reason: ANSWERED});
      return;
    }
    // Checked again at Send: the item can expire while the sheet is open, and it goes out only under
    // the ID it was issued to.
    if (!shareableBy(item, identity.iAddress, new Date(), names.map)) {
      setConfirm(false);
      setSend({phase: 'idle', error: `This ${kindWord} has expired or is not for ${identity.name}. Nothing was sent.`});
      return;
    }
    setSend({phase: 'sending'});
    // One deadline for the whole wait after Sign (SEND_TIME_LIMIT_MS): the issuer check below and the
    // delivery share it, so the lock never lasts longer than the limit.
    const deadline = sendDeadlineFromNow();
    const store = require('../../store').default;
    const {captureSessionScope, sessionScopeIsCurrent} = require('../../actions/actions/updates/sessionRequests');
    const sessionScope = captureSessionScope(store.getState());
    const assertActive = () => {
      if (!mounted.current || !sessionScopeIsCurrent(store.getState(), sessionScope)) {
        throw Object.assign(new Error('The profile changed.'), {code: 'SESSION_CHANGED'});
      }
    };
    try {
      const {CoinDirectory} = require('../../utils/CoinData/CoinDirectory');
      const coinObj = CoinDirectory.findCoinObj(identity.chainId);
      if (!coinObj) throw new Error('The network of this ID is not supported.');
      // The issuer signature of the item that goes out, checked now: an item stored by the old
      // screens may never have had it checked. Its own limit (CHECK_TIME_LIMIT_MS, 20 s) ends inside
      // the deadline of the Send; a late result of the check is ignored.
      let signed;
      try {
        signed = await withTimeLimit(issuerSignsStoredItem(item.entry.data, verifyIssuerSignature));
      } catch (e) {
        throw new Error(`Valu Wallet could not check the issuer signature of this ${kindWord}. Check your connection and try again. Nothing was sent.`);
      }
      assertActive();
      if (!signed) throw new Error(`The issuer signature of this ${kindWord} does not verify. Nothing was sent.`);
      const response = buildShareResponse({
        request,
        storedHex: item.entry.data,
        systemID: coinObj.system_id,
        identityID: identity.iAddress,
      });
      // It can expire while the answer is signed: checked up to the moment of the send.
      const assertGood = () => {
        assertActive();
        if (isExpired(item.card, new Date())) throw new Error(`This ${kindWord} has expired. Nothing was sent.`);
      };
      const delivered = await deliverShareResponse({request, response, sessionScope, assertActive: assertGood, deadline});
      if (!mounted.current) return;
      setConfirm(false);
      setSend({phase: 'done', delivered, count: sentFields.length});
      // One change: the Activity row, the answered mark and the end of the open request.
      rememberShare(hex, check.requester, delivered === 'none', item.card?.name, owner);
    } catch (e) {
      if (!mounted.current) return;
      // The confirm sheet closes so the error shows; the request stays open.
      setConfirm(false);
      // The account changed while the sheet stays open: the lock ends too. The check runs before the
      // send starts, so nothing was sent.
      if (e?.code === 'SESSION_CHANGED') return setSend({phase: 'idle', error: 'The profile changed. Nothing was sent.'});
      // The response address has an answer to this request already (HTTP 409): it is answered.
      if (e?.code === 'ALREADY_ANSWERED') {
        markAnswered(hex, owner);
        setSend({phase: 'idle'});
        return setCheck({phase: 'refused', reason: ANSWERED});
      }
      setSend({phase: 'idle', error: e?.message || 'Valu Wallet could not send the response.'});
    }
  };

  const blocked =
    !ready ? check.reason
      : !ask.supported ? 'Valu Wallet cannot answer this type of request.'
      : answering.error ? answering.error
      // A finished check that found no ID to answer with refuses, also when a name lookup failed.
      : answering.loaded && ids.length === 0 && answering.unchecked.length === 0 ? (linked.failed ? IDS_UNREAD : linked.ids.length ? 'No ID in this profile may answer this request.' : 'This profile has no VerusID to answer with.')
      : lookupFailed ? null
      : stored.loaded && names.loaded && !stored.error && !anyMatch
        ? partial && anyItemMatchesSearch({detail, storeData})
          ? 'No credential or pass in this profile has all the fields this request asks for.'
          : partial
          ? 'No credential in this profile matches this request.'
          : 'No credential or pass in this profile answers this request.'
      : null;
  const idsUnread = blocked === IDS_UNREAD;
  // The lookups wait for the request check: a refused request does not wait for them.
  const loading = check.phase === 'checking' || !linked.loaded || !stored.loaded || (ready && (!answering.loaded || !names.loaded));

  // Leaving the sheet (X, Back, the footer) keeps a checked request on Home only while it can be
  // answered. A refused or unanswerable one, one still being checked (also its lookups), or one
  // answered is dropped.
  // Decided at the moment the user leaves: a check that ends during the closing animation changes
  // nothing.
  // Kept only when every check and lookup has finished and either an item matches, or a lookup or
  // the store read could not be done (the user can try again later). Pending lookups: dropped.
  const keepOnHome = send.phase !== 'done' && ready && !loading && (idsUnread || (!blocked && (anyMatch || lookupFailed || stored.error)));
  const leave = () => {
    if (leavingRef.current) return;
    leavingRef.current = true;
    if (!keepOnHome) closeRequest(hex);
  };
  const leaveRef = useRef(leave);
  leaveRef.current = leave;
  // While the response is signed and sent the screen stays (Android: the locked confirm sheet
  // refuses the removal, components/Sheet.js), so a removal request then decides nothing. If the
  // screen still goes (the wallet locks), the unmount below decides. The wait has a time limit
  // (shareResponse.js, SEND_TIME_LIMIT_MS): at the limit the lock ends and the error shows.
  const sending = send.phase === 'sending';
  // Another request takes the place of this sheet only when nothing is lost by it.
  useHoldSheet(loading || (check.phase === 'refused' && !!check.retry) || idsUnread || confirm || send.phase !== 'idle' || !!send.error, {isBusy: () => sending, hex});
  const sendingRef = useRef(sending);
  sendingRef.current = sending;
  useEffect(() => navigation.addListener?.('beforeRemove', () => !sendingRef.current && leaveRef.current()), [navigation]);
  useEffect(() => () => leaveRef.current(), []);
  // iOS: no swipe down while the response is signed and sent; the confirm step blocks X then too.
  useEffect(() => {
    if (NATIVE_SHEET) navigation.setOptions?.({gestureEnabled: !sending});
  }, [navigation, sending]);
  const sendError = send.error ? (
    <Text style={[type.body, styles.error]} accessibilityLiveRegion="polite" testID="share-error">
      {send.error}
    </Text>
  ) : null;

  const itemName = chosen?.card.name ?? null;
  // The heading says what is asked ("Request: Proof of age"), the line under it who asks (Figma
  // "Share Request"; the request data has no title or reason of the requester, so the wallet writes
  // it).
  const headline = `Request: ${requestTopic(ask, itemName)}`;
  const subline = askLine(check.requester, hasSignIn(request));
  const tryAgain = () => {
    if (linked.failed) linked.again();
    setCheckAttempt(a => a + 1);
  };
  // No action before the check and the lookups have finished. The one action of the page is Continue
  // at the bottom (Figma); X, a swipe down and Back leave, and a refusal has its own buttons.
  const footer = loading || !blocked ? null : (
    <>
      {check.retry || idsUnread ? <SheetButton label="Try again" onPress={tryAgain} testID="share-retry" /> : null}
      <SheetButton second alone={!check.retry && !idsUnread} label="Close" onPress={decline} testID="share-close-blocked" />
    </>
  );
  const confirmAction = loading || blocked ? null : {label: 'Continue', onPress: () => setConfirm(true), disabled: !chosen || !identity, testID: 'share-continue'};
  const pickIdentity = key => {
    userPicked.current = true;
    setIdentityKey(key);
  };

  const firstFields = useMemo(() => (chosen && !partial ? orderAskedFields(firstPageFields(sentFields, chosen.card)) : orderAskedFields(sentFields)), [chosen, partial, sentFields]);
  const fieldGroups = useMemo(() => groupSentFields(sentFields, {saltNote, keyNote}), [sentFields, saltNote, keyNote]);

  // A page one level down needs what it shows: the request checked (Requester), an item chosen (All
  // fields). Else the first page shows.
  const pageReady = name => name === 'main' || (ready && (name === 'requester' || !!chosen));
  const shownView = pageReady(view) ? view : 'main';
  useEffect(() => {
    if (shownView !== view) setView(shownView);
  }, [shownView, view]);
  const open = (name, nav) => PAGES.open(name, nav, setView);
  const back = nav => PAGES.back(nav, setView);

  const mainContent = nav => (
    <>
      {ready ? <RequesterPill name={check.requester} onPress={() => open('requester', nav)} testID="share-requester" /> : null}
      {loading ? <ActivityIndicator color={colors.text} /> : null}
      {ready && !blocked && !loading ? (
        <View style={styles.headline}>
          <Text style={[type.titleSmall, styles.text]} accessibilityRole="header" testID="share-headline">
            {headline}
          </Text>
          <Text style={[type.body, styles.muted]} testID="share-summary">
            {subline}
          </Text>
        </View>
      ) : null}
      {ready && !blocked && !loading && ids.length === 1 ? <IdRow identity={ids[0]} verb="Share as" testID="share-as" /> : null}
      {ready && !blocked && ids.length > 1 ? (
        <View style={styles.group}>
          <Text style={[type.label, styles.text]}>Share as</Text>
          {ids.map(i => (
            <Choice
              key={idKey(i)}
              label={i.name}
              detail={!loading && !stored.error && (matchesByID.get(i.iAddress) || []).length === 0 ? 'No matching credential or pass' : null}
              selected={idKey(i) === shownKey}
              onPress={() => pickIdentity(idKey(i))}
              testID={`share-id-${i.chainId}-${i.iAddress}`}
            />
          ))}
        </View>
      ) : null}
      {/* Nothing matches (or the request is refused): what the request searched for and asked. With a
          match, the credential row and the field rows below say it once. */}
      {ready && !chosen && !loading ? (
        <View style={styles.group}>
          {ask.criteria
            .filter(c => c.text != null)
            .map((c, i) => (
              <Text key={`criterion-${i}`} style={[type.caption, styles.muted]} testID="share-criterion">
                {criterionSentence(plainCriterion(c))}
              </Text>
            ))}
          {ask.issuerID ? (
            <Text style={[type.caption, styles.muted]} numberOfLines={1} ellipsizeMode="middle" testID="share-criterion-issuer">
              {`From a credential signed by ${lookupName(ask.issuerID, request?.isTestnet?.() ? TESTNET_SYSTEM : MAINNET_SYSTEM)}`}
            </Text>
          ) : null}
          <View style={styles.rows}>
            {[...new Set(ask.labels)].map((label, index) => (
              <View key={label} style={[styles.row, index > 0 && styles.rowDivider]}>
                <Text style={[type.body, styles.text, styles.flex]}>{label}</Text>
              </View>
            ))}
          </View>
        </View>
      ) : null}
      {ready && !blocked && !loading && lookupFailed ? (
        <View style={styles.notice} testID="share-lookup-failed" accessibilityLiveRegion="polite">
          <Text style={[type.body, styles.text]}>Valu Wallet could not check all your IDs. Check your connection and try again.</Text>
          <ValuButton label="Try again" variant="subtle" onPress={() => setCheckAttempt(a => a + 1)} testID="share-lookup-retry" />
        </View>
      ) : null}
      {ready && !blocked && !loading && stored.error ? (
        <View style={styles.notice} testID="share-store-failed" accessibilityLiveRegion="polite">
          <Text style={[type.body, styles.text]}>Valu Wallet could not read your credentials and passes. Try again.</Text>
          <ValuButton label="Try again" variant="subtle" onPress={stored.retry} testID="share-store-retry" />
        </View>
      ) : null}
      {ready && !blocked && chosen ? (
        <View style={styles.group}>
          <CredentialRows candidates={candidates} chosen={chosen} onPick={setChosenId} nameOf={nameOf} />
          <AlsoConfirms ask={ask} kindWord={kindWord} />
          <FirstFields fields={firstFields} partial={partial} count={sentFields.length} onAll={() => open('fields', nav)} nameOf={nameOf} system={chosenSystem} />
        </View>
      ) : null}
      {blocked && !loading ? (
        <View style={styles.refusal} testID="share-blocked" accessibilityLiveRegion="polite">
          {plainRefusal(blocked).title ? (
            <Text style={[type.titleSmall, styles.text]} accessibilityRole="header">
              {plainRefusal(blocked).title}
            </Text>
          ) : null}
          <Text style={[type.body, styles.refusalText]}>{plainRefusal(blocked).text}</Text>
        </View>
      ) : null}
      {blocked && !loading ? sendError : null}
    </>
  );

  // All fields: every field that leaves the wallet, in groups (shareFields.js).
  const fieldsContent = () => <FieldGroups groups={fieldGroups} nameOf={nameOf} system={chosenSystem} />;

  // Requester: only what the wallet knows from the request. A row with no data is left out.
  const signer = check.signer ?? {};
  let signerID = signer.identityID ?? null;
  if (!signerID) {
    try {
      signerID = request?.signature?.identityID?.toIAddress?.() ?? null;
    } catch (e) {
      signerID = null;
    }
  }
  const requesterContent = () => (
    <RequesterPage name={check.requester} signer={{...signer, identityID: signerID}} destination={destination} testID="share-requester-rows" />
  );

  // The confirm step and the result: small in-app sheets over this one.
  const sheets = (
    <React.Fragment key="sheets">
      <Sheet
        visible={confirm}
        onClose={() => send.phase !== 'sending' && setConfirm(false)}
        swipe={send.phase !== 'sending'}
        // Android: drawn by the app, so no drag hides it while the response is signed and sent.
        holdsAction
        icon={<Icon name="send48" />}
        // Figma "Send selected attributes?": the question, then who gets it. Every field and its value
        // was on the page before; the line under the requester says where the answer goes.
        title={signOnly ? 'Sign response?' : 'Send selected attributes?'}
        // A whole credential says that every field goes (the first page shows at most five of them).
        body={
          signOnly
            ? 'Are you sure you want to sign your selected data for:'
            : partial || !itemName
              ? 'Are you sure you want to send your selected data to:'
              : `Are you sure you want to send all ${fieldsWord(sentFields.length)} of your ${itemName} to:`
        }
        testID="share-confirm"
        buttons={[
          {label: signOnly ? 'Sign' : 'Send', variant: 'accent', onPress: doSend, loading: send.phase === 'sending', testID: 'share-send'},
          {label: 'Cancel', onPress: () => setConfirm(false), disabled: send.phase === 'sending', testID: 'share-cancel'},
        ]}>
        {/* The requester is plain here: a tap would need a sheet on a sheet, and the user has seen who
            asks on the page before. */}
        <RequesterPill name={check.requester ?? ''} testID="share-destination" />
        <Text style={[type.body, styles.muted]} testID="share-next-step">
          {nextStepLine(destination)}
        </Text>
      </Sheet>
      <Sheet
        visible={send.phase === 'done'}
        onClose={close}
        // The result of the action: drawn like the confirm sheet before it (Android).
        holdsAction
        icon={<Icon name="personBadgeCheck" />}
        title={
          send.delivered === 'none'
            ? 'Response signed'
            : send.delivered === 'redirect'
              ? `${itemName ?? (kindWord === 'pass' ? 'Pass' : 'Credential')} opened in the browser`
              : 'Attributes shared'
        }
        body={
          send.delivered === 'none'
            ? 'The response is signed, but this request gives no address to send it to.'
            : send.delivered === 'redirect'
              ? `Finish on ${destination?.host ?? 'the requester'}.`
              : sharedWithLine(send.count ?? sentFields.length)
        }
        testID="share-done"
        buttons={[{label: 'Done', onPress: close, testID: 'share-done-button'}]}>
        {send.delivered === 'post' ? <RequesterPill name={check.requester ?? ''} testID="share-done-requester" /> : null}
      </Sheet>
    </React.Fragment>
  );

  // One page of the sheet. withSheets: the page that holds the confirm and result sheets (the first
  // page; with a content swap every page, so they keep their state).
  const page = (name, nav, withSheets) => {
    const children = [
      <React.Fragment key="page">{name === 'fields' ? fieldsContent() : name === 'requester' ? requesterContent() : mainContent(nav)}</React.Fragment>,
      withSheets ? sheets : null,
    ];
    if (name === 'main') {
      return (
        <SheetScreen title="Share Request" onClose={close} page={PAGES.stacked ? undefined : 'main'} footer={footer} confirm={confirmAction} confirmAtBottom notice={loading || blocked ? null : sendError} testID="share-request">
          {children}
        </SheetScreen>
      );
    }
    return (
      <SheetScreen title={name === 'fields' ? 'All fields' : 'Requester'} onClose={close} onBack={() => back(nav)} page={PAGES.stacked ? undefined : name} testID="share-request">
        {children}
      </SheetScreen>
    );
  };

  // iOS 26 and later: a real push inside the sheet. The sheet screen itself has no bar
  // (home/HomeShell.js); each page of the stack has the system bar, and the first page holds the
  // confirm and result sheets. Else every page holds them, so they keep their state.
  return <PAGES.Pages view={shownView} render={(name, nav) => page(name, nav, !PAGES.stacked || name === 'main')} />;
}

const useStyles = themedStyles(colors => ({
  flex: {flex: 1},
  text: {color: colors.text},
  muted: {color: colors.textSecondary},
  headline: {gap: 4},
  group: {gap: 12},
  rows: {borderRadius: radius.lg, backgroundColor: colors.fillSubtle, paddingHorizontal: 16},
  rowDivider: {borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border},
  row: {flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 14},
  notice: {gap: 12, padding: 16, borderRadius: radius.md, backgroundColor: colors.fillSubtle},
  // width: in the Android button row the message keeps a line of its own, above the buttons.
  error: {color: colors.error, textAlign: 'center', width: '100%'},
  refusalText: {color: colors.textSecondary},
  refusal: {gap: 8, padding: 16, borderRadius: radius.md, backgroundColor: colors.fillSubtle, borderWidth: 1, borderColor: colors.error},
}));
