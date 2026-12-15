// Share Pass & Credentials (Figma "Screens V3" 2078:31607, 2078:31784, 2078:32133): who asks, what
// they ask, the ID that answers, the credential to send, a confirm sheet, and the result.
// Supported: what shareResponse.js says (one credential, whole or only the asked fields). Before Send
// the sheet lists every field that leaves the wallet (from the same function that builds the
// response), the answering ID, and where the response goes.
import React, {useEffect, useMemo, useRef, useState} from 'react';
import {ActivityIndicator, Image, Pressable, StyleSheet, View} from 'react-native';
import {Text} from '../components/Text';
import Sheet from '../components/Sheet';
import {NATIVE_SHEET} from '../components/nativeSheet';
import Icon from '../components/Icon';
import ValuButton from '../components/ValuButton';
import {colors, radius, type} from '../theme/tokens';
import SheetScreen, {SheetButton} from './SheetScreen';
import {assertRequestTimesValid, CHECK_TIME_LIMIT_MS, closeRequest, isNetworkFailure, parseRequestHex, rememberRequest, rememberShare, validateIncomingRequest, withTimeLimit} from './credentialRequests';
import {
  answeringIdentities,
  anyItemMatchesSearch,
  assertResponseDestination,
  buildShareResponse,
  confirmSentence,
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
  sharedFields,
  userDataDetailOf,
} from './shareResponse';
import {leafValueKind, plainTypeWord} from './credentialFormat';
import {NETWORK_SYSTEM} from './credentialOffer';
import {CredentialTile} from './HomeRequests';
import {useIdentityNamesOn} from './identityNames';
import {verifyIssuerSignature} from './issuerSignature';
import {jpegHasLocationData} from './photoMetadata';
import {useLinkedIdentities} from './useLinkedIdentities';
import {useStoredCredentials} from './useStoredCredentials';
import {RIPPLE, rippleClip} from '../components/press';

// The requested issuer's name is looked up on the request's network.
const MAINNET_SYSTEM = NETWORK_SYSTEM.mainnet;
const TESTNET_SYSTEM = NETWORK_SYSTEM.testnet;

// bare: inside another box (the confirm sheet's destination), without its own frame. `sub`: one
// line under the name (what the request asks).
function Requester({name, bare, sub}) {
  return (
    <View style={bare ? styles.requesterBare : styles.requester}>
      <View style={styles.requesterTile}>
        <Text style={[type.label, styles.text]}>{(name || '?').charAt(0).toUpperCase()}</Text>
      </View>
      <View style={styles.flex}>
        <Text style={[type.label, styles.text]} numberOfLines={1} ellipsizeMode="middle">
          {name}
        </Text>
        {sub ? (
          <Text style={[type.caption, styles.muted]} testID="share-summary">
            {sub}
          </Text>
        ) : null}
      </View>
    </View>
  );
}

// The response address of the open account's network: system ID of a linked ID's chain, and the
// parent of an ID (only when the request names a required parent).
const systemOfChain = chainId => {
  const {CoinDirectory} = require('../../utils/CoinData/CoinDirectory');
  try {
    return CoinDirectory.findCoinObj(chainId)?.system_id ?? null;
  } catch (e) {
    return null;
  }
};
const parentOfIdentity = async (systemID, iAddress) => {
  const {getIdentity} = require('../../utils/api/channels/verusid/callCreators');
  const res = await getIdentity(systemID, iAddress);
  if (res?.error || !res?.result?.identity?.parent) throw new Error('No identity');
  return res.result.identity.parent;
};
// A recipient written as a friendly name, as an i-address (the legacy Data Packet screen does the same).
const resolveIdentityName = async (systemID, name) => {
  const {getIdentity} = require('../../utils/api/channels/verusid/callCreators');
  const res = await getIdentity(systemID, name);
  if (res?.error || !res?.result?.identity?.identityaddress) throw new Error('No identity');
  return res.result.identity.identityaddress;
};

