// Share Pass & Credentials (Figma "Screens V3" 2078:31607, 2078:31784, 2078:32133): who asks, what
// they ask, the ID that answers, the credential to send, a confirm sheet, and the result.
// Supported: what shareResponse.js says (one whole credential; no partial data).
import React, {useEffect, useMemo, useRef, useState} from 'react';
import {ActivityIndicator, Pressable, StyleSheet, Text, View} from 'react-native';
import Sheet from '../components/Sheet';
import Icon from '../components/Icon';
import ValuButton from '../components/ValuButton';
import {colors, radius, type} from '../theme/tokens';
import SheetScreen from './SheetScreen';
import {closeRequest, parseRequestHex, rememberRequest, validateIncomingRequest} from './credentialRequests';
import {buildShareResponse, deliverShareResponse, describeAsk, shareCandidates, userDataDetailOf} from './shareResponse';
import {useLinkedIdentities} from './useLinkedIdentities';
import {useStoredCredentials} from './useStoredCredentials';

function Requester({name}) {
  return (
    <View style={styles.requester}>
      <View style={styles.requesterTile}>
        <Text style={[type.label, styles.text]}>{(name || '?').charAt(0).toUpperCase()}</Text>
      </View>
      <Text style={[type.label, styles.text, styles.flex]} numberOfLines={1} ellipsizeMode="middle">
        {name}
      </Text>
    </View>
  );
}

function Choice({label, detail, selected, onPress, testID}) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="radio"
      accessibilityState={{checked: selected}}
      testID={testID}
      style={[styles.choice, selected && styles.choiceSelected]}>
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

