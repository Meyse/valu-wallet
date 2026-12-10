// Receive Credential and Receive Pass (Figma "Screens V3" 2078:31515, 2078:31673, 2078:31550).
// The wallet downloads the offered data and checks it (credentialOffer.verifyOffer) before it shows
// Accept. A refused offer shows why and has only Close. Accept stores it in the encrypted
// attestation store of the open account.
import React, {useEffect, useMemo, useState} from 'react';
import {ActivityIndicator, Pressable, StyleSheet, Text, View} from 'react-native';
import {useSelector} from 'react-redux';
import ValuButton from '../components/ValuButton';
import {colors, fonts, radius, type} from '../theme/tokens';
import CredentialCard from './CredentialCard';
import SheetScreen from './SheetScreen';
import {hostedBytes, OFFER_PROBLEM, readOffer, verifyOffer} from './credentialOffer';
import {closeRequest, parseRequestHex, rememberRequest, validateIncomingRequest} from './credentialRequests';
import {buildStoreEntry, saveCredential} from './credentialStore';
import {useLinkedIdentities} from './useLinkedIdentities';

const PROBLEM_TEXT = {
  [OFFER_PROBLEM.wrongHash]: 'The downloaded data is not the data the issuer named. Do not accept it.',
  [OFFER_PROBLEM.invalid]: 'This data is not a valid credential.',
  [OFFER_PROBLEM.badSignature]: 'The issuer signature is not valid. Do not accept this credential.',
  [OFFER_PROBLEM.unverified]: 'The wallet could not check the issuer signature. Check your connection and try again.',
  [OFFER_PROBLEM.wrongRecipient]: 'This credential was made for a different ID than the request names.',
  [OFFER_PROBLEM.notMine]: 'This credential is for an ID that is not in this account.',
  [OFFER_PROBLEM.expired]: 'This credential has expired.',
  download: 'The wallet could not download the credential. Check your connection and try again.',
  request: 'This request is not valid.',
};

const PROBLEM_TITLE = {
  [OFFER_PROBLEM.expired]: 'Expired',
  [OFFER_PROBLEM.wrongRecipient]: 'Wrong recipient',
  [OFFER_PROBLEM.notMine]: 'Wrong recipient',
  [OFFER_PROBLEM.badSignature]: 'Signature not valid',
  [OFFER_PROBLEM.wrongHash]: 'Data changed',
  [OFFER_PROBLEM.unverified]: 'Not checked',
};

async function download(url) {
  const axios = require('axios').default ?? require('axios');
  const res = await axios.get(url, {timeout: 30000, responseType: 'text', transformResponse: r => r});
  return hostedBytes(res.data);
}

function IdentityPill({name}) {
  return (
    <View style={styles.pill} accessibilityLabel={`For ${name}`}>
      <Text style={styles.pillText} numberOfLines={1} ellipsizeMode="middle">
        {name}
      </Text>
    </View>
  );
}