// One field that leaves the wallet. A long value with no spaces (a hex ID, an i-address, an ID name) shows on its
// own line under the label, shortened in the middle; a tap shows it in full. `sub` is a second line
// (the i-address under an identity's name).
const LONG_TOKEN = /\S{18,}/;
function DataRow({label, value, sub, note}) {
  const [open, setOpen] = useState(false);
  const long = LONG_TOKEN.test(value) || (!!sub && LONG_TOKEN.test(sub));
  if (!long && !sub) {
    return (
      <View style={styles.dataRow}>
        <Text style={[type.body, styles.muted, styles.dataLabel]}>{label}</Text>
        <Text style={[type.bodyStrong, styles.text, styles.dataValue]}>{value}</Text>
      </View>
    );
  }
  return (
    <Pressable
      onPress={() => long && setOpen(o => !o)}
      disabled={!long}
      accessibilityRole={long ? 'button' : undefined}
      accessibilityHint={long ? (open ? 'Shortens the value' : 'Shows the full value') : undefined}
      android_ripple={RIPPLE}
      style={[rippleClip, styles.dataRowStacked]}>
      <Text style={[type.body, styles.muted]}>{label}</Text>
      <Text style={[type.bodyStrong, styles.text]} numberOfLines={open ? undefined : 1} ellipsizeMode="middle">
        {value}
      </Text>
      {sub ? (
        <Text style={[type.caption, styles.muted]} numberOfLines={open ? undefined : 1} ellipsizeMode="middle">
          {sub}
        </Text>
      ) : null}
      {note ? (
        <Text style={[type.caption, styles.muted]} testID="share-photo-location">
          {note}
        </Text>
      ) : null}
    </Pressable>
  );
}

// A binary field that leaves the wallet: an image as the picture; other data as its type and size,
// with the exact bytes as hex on a second line (shortened; a tap shows it in full).
function BinaryRow({label, bytes, mimetype}) {
  // An image the decoder cannot show: the bytes as hex, as for other data.
  const [broken, setBroken] = useState(false);
  const size = `${bytes?.length ?? 0} bytes`;
  // The photo is signed, so its metadata cannot be removed: say what it holds (also when it cannot be
  // shown).
  const location = mimetype === 'image/jpeg' && jpegHasLocationData(bytes) ? 'This photo contains location data.' : null;
  if (!broken && bytes && typeof mimetype === 'string' && mimetype.startsWith('image/')) {
    return (
      <View style={styles.dataRowStacked} testID="share-binary-image">
        <Text style={[type.body, styles.muted]}>{label}</Text>
        <Image source={{uri: `data:${mimetype};base64,${bytes.toString('base64')}`}} style={styles.binaryImage} accessibilityIgnoresInvertColors accessibilityLabel={label} onError={() => setBroken(true)} />
        <Text style={[type.caption, styles.muted]}>{`${mimetype}, ${size}`}</Text>
        {location ? (
          <Text style={[type.caption, styles.muted]} testID="share-photo-location">
            {location}
          </Text>
        ) : null}
      </View>
    );
  }
  return <DataRow label={label} value={`${mimetype || 'Data'}, ${size}`} sub={bytes ? bytes.toString('hex') || '(empty)' : null} note={location} />;
}

function Choice({label, detail, selected, onPress, testID}) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="radio"
      accessibilityState={{checked: selected}}
      testID={testID}
      android_ripple={RIPPLE}
      style={[rippleClip, styles.choice, selected && styles.choiceSelected]}>
      <View style={styles.flex}>
        <Text style={[type.label, styles.text]} numberOfLines={1} ellipsizeMode="middle">
          {label}
        </Text>
        {detail ? (
          <Text style={[type.caption, styles.muted]} numberOfLines={1}>
            {detail}
          </Text>
        ) : null}
      </View>
      {selected ? <Icon name="checkDisc" /> : null}
    </Pressable>
  );
}

// The refusal as the user reads it: the request validator's internal wording for a request type the
// wallet does not answer becomes plain words. Other reasons show as they are.
const UNSUPPORTED_REQUEST = /user data requests (are supported|must specify)/i;
export const plainRefusal = reason =>
  typeof reason === 'string' && UNSUPPORTED_REQUEST.test(reason)
    ? {title: 'Request not supported', text: 'This wallet cannot answer this type of request.'}
    : {title: null, text: reason};

