// Receive Credential and Receive Pass (Figma "Screens V3" 2078:31515, 2078:31673, 2078:31550).
// The wallet downloads the offered data and checks it (credentialOffer.verifyOffer) before it shows
// Accept. A refused offer shows why and has only Close. Accept stores it in the encrypted
// attestation store of the open account.
import React, {useEffect, useMemo, useRef, useState} from 'react';
import {ActivityIndicator, Pressable, View} from 'react-native';
import {Text} from '../components/Text';
import {useSelector} from 'react-redux';
import {fonts, radius, type} from '../theme/tokens';
import {themedStyles, useColors} from '../theme/theme';
import CredentialCard from './CredentialCard';
import SheetScreen, {SheetButton} from './SheetScreen';
import {useHoldSheet} from '../requests/oneSheet';
import {hostedBytes, OFFER_PROBLEM, readOffer, verifyOffer} from './credentialOffer';
import {isHumanPassCard} from './credentialFormat';
import {isTestProfile} from '../../utils/deeplink/requestAccounts';
import {CHECK_TIME_LIMIT_MS, closeRequest, isNetworkFailure, parseRequestHex, rememberRequest, validateIncomingRequest, withTimeLimit} from './credentialRequests';
import {acceptRefusal, buildStoreEntry, saveCredential, storeKeyOf} from './credentialStore';
import {useStoredCredentials} from './useStoredCredentials';
import {attestationFileErrorText} from '../../utils/nativeStore/attestationDataStorage';
import {useLinkedIdentities} from './useLinkedIdentities';
import IdentityPill from './IdentityPill';
import {rememberIdentityName} from './identityNames';

const PROBLEM_TEXT = {
  [OFFER_PROBLEM.wrongHash]: 'The downloaded data is not the data the issuer named. Do not accept it.',
  [OFFER_PROBLEM.noHash]: 'The issuer did not name a hash for this data, so Valu Wallet cannot check it. Do not accept it.',
  [OFFER_PROBLEM.invalid]: 'This data is not a valid credential.',
  [OFFER_PROBLEM.badSignature]: 'The issuer signature is not valid. Do not accept this credential.',
  [OFFER_PROBLEM.unverified]: 'Valu Wallet could not check the issuer signature. Check your connection and try again.',
  [OFFER_PROBLEM.wrongRecipient]: 'This credential was made for a different ID than the request names.',
  [OFFER_PROBLEM.notMine]: 'This credential is for an ID that is not in this profile.',
  [OFFER_PROBLEM.expired]: 'This credential has expired.',
  [OFFER_PROBLEM.badExpiry]: 'The expiry date of this credential cannot be read. Do not accept it.',
  [OFFER_PROBLEM.wrongNetwork]: 'This credential is for another network than this request and profile.',
  [OFFER_PROBLEM.badPacketSignature]: 'The signature on this request is not valid. Do not accept this credential.',
  insecure: 'This request downloads the credential without encryption (http). Valu Wallet allows that only on testnet.',
  download: 'Valu Wallet could not download the credential. Check your connection and try again.',
  network: 'Valu Wallet could not check this request. Check your connection and try again.',
  timeout: `The check did not finish within ${CHECK_TIME_LIMIT_MS / 1000} seconds. Check your connection and try again.`,
  request: 'This request is not valid.',
  held: 'This credential is already in your wallet. This request was answered.',
  ids: 'Valu Wallet could not read the IDs of this profile. Try again.',
  store: 'Valu Wallet could not read your saved credentials, so it cannot tell whether you have this one. Try again.',
};

// Problems a new attempt can solve: the sheet shows Try again for these.
const RETRYABLE = new Set([OFFER_PROBLEM.unverified, 'download', 'network', 'timeout', 'store', 'ids']);

const PROBLEM_TITLE = {
  [OFFER_PROBLEM.expired]: 'Expired',
  [OFFER_PROBLEM.badExpiry]: 'Expiry date not valid',
  [OFFER_PROBLEM.wrongNetwork]: 'Wrong network',
  [OFFER_PROBLEM.badPacketSignature]: 'Signature not valid',
  insecure: 'Not secure',
  [OFFER_PROBLEM.wrongRecipient]: 'Wrong recipient',
  [OFFER_PROBLEM.notMine]: 'Wrong recipient',
  [OFFER_PROBLEM.badSignature]: 'Signature not valid',
  [OFFER_PROBLEM.wrongHash]: 'Data changed',
  [OFFER_PROBLEM.noHash]: 'Data not checked',
  [OFFER_PROBLEM.unverified]: 'Not checked',
  download: 'No connection',
  network: 'Not checked',
  timeout: 'Taking too long',
  held: 'Already in your wallet',
  store: 'Not checked',
  ids: 'Not checked',
};