export default function ShareRequest({navigation, route}) {
  const hex = route.params?.requestHex;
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
  const [identityID, setIdentityID] = useState(null);
  const [chosenId, setChosenId] = useState(null);
  const [confirm, setConfirm] = useState(false);
  const [send, setSend] = useState({phase: 'idle'});
  const mounted = useRef(true);
  useEffect(() => () => (mounted.current = false), []);

  useEffect(() => {
    let alive = true;
    (async () => {
      if (!request || !detail) return alive && setCheck({phase: 'refused', reason: 'This request is not valid.'});
      try {
        await validateIncomingRequest(request);
        const {getSignedRequestDisplayProps} = require('../../utils/deeplink/handlers/requestDisplayUtils');
        const props = await getSignedRequestDisplayProps(request);
        const requester = props.signerFqn || props.signerIdentityID || 'The requester';
        if (!alive) return;
        rememberRequest(hex, {kind: 'share', title: requester, body: `Asks for ${ask.labels.join(', ')}`});
        setCheck({phase: 'ready', requester});
      } catch (e) {
        if (alive) setCheck({phase: 'refused', reason: e?.message || 'This request is not valid.'});
      }
    })();
    return () => {
      alive = false;
    };
  }, [request, detail, ask, hex]);

  // The answering ID: the request's signer when it names one, else the first linked ID.
  const ids = linked.ids.filter(i => !ask?.signerID || i.iAddress === ask.signerID);
  useEffect(() => {
    if (!identityID && ids.length > 0) setIdentityID(ids[0].iAddress);
  }, [ids, identityID]);
  const identity = ids.find(i => i.iAddress === identityID) ?? null;

  const storeData = useMemo(() => Object.fromEntries(stored.items.map(i => [i.id, i.entry])), [stored.items]);
  const candidates = useMemo(
    () => (detail && stored.loaded ? shareCandidates({detail, storeData, items: stored.items, identityID}) : []),
    [detail, stored.loaded, stored.items, storeData, identityID],
  );
  useEffect(() => {
    if (!candidates.some(c => c.id === chosenId)) setChosenId(candidates[0]?.id ?? null);
  }, [candidates, chosenId]);
  const chosen = candidates.find(c => c.id === chosenId) ?? null;

  const close = () => navigation.goBack();
  const decline = () => {
    closeRequest(hex);
    close();
  };

  const doSend = async () => {
    if (!chosen || !identity) return;
    setSend({phase: 'sending'});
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
      const response = buildShareResponse({
        request,
        storedHex: chosen.entry.data,
        systemID: coinObj.system_id,
        identityID: identity.iAddress,
      });
      const delivered = await deliverShareResponse({request, response, sessionScope, assertActive});
      if (!mounted.current) return;
      setConfirm(false);
      setSend({phase: 'done', delivered});
      closeRequest(hex);
    } catch (e) {
      if (!mounted.current || e?.code === 'SESSION_CHANGED') return;
      setSend({phase: 'idle', error: e?.message || 'The wallet could not send the response.'});
    }
  };

  const ready = check.phase === 'ready';
  const blocked =
    !ready ? check.reason
      : !ask.supported ? 'This request asks for part of a credential. The wallet can send whole credentials only.'
      : linked.loaded && ids.length === 0 ? (ask.signerID ? `This request must be answered by ${ask.signerID}. That ID is not in this account.` : 'This account has no VerusID to answer with.')
      : stored.loaded && candidates.length === 0 ? 'No credential or pass in this wallet answers this request.'
      : null;
  const loading = check.phase === 'checking' || !linked.loaded || !stored.loaded;

  const footer = blocked && !loading ? (
    <ValuButton label="Close" variant="secondary" onPress={decline} testID="share-close-blocked" />
  ) : (
    <>
      <ValuButton label="Continue" variant="accent" onPress={() => setConfirm(true)} disabled={loading || !chosen || !identity} testID="share-continue" />
      <ValuButton label="Decline" variant="secondary" onPress={decline} testID="share-decline" />
    </>
  );

  return (
    <SheetScreen title="Share Request" onClose={close} footer={footer} testID="share-request">
      {ready ? <Requester name={check.requester} /> : null}
      {loading ? <ActivityIndicator color={colors.text} /> : null}
      {ready ? (
        <View style={styles.group}>
          <Text style={[type.titleSmall, styles.text]} accessibilityRole="header">
            {ask.labels.length === 1 ? `Request: ${ask.labels[0]}` : 'Request'}
          </Text>
          <Text style={[type.body, styles.muted]}>{check.requester} asks for the details below.</Text>
          <View style={styles.rows}>
            {ask.labels.map(label => (
              <View key={label} style={styles.row}>
                <Text style={[type.label, styles.text, styles.flex]}>{label}</Text>
                <Text style={[type.caption, styles.muted]}>Required</Text>
              </View>
            ))}
          </View>
        </View>
      ) : null}
      {ready && !blocked && ids.length > 0 ? (
        <View style={styles.group}>
          <Text style={[type.label, styles.text]}>Answer as</Text>
          {ids.map(i => (
            <Choice key={i.iAddress} label={i.name} selected={i.iAddress === identityID} onPress={() => setIdentityID(i.iAddress)} testID={`share-id-${i.iAddress}`} />
          ))}
        </View>
      ) : null}
      {ready && !blocked && candidates.length > 0 ? (
        <View style={styles.group}>
          <Text style={[type.label, styles.text]}>Send</Text>
          {candidates.map(c => (
            <Choice
              key={c.id}
              label={c.card.name}
              detail={c.card.issuerName ? `Issued by ${c.card.issuerName}` : null}
              selected={c.id === chosenId}
              onPress={() => setChosenId(c.id)}
              testID={`share-item-${c.id.slice(0, 8)}`}
            />
          ))}
          <Text style={[type.caption, styles.muted]}>The whole {chosen?.card.kind === 'pass' ? 'pass' : 'credential'} is sent, with every field on it.</Text>
        </View>
      ) : null}
      {blocked && !loading ? (
        <View style={styles.refusal} testID="share-blocked" accessibilityLiveRegion="polite">
          <Text style={[type.body, styles.text]}>{blocked}</Text>
        </View>
      ) : null}
      {send.error ? <Text style={[type.body, {color: colors.error}]}>{send.error}</Text> : null}

      <Sheet
        visible={confirm}
        onClose={() => send.phase !== 'sending' && setConfirm(false)}
        icon={<Icon name="shieldCheck" />}
        title="Send selected attributes?"
        body={`Are you sure you want to send ${chosen?.card.name ?? 'this credential'} to ${check.requester}?`}
        testID="share-confirm"
        buttons={[
          {label: 'Send', variant: 'accent', onPress: doSend, loading: send.phase === 'sending', testID: 'share-send'},
          {label: 'Cancel', onPress: () => setConfirm(false), disabled: send.phase === 'sending', testID: 'share-cancel'},
        ]}
      />
      <Sheet
        visible={send.phase === 'done'}
        onClose={close}
        icon={<Icon name="personCheckWhite" />}
        title={send.delivered === 'none' ? 'Response signed' : 'Attributes shared'}
        body={
          send.delivered === 'none'
            ? 'The response is signed, but this request gives no address to send it to.'
            : `${ask?.labels.length ?? 0} ${ask?.labels.length === 1 ? 'attribute was' : 'attributes were'} shared with ${check.requester}.`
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
  },
  requesterTile: {width: 40, height: 40, borderRadius: 10, backgroundColor: colors.surfaceRaised, alignItems: 'center', justifyContent: 'center'},
  group: {gap: 12},
  rows: {borderRadius: radius.lg, backgroundColor: colors.fillSubtle, paddingHorizontal: 16},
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
  choiceSelected: {backgroundColor: '#1F89FA1F', borderColor: colors.accent},
  refusal: {padding: 16, borderRadius: radius.md, backgroundColor: colors.fillSubtle, borderWidth: 1, borderColor: colors.error},
});