export default function ShareRequest({navigation, route}) {
  // Bound to the request this sheet opened with: a later request never changes an open review, and
  // Send acts only on the request that was checked and shown.
  const [hex] = useState(() => route.params?.requestHex);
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
  const [identityID, setIdentityID] = useState(null);
  const [chosenId, setChosenId] = useState(null);
  const [confirm, setConfirm] = useState(false);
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
            return props.signerFqn || props.signerIdentityID || 'The requester';
          })(),
        );
        if (!alive) return;
        if (!leavingRef.current) rememberRequest(hex, {kind: 'share', title: requester, body: `Asks for ${ask.labels.join(', ')}`});
        setCheck({phase: 'ready', requester});
      } catch (e) {
        if (!alive) return;
        if (isNetworkFailure(e)) {
          setCheck({
            phase: 'refused',
            retry: true,
            reason: e?.code === 'TIMEOUT' ? 'The check did not finish within 20 seconds. Check your connection and try again.' : 'The wallet could not reach the network. Check your connection and try again.',
          });
        } else setCheck({phase: 'refused', reason: e?.message || 'This request is not valid.'});
      }
    })();
    return () => {
      alive = false;
    };
  }, [request, detail, ask, hex, checkAttempt]);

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
      () => alive && setAnswering({loaded: true, ids: [], unchecked: [], error: 'This request limits the answering ID in a way the wallet does not support.'}),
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
  // that ID may answer.
  useEffect(() => {
    if (!ids.length) return;
    if (userPicked.current && ids.some(i => i.iAddress === identityID)) return;
    const preferred = ids.find(i => (matchesByID.get(i.iAddress) || []).length > 0) ?? ids[0];
    if (preferred.iAddress !== identityID) setIdentityID(preferred.iAddress);
  }, [ids, matchesByID, identityID]);
  const identity = ids.find(i => i.iAddress === identityID) ?? null;
  const candidates = useMemo(() => matchesByID.get(identityID) ?? [], [matchesByID, identityID]);
  const anyMatch = useMemo(() => [...matchesByID.values()].some(list => list.length > 0), [matchesByID]);
  const lookupFailed = answering.unchecked.length > 0 || names.failed;
  useEffect(() => {
    if (!candidates.some(c => c.id === chosenId)) setChosenId(candidates[0]?.id ?? null);
  }, [candidates, chosenId]);
  const chosen = candidates.find(c => c.id === chosenId) ?? null;
  const sentFields = useMemo(() => {
    try {
      return chosen && detail ? sharedFields(detail, chosen.entry.data) : [];
    } catch (e) {
      return [];
    }
  }, [chosen, detail]);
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
  const fieldCount = `${sentFields.length} ${sentFields.length === 1 ? 'field' : 'fields'}`;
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
        throw Object.assign(new Error('The account changed.'), {code: 'SESSION_CHANGED'});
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
        throw new Error(`The wallet could not check the issuer signature of this ${kindWord}. Check your connection and try again. Nothing was sent.`);
      }
      assertActive();
      if (!signed) throw new Error(`The issuer signature of this ${kindWord} does not verify. Nothing was sent.`);
      const response = buildShareResponse({
        request,
        storedHex: item.entry.data,
        systemID: coinObj.system_id,
        identityID: identity.iAddress,
      });
      const delivered = await deliverShareResponse({request, response, sessionScope, assertActive, deadline});
      if (!mounted.current) return;
      setConfirm(false);
      setSend({phase: 'done', delivered});
      closeRequest(hex);
      rememberShare(hex, check.requester, delivered === 'none');
    } catch (e) {
      if (!mounted.current) return;
      // The confirm sheet closes so the error shows; the request stays open.
      setConfirm(false);
      // The account changed while the sheet stays open: the lock ends too. The check runs before the
      // send starts, so nothing was sent.
      if (e?.code === 'SESSION_CHANGED') return setSend({phase: 'idle', error: 'The account changed. Nothing was sent.'});
      setSend({phase: 'idle', error: e?.message || 'The wallet could not send the response.'});
    }
  };

  const blocked =
    !ready ? check.reason
      : !ask.supported ? 'This wallet cannot answer this type of request.'
      : answering.error ? answering.error
      // A finished check that found no ID to answer with refuses, also when a name lookup failed.
      : answering.loaded && ids.length === 0 && answering.unchecked.length === 0 ? (linked.ids.length ? 'No ID in this account may answer this request.' : 'This account has no VerusID to answer with.')
      : lookupFailed ? null
      : stored.loaded && names.loaded && !stored.error && !anyMatch
        ? partial && anyItemMatchesSearch({detail, storeData})
          ? 'No credential or pass in this wallet has all the fields this request asks for.'
          : partial
          ? 'No credential in this wallet matches this request.'
          : 'No credential or pass in this wallet answers this request.'
      : null;
  // The lookups wait for the request check: a refused request does not wait for them.
  const loading = check.phase === 'checking' || !linked.loaded || !stored.loaded || (ready && (!answering.loaded || !names.loaded));

  // Leaving the sheet (X, Back, the footer) keeps a checked request on Home only while it can be
  // answered. A refused or unanswerable one, one still being checked (also its lookups), or one
  // answered is dropped.
  // Decided at the moment the user leaves: a check that ends during the closing animation changes
  // nothing.
  // Kept only when every check and lookup has finished and either an item matches, or a lookup or
  // the store read could not be done (the user can try again later). Pending lookups: dropped.
  const keepOnHome = send.phase !== 'done' && ready && !blocked && !loading && (anyMatch || lookupFailed || stored.error);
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

  // One line under the requester: what it asks, and of which ID when only one may answer (with more,
  // the "Answer as" choice says it).
  const askedCount = ask?.requested?.length ?? 0;
  const askedWhat = partial ? `${askedCount} ${askedCount === 1 ? 'field' : 'fields'}` : `a whole ${kindWord}`;
  const summary = ready && !blocked && ask ? (ids.length === 1 ? `Asks ${ids[0].name} for ${askedWhat}.` : `Asks for ${askedWhat}.`) : null;
  // No action before the check and the lookups have finished.
  const footer = loading ? null : blocked ? (
    <>
      {check.retry ? <SheetButton label="Try again" onPress={() => setCheckAttempt(a => a + 1)} testID="share-retry" /> : null}
      <SheetButton second alone={!check.retry} label="Close" onPress={decline} testID="share-close-blocked" />
    </>
  ) : (
    <SheetButton second label="Decline" onPress={decline} testID="share-decline" />
  );
  const confirmAction = loading || blocked ? null : {label: 'Continue', onPress: () => setConfirm(true), disabled: !chosen || !identity, testID: 'share-continue'};
  const pickIdentity = iAddress => {
    userPicked.current = true;
    setIdentityID(iAddress);
  };

  return (
    <SheetScreen
      title="Share Request"
      onClose={close}
      footer={footer}
      confirm={confirmAction}
      notice={loading || blocked ? null : sendError}
      testID="share-request">
      {ready ? <Requester name={check.requester} sub={summary} /> : null}
      {loading ? <ActivityIndicator color={colors.text} /> : null}
      {/* Nothing matches (or the request is refused): what the request searched for and asked. With a
          match, the credential row and the field rows below say it once. */}
      {ready && !chosen && !loading ? (
        <View style={styles.group}>
          {ask.criteria
            .filter(c => c.text != null)
            .map((c, i) => (
              <Text key={`criterion-${i}`} style={[type.caption, styles.muted]} testID="share-criterion">
                {criterionSentence(c)}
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
      {ready && !blocked && ids.length > 1 ? (
        <View style={styles.group}>
          <Text style={[type.label, styles.text]}>Answer as</Text>
          {ids.map(i => (
            <Choice
              key={i.iAddress}
              label={i.name}
              detail={!loading && !stored.error && (matchesByID.get(i.iAddress) || []).length === 0 ? 'No matching credential or pass' : null}
              selected={i.iAddress === identityID}
              onPress={() => pickIdentity(i.iAddress)}
              testID={`share-id-${i.iAddress}`}
            />
          ))}
        </View>
      ) : null}
      {ready && !blocked && !loading && lookupFailed ? (
        <View style={styles.notice} testID="share-lookup-failed" accessibilityLiveRegion="polite">
          <Text style={[type.body, styles.text]}>The wallet could not check all your IDs. Check your connection and try again.</Text>
          <ValuButton label="Try again" variant="subtle" onPress={() => setCheckAttempt(a => a + 1)} testID="share-lookup-retry" />
        </View>
      ) : null}
      {ready && !blocked && !loading && stored.error ? (
        <View style={styles.notice} testID="share-store-failed" accessibilityLiveRegion="polite">
          <Text style={[type.body, styles.text]}>The wallet could not read your credentials and passes. Try again.</Text>
          <ValuButton label="Try again" variant="subtle" onPress={stored.retry} testID="share-store-retry" />
        </View>
      ) : null}
      {ready && !blocked && chosen ? (
        <View style={styles.group}>
          {/* Figma "Select Attributes": the credential, then its fields with their values. One row per
              matching item; with more than one, the selected row has a soft fill and a full outline. */}
          {candidates.map(c => {
            const selected = c.id === chosenId;
            const pickable = candidates.length > 1;
            const issuer = c.card.issuer ? `Issued by ${nameOf(c.card.issuer.iAddress, c.signatureData?.systemID, c.card.issuer.name)}` : '';
            return (
              <Pressable
                key={c.id}
                onPress={() => setChosenId(c.id)}
                disabled={!pickable}
                accessibilityRole={pickable ? 'radio' : undefined}
                accessibilityState={pickable ? {checked: selected} : undefined}
                accessibilityLabel={`${c.card.name}${issuer ? `, ${issuer.charAt(0).toLowerCase()}${issuer.slice(1)}` : ''}`}
                testID={`share-item-${c.id.slice(0, 8)}`}
                android_ripple={pickable ? RIPPLE : undefined}
                style={[rippleClip, styles.choice, pickable && selected && styles.choiceSelected]}>
                <CredentialTile colour={c.card.colour} logo={c.card.logo} />
                <View style={styles.flex}>
                  <Text style={[type.label, styles.text]} numberOfLines={1}>
                    {c.card.name}
                  </Text>
                  {issuer ? (
                    <Text style={[type.caption, styles.muted]} numberOfLines={1} ellipsizeMode="middle">
                      {issuer}
                    </Text>
                  ) : null}
                </View>
                {pickable ? selected ? <Icon name="checkDisc" /> : <View style={styles.pickEmpty} /> : null}
              </Pressable>
            );
          })}
          <View style={styles.fields} testID="share-sent-fields">
            <Text style={[type.caption, styles.muted]}>
              {partial ? 'Only these fields leave the wallet.' : `The wallet sends the whole ${kindWord}, with every field below.`}
            </Text>
            {/* A search key that is not sent still tells the requester something when the credential matches. */}
            {ask.criteria
              .filter(c => !c.shared)
              .map((c, i) => (
                <Text key={`confirms-${i}`} style={[type.caption, styles.text]} testID="share-confirms">
                  {confirmSentence(c, kindWord)}
                </Text>
              ))}
            <View style={styles.rows}>
              {sentFields.map((f, index) => {
                if (f.bytes !== undefined) {
                  return (
                    <View key={f.key} style={index > 0 && styles.rowDivider}>
                      <BinaryRow label={f.label} bytes={f.bytes} mimetype={f.mimetype} />
                    </View>
                  );
                }
                // A friendly word (an ID's name, the type's plain word) shows with the exact value sent
                // on a second line. Other values show exactly as sent: the leaves have no boolean data
                // type, so the text "false" is not shown as "No".
                const kind = leafValueKind(f.leafKey);
                const friendly = kind === 'identity' ? nameOf(f.value, chosenSystem) : kind === 'type' ? plainTypeWord(f.value) : f.value;
                const differs = friendly !== f.value;
                return (
                  <View key={f.key} style={index > 0 && styles.rowDivider}>
                    <DataRow label={f.label} value={friendly} sub={differs ? f.value : null} />
                  </View>
                );
              })}
            </View>
          </View>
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

      <Sheet
        visible={confirm}
        onClose={() => send.phase !== 'sending' && setConfirm(false)}
        swipe={send.phase !== 'sending'}
        // Android: drawn by the app, so no drag hides it while the response is signed and sent.
        holdsAction
        icon={<Icon name="shieldCheck" />}
        title={signOnly ? 'Sign response?' : partial ? `Send ${fieldCount}?` : `Send ${kindWord}?`}
        body={
          partial
            ? `You send ${fieldCount} of ${chosen?.card.name ?? `this ${kindWord}`} to:`
            : `You send ${chosen?.card.name ?? `this ${kindWord}`} with all ${sentFields.length} fields to:`
        }
        testID="share-confirm"
        buttons={[
          {label: signOnly ? 'Sign' : 'Send', variant: 'accent', onPress: doSend, loading: send.phase === 'sending', testID: 'share-send'},
          {label: 'Cancel', onPress: () => setConfirm(false), disabled: send.phase === 'sending', testID: 'share-cancel'},
        ]}>
        <View style={styles.destination} testID="share-destination">
          <Requester name={check.requester} bare />
          <Text style={[type.caption, styles.muted]}>
            {destination?.kind === 'post'
              ? `Sent to ${destination.host}`
              : destination?.kind === 'redirect'
                ? `Opened at ${destination.host}`
                : 'Signed only. This request gives no address, so nothing is sent.'}
          </Text>
          <Text style={[type.caption, styles.muted]} numberOfLines={1} ellipsizeMode="middle">
            {`Signed as ${identity?.name ?? ''}`}
          </Text>
        </View>
      </Sheet>
      <Sheet
        visible={send.phase === 'done'}
        onClose={close}
        // The result of the action: drawn like the confirm sheet before it (Android).
        holdsAction
        icon={<Icon name="personCheckWhite" />}
        title={send.delivered === 'none' ? 'Response signed' : partial ? 'Fields shared' : kindWord === 'pass' ? 'Pass sent' : 'Credential sent'}
        body={
          send.delivered === 'none'
            ? 'The response is signed, but this request gives no address to send it to.'
            : partial
              ? `${fieldCount} of ${chosen?.card.name ?? `the ${kindWord}`} went to ${check.requester}.`
              : `${chosen?.card.name ?? `The ${kindWord}`} was sent to ${check.requester}.`
        }
        testID="share-done"
        buttons={[{label: 'Done', onPress: close, testID: 'share-done-button'}]}
      />
    </SheetScreen>
  );
}

const styles = StyleSheet.create({
  flex: {flex: 1},
  text: {color: colors.text},
  muted: {color: colors.textSecondary},
  requester: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 12,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.fillSubtle,
  },
  requesterBare: {flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 4},
  requesterTile: {width: 40, height: 40, borderRadius: 10, backgroundColor: colors.surfaceRaised, alignItems: 'center', justifyContent: 'center'},
  group: {gap: 12},
  rows: {borderRadius: radius.lg, backgroundColor: colors.fillSubtle, paddingHorizontal: 16},
  rowDivider: {borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border},
  dataRowStacked: {gap: 4, paddingVertical: 12},
  binaryImage: {width: 112, height: 112, borderRadius: 8, resizeMode: 'contain'},
  row: {flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 14},
  choice: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 14,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
  },
  fields: {gap: 8},
  pickEmpty: {width: 24, height: 24, borderRadius: 12, borderWidth: 1.5, borderColor: colors.textMuted},
  choiceSelected: {backgroundColor: '#1F89FA1F', borderColor: colors.accent},
  dataRow: {flexDirection: 'row', alignItems: 'flex-start', gap: 16, paddingVertical: 12},
  dataLabel: {flexShrink: 0, maxWidth: '45%'},
  dataValue: {flex: 1, textAlign: 'right'},
  destination: {gap: 4, padding: 12, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border},
  notice: {gap: 12, padding: 16, borderRadius: radius.md, backgroundColor: colors.fillSubtle},
  // width: in the Android button row the message keeps a line of its own, above the buttons.
  error: {color: colors.error, textAlign: 'center', width: '100%'},
  refusalText: {color: colors.textSecondary},
  refusal: {gap: 8, padding: 16, borderRadius: radius.md, backgroundColor: colors.fillSubtle, borderWidth: 1, borderColor: colors.error},
});