// https only; plain http only when the request and the open account are both on testnet.
export const downloadAllowed = (url, {testnet}) => /^https:\/\//i.test(url) || (testnet === true && /^http:\/\//i.test(url));

// The exact bytes received (no text decoding). no-store: the HTTP cache of the platform (OkHttp's
// disk cache on Android honours a no-store request) keeps no copy of the credential.
// The platform follows redirects: the final address (XMLHttpRequest responseURL) must meet the same
// rule as the first one, else the data is refused before it is read (error code INSECURE).
export async function download(url, {testnet} = {}) {
  const axios = require('axios').default ?? require('axios');
  const res = await axios.get(url, {
    timeout: 30000,
    responseType: 'arraybuffer',
    transformResponse: r => r,
    headers: {'Cache-Control': 'no-store, no-cache', Pragma: 'no-cache'},
  });
  const finalUrl = res?.request?.responseURL;
  if (typeof finalUrl !== 'string' || !downloadAllowed(finalUrl, {testnet})) {
    throw Object.assign(new Error('The download ended at an address that is not allowed.'), {code: 'INSECURE'});
  }
  return hostedBytes(res.data);
}

// The whole check of an offer request before Accept: the request (signature, network, times), the
// download address, the download, then verifyOffer (hash, MMR, issuer signature, recipient,
// expiry). Resolves to {phase: 'ready', result} or {phase: 'refused', problem, card?, reason?}.
// The Receive sheet runs it, and Home runs it for the HumanPass offer before it shows the card.
// offer: readOffer() of the request, or null.
export async function checkOfferRequest({hex, offer, ownIdentityIds, accountIsTestnet}) {
  if (!offer) return {phase: 'refused', problem: 'request'};
  try {
    await validateIncomingRequest(parseRequestHex(hex));
  } catch (e) {
    if (isNetworkFailure(e)) return {phase: 'refused', problem: 'network'};
    return {phase: 'refused', problem: 'request', reason: e?.message};
  }
  // No data hash: refused before the download (verifyOffer refuses it too), so a host that
  // is down does not offer Try again for an offer that cannot pass.
  if (!offer.dataHash) return {phase: 'refused', problem: OFFER_PROBLEM.noHash};
  if (!downloadAllowed(offer.url, {testnet: offer.isTestnet && accountIsTestnet})) {
    return {phase: 'refused', problem: 'insecure'};
  }
  let bytes;
  try {
    bytes = await download(offer.url, {testnet: offer.isTestnet && accountIsTestnet});
  } catch (e) {
    return {phase: 'refused', problem: e?.code === 'INSECURE' ? 'insecure' : 'download'};
  }
  const {verifyIssuerSignature, verifyPacketSignature} = require('./issuerSignature');
  const result = await verifyOffer({
    offer,
    bytes,
    verifyIssuer: verifyIssuerSignature,
    verifyPacket: verifyPacketSignature,
    ownIdentityIds,
    accountIsTestnet,
  });
  return result.problem ? {phase: 'refused', problem: result.problem, card: result.card} : {phase: 'ready', result};
}