export default function ReceiveCredential({navigation, route}) {
  const hex = route.params?.requestHex;
  const accountHash = useSelector(state => state.authentication.activeAccount?.accountHash);
  const linked = useLinkedIdentities();
  const [state, setState] = useState({phase: 'checking'});
  const [full, setFull] = useState(false);
  const [attempt, setAttempt] = useState(0);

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
    (async () => {
      if (!offer) return alive && setState({phase: 'refused', problem: 'request'});
      setState({phase: 'checking'});
      try {
        await validateIncomingRequest(parseRequestHex(hex));
      } catch (e) {
        return alive && setState({phase: 'refused', problem: 'request', reason: e?.message});
      }
      let bytes;
      try {
        bytes = await download(offer.url);
      } catch (e) {
        return alive && setState({phase: 'refused', problem: 'download'});
      }
      const {verifyIssuerSignature} = require('./issuerSignature');
      const result = await verifyOffer({
        offer,
        bytes,
        verifyIssuer: verifyIssuerSignature,
        ownIdentityIds: linked.ids.map(i => i.iAddress),
      });
      if (!alive) return;
      if (result.card) {
        rememberRequest(hex, {kind: result.card.kind, title: result.card.issuerName || result.card.name, body: result.card.name});
      }
      setState(result.problem ? {phase: 'refused', problem: result.problem, card: result.card} : {phase: 'ready', result});
    })();
    return () => {
      alive = false;
    };
  }, [offer, linked, hex, attempt]);

  const card = state.result?.card ?? state.card;
  const isPass = card?.kind === 'pass';
  const recipientName =
    linked.ids.find(i => i.iAddress === offer?.requiredRecipient)?.name ?? offer?.requiredRecipient ?? '';

  const close = () => navigation.goBack();
  const decline = () => {
    closeRequest(hex);
    close();
  };
  const accept = async () => {
    if (state.phase !== 'ready' || !accountHash) return;
    setState(s => ({...s, phase: 'saving'}));
    try {
      const {result} = state;
      const entry = buildStoreEntry({...result, recipientId: offer.requiredRecipient});
      await saveCredential(entry, accountHash);
      closeRequest(hex);
      close();
    } catch (e) {
      setState(s => ({...s, phase: 'ready', saveError: 'The wallet could not save it. Try again.'}));
    }
  };

  const refused = state.phase === 'refused';
  const title = isPass ? 'Receive Pass' : 'Receive Credential';
  const footer = refused ? (
    <>
      {state.problem === OFFER_PROBLEM.unverified || state.problem === 'download' ? (
        <ValuButton label="Try again" variant="accent" onPress={() => setAttempt(a => a + 1)} testID="receive-retry" />
      ) : null}
      <ValuButton label="Close" variant="secondary" onPress={decline} testID="receive-close-refused" />
    </>
  ) : (
    <>
      <ValuButton
        label={isPass ? 'Accept Pass for this ID' : 'Accept for this ID'}
        variant="accent"
        onPress={accept}
        loading={state.phase === 'saving'}
        disabled={state.phase !== 'ready' && state.phase !== 'saving'}
        testID="receive-accept"
      />
      <ValuButton label="Decline" variant="secondary" onPress={decline} disabled={state.phase === 'saving'} testID="receive-decline" />
    </>
  );

  return (
    <SheetScreen title={title} onClose={close} footer={footer} testID="receive-credential">
      {recipientName ? <IdentityPill name={recipientName} /> : null}
      {card ? (
        <Pressable
          onPress={() => setFull(f => !f)}
          accessibilityRole="button"
          accessibilityHint={full ? 'Shows the card front' : 'Shows every field'}
          style={refused && styles.refusedCard}>
          <CredentialCard card={card} variant={full ? 'full' : 'front'} expired={state.problem === OFFER_PROBLEM.expired} testID="receive-card" />
        </Pressable>
      ) : null}
      {state.phase === 'checking' ? (
        <View style={styles.status} accessibilityLiveRegion="polite">
          <ActivityIndicator color={colors.text} />
          <Text style={[type.body, styles.muted]}>Checking the credential</Text>
        </View>
      ) : null}
      {card && !refused && card.issuerName ? (
        <Text style={[type.body, styles.muted]}>Issued by {card.issuerName}. The issuer signature is valid.</Text>
      ) : null}
      {refused ? (
        <View style={styles.refusal} accessibilityLiveRegion="polite" testID="receive-refusal">
          <Text style={[type.titleSmall, styles.refusalTitle]}>{PROBLEM_TITLE[state.problem] ?? 'Not accepted'}</Text>
          <Text style={[type.body, styles.refusalText]}>{PROBLEM_TEXT[state.problem]}</Text>
          {state.reason ? <Text style={[type.caption, styles.refusalText]}>{state.reason}</Text> : null}
        </View>
      ) : null}
      {state.saveError ? <Text style={[type.body, {color: colors.error}]}>{state.saveError}</Text> : null}
    </SheetScreen>
  );
}

const styles = StyleSheet.create({
  // Figma 2078:31544: dark fill, 2 px light-green border, radius 32, 13/16 text.
  pill: {
    alignSelf: 'center',
    maxWidth: '90%',
    paddingLeft: 12,
    paddingRight: 12,
    paddingVertical: 12,
    borderRadius: 32,
    borderWidth: 2,
    borderColor: '#B1FFCAE6',
    backgroundColor: colors.fillSubtle,
  },
  pillText: {fontFamily: fonts.regular, fontSize: 13, lineHeight: 16, color: colors.text},
  status: {flexDirection: 'row', alignItems: 'center', gap: 12, justifyContent: 'center'},
  muted: {color: colors.textSecondary},
  refusedCard: {opacity: 0.6},
  refusal: {gap: 8, padding: 16, borderRadius: radius.md, backgroundColor: colors.fillSubtle, borderWidth: 1, borderColor: colors.error},
  refusalTitle: {color: colors.text},
  refusalText: {color: colors.textSecondary},
});