export default function ReceiveCredential({navigation, route}) {
  const colors = useColors('sheet');
  const styles = useStyles('sheet');
  // Bound to the request this sheet opened with: a later request never changes an open review.
  const [hex] = useState(() => route.params?.requestHex);
  const accountHash = useSelector(state => state.authentication.activeAccount?.accountHash);
  // The profile this sheet opened under: a check that ends after a switch is not kept for another.
  const [owner] = useState(accountHash ?? null);
  const accountIsTestnet = useSelector(state => isTestProfile(state.authentication.activeAccount));
  const linked = useLinkedIdentities();
  const [checked, setState] = useState({phase: 'checking'});
  const [full, setFull] = useState(false);
  const [attempt, setAttempt] = useState(0);
  // Set when the user leaves the sheet: a check that ends later does not put the request on Home.
  const leavingRef = useRef(false);

  const offer = useMemo(() => {
    try {
      return readOffer(parseRequestHex(hex));
    } catch (e) {
      return null;
    }
  }, [hex]);

  useEffect(() => {
    if (!linked.loaded) return undefined;
    let alive = true;
    const check = () => checkOfferRequest({hex, offer, ownIdentityIds: linked.ids.map(i => i.iAddress), accountIsTestnet});
    setState({phase: 'checking'});
    withTimeLimit(check()).then(
      next => {
        if (!alive) return;
        // Home keeps only a request that passed the check, named by its issuer and item.
        if (next.phase === 'ready' && !leavingRef.current) {
          const c = next.result.card;
          // The checked issuer's on-chain name, for the screens that show this issuer later.
          rememberIdentityName(next.result.signatureData?.systemID, c.issuer?.iAddress, c.issuer?.name);
          // A HumanPass from a scan or a deeplink is this profile's HumanPass card too: Home then
          // fetches no second offer while it is open (humanPassOffer.js).
          rememberRequest(hex, {kind: c.kind, title: c.issuer?.name || c.name, body: c.name, ...(isHumanPassCard(c) && accountHash ? {humanPassOf: accountHash} : null)}, owner);
        }
        // Not read is not "not in this profile".
        setState(linked.failed && next.problem === OFFER_PROBLEM.notMine ? {...next, problem: 'ids'} : next);
      },
      e => alive && setState({phase: 'refused', problem: e?.code === 'TIMEOUT' ? 'timeout' : isNetworkFailure(e) ? 'download' : OFFER_PROBLEM.unverified}),
    );
    return () => {
      alive = false;
    };
  }, [offer, linked, hex, attempt, accountIsTestnet, accountHash, owner]);

  // Already answered: the checked credential is in this profile's store already (Accept was done,
  // here or in an earlier app run, for a request kept on Home). No second Accept. Until the store
  // is read, the sheet is still checking.
  const stored = useStoredCredentials();
  const storedKnown = stored.loaded && stored.current && !stored.error;
  const heldKey = useMemo(() => {
    try {
      return checked.phase === 'ready' ? storeKeyOf(checked.result.mmrDescriptor) : null;
    } catch (e) {
      return null;
    }
  }, [checked]);
  const state =
    heldKey && storedKnown && stored.items.some(i => i.id === heldKey)
      ? {phase: 'refused', problem: 'held', card: checked.result.card}
      : checked.phase === 'ready' && stored.error
        ? {phase: 'refused', problem: 'store', card: checked.result.card}
        : checked.phase === 'ready' && !storedKnown
          ? {phase: 'checking'}
          : checked;
  const card = state.result?.card ?? state.card;
  const isPass = card?.kind === 'pass';
  const recipientName =
    linked.ids.find(i => i.iAddress === offer?.requiredRecipient)?.name ?? offer?.requiredRecipient ?? '';

  // Leaving the sheet (X, Back) keeps a checked request on Home for later; a refused one, or one
  // still being checked, is dropped. Decided at the moment the user leaves: a check that ends during
  // the closing animation changes nothing.
  const phaseRef = useRef(state.phase);
  phaseRef.current = state.phase;
  // Another request takes the place of this sheet only when nothing is lost by it.
  useHoldSheet(state.phase === 'checking' || state.phase === 'saving' || (state.phase === 'refused' && RETRYABLE.has(state.problem)), {hex});
  const leave = () => {
    if (leavingRef.current) return;
    leavingRef.current = true;
    if (phaseRef.current !== 'ready' && phaseRef.current !== 'saving') closeRequest(hex);
  };
  const leaveRef = useRef(leave);
  leaveRef.current = leave;
  useEffect(() => navigation.addListener?.('beforeRemove', () => leaveRef.current()), [navigation]);
  useEffect(() => () => leaveRef.current(), []);
  const close = () => navigation.goBack();
  const decline = () => {
    closeRequest(hex);
    navigation.goBack();
  };
  const accept = async () => {
    if (state.phase !== 'ready' || !accountHash) return;
    const {result} = state;
    // Checked again: the request and the credential can expire while the sheet is open. Refused as
    // a new review would.
    const refusal = acceptRefusal({hex, card: result.card});
    if (refusal) {
      setState({phase: 'refused', ...refusal});
      return;
    }
    setState(s => ({...s, phase: 'saving'}));
    try {
      const entry = buildStoreEntry({...result, recipientId: offer.requiredRecipient});
      await saveCredential(entry, accountHash);
      closeRequest(hex);
      navigation.goBack();
    } catch (e) {
      const saveError =
        e?.code === 'ATTESTATIONS_UNREADABLE'
          ? 'Valu Wallet could not read your saved credentials, so it saved nothing. Your saved credentials are unchanged.'
          : attestationFileErrorText(e) ?? 'Valu Wallet could not save it. Try again.';
      setState(s => ({...s, phase: 'ready', saveError}));
    }
  };

  const tryAgain = () => {
    if (state.problem === 'store') return stored.retry?.();
    if (linked.failed) linked.again();
    setAttempt(a => a + 1);
  };
  const refused = state.phase === 'refused';
  const title = isPass ? 'Receive Pass' : 'Receive Credential';
  // No action before the check has finished.
  // The short label: Android has the two buttons in one row, iOS has Accept in the top row. The ID
  // is in the pill at the top.
  const acceptLabel = isPass ? 'Accept Pass' : 'Accept';
  const ready = state.phase !== 'checking' && !refused;
  const confirm = ready ? {label: acceptLabel, onPress: accept, loading: state.phase === 'saving', testID: 'receive-accept'} : null;
  const footer = state.phase === 'checking' ? null : refused ? (
    <>
      {RETRYABLE.has(state.problem) ? <SheetButton label="Try again" onPress={tryAgain} testID="receive-retry" /> : null}
      <SheetButton second alone={!RETRYABLE.has(state.problem)} label="Close" onPress={decline} testID="receive-close-refused" />
    </>
  ) : (
    <SheetButton second label="Decline" onPress={decline} disabled={state.phase === 'saving'} testID="receive-decline" />
  );

  return (
    <SheetScreen title={title} onClose={close} footer={footer} confirm={confirm} testID="receive-credential">
      {recipientName ? <IdentityPill name={recipientName} /> : null}
      {/* The verdict before the card: on a small phone it shows above Accept without scrolling. */}
      {state.phase === 'checking' ? (
        <View style={styles.status} accessibilityLiveRegion="polite">
          <ActivityIndicator color={colors.text} />
          <Text style={[type.body, styles.muted]}>Checking the credential</Text>
        </View>
      ) : null}
      {card?.issuer && !refused ? (
        <Text style={[type.body, styles.muted]} testID="receive-issuer">
          Issued by {card.issuer.name}. The issuer signature is valid.
        </Text>
      ) : null}
      {refused ? (
        <View style={styles.refusal} accessibilityLiveRegion="polite" testID="receive-refusal">
          <Text style={[type.titleSmall, styles.refusalTitle]} accessibilityRole="header">{PROBLEM_TITLE[state.problem] ?? 'Not accepted'}</Text>
          <Text style={[type.body, styles.refusalText]}>{PROBLEM_TEXT[state.problem]}</Text>
          {state.reason ? <Text style={[type.caption, styles.refusalText]}>{state.reason}</Text> : null}
        </View>
      ) : null}
      {state.saveError ? <Text style={[type.body, {color: colors.error}]}>{state.saveError}</Text> : null}
      {card ? (
        // The whole card is the one control; its info or close sign (Figma) shows that. Its name is
        // the card's own text, so the full card reads every field.
        <Pressable
          onPress={() => setFull(f => !f)}
          accessibilityRole="button"
          accessibilityState={{expanded: full}}
          accessibilityHint={full ? 'Shows the card front' : 'Shows every field'}
          testID="receive-card-toggle">
          {/* A refused card keeps full contrast (no fade) and carries a mark: EXPIRED, or NOT VALID (not when it could not be checked). */}
          <CredentialCard
            card={card}
            variant={full ? 'full' : 'front'}
            corner={full ? 'close' : 'info'}
            expired={state.problem === OFFER_PROBLEM.expired || state.problem === OFFER_PROBLEM.badExpiry}
            notValid={refused && !RETRYABLE.has(state.problem) && state.problem !== 'held'}
            testID="receive-card"
          />
        </Pressable>
      ) : null}
    </SheetScreen>
  );
}

const useStyles = themedStyles(colors => ({
  status: {flexDirection: 'row', alignItems: 'center', gap: 12, justifyContent: 'center'},
  muted: {color: colors.textSecondary},
  refusal: {gap: 8, padding: 16, borderRadius: radius.md, backgroundColor: colors.fillSubtle, borderWidth: 1, borderColor: colors.error},
  refusalTitle: {color: colors.text},
  refusalText: {color: colors.textSecondary},
}));
