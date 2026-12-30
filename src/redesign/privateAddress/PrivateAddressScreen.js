// "Private address" (Profile; approved mock-ups 16 and 17): the IDs of the profile and which of them have its private
// address. A tap on one that has none leads to the same confirm sheet as in a request (usePrivateStep.js).
import React, {useCallback, useEffect, useRef, useState} from 'react';
import {ActivityIndicator, Pressable, View} from 'react-native';
import {useFocusEffect} from '@react-navigation/native';
import {useSelector} from 'react-redux';
import {DLIGHT_PRIVATE} from '../../utils/constants/intervalConstants';
import {CoinDirectory} from '../../utils/CoinData/CoinDirectory';
import {Page} from '../accounts/ConnectedApps';
import Icon from '../components/Icon';
import {pressedStyle, rippleClip, rowInCard, useRipples} from '../components/press';
import {Text} from '../components/Text';
import ValuButton from '../components/ValuButton';
import {breakAtDots} from '../credentials/breakableId';
import {NETWORK_SYSTEM} from '../credentials/credentialOffer';
import {CredentialTile} from '../credentials/HomeRequests';
import {useLinkedIdentities} from '../credentials/useLinkedIdentities';
import {type} from '../theme/tokens';
import {themedStyles, useColors} from '../theme/theme';
import {privateStates, rowValue, STATE_WORDS} from './states';
import {REFUSED} from './step';
import StepNotices from './StepNotices';
import {usePrivateStep} from './usePrivateStep';

// The network of the open profile, and whether its private key is loaded.
function useProfileNetwork() {
  const testnet = useSelector(state => Object.keys(state.authentication.activeAccount?.testnetOverrides ?? {}).length > 0);
  const systemID = NETWORK_SYSTEM[testnet ? 'testnet' : 'mainnet'];
  const hasKey = useSelector(state => !!state.authentication.activeAccount?.keys?.[CoinDirectory.getBasicCoinObj(systemID).id]?.[DLIGHT_PRIVATE]);
  return {systemID, hasKey};
}

// The value of the row on the Profile tab (accounts/AccountTab.js): read on each visit; the last one stays meanwhile.
export function usePrivateRowValue() {
  const {systemID, hasKey} = useProfileNetwork();
  const {loaded, ids} = useLinkedIdentities();
  const [list, setList] = useState(null);
  useFocusEffect(
    useCallback(() => {
      if (!hasKey || !loaded) return undefined;
      let alive = true;
      privateStates(ids, systemID, {quick: true}).then(
        found => alive && setList(found.list),
        () => alive && setList(null),
      );
      return () => {
        alive = false;
      };
    }, [hasKey, loaded, ids, systemID]),
  );
  return rowValue(hasKey, list);
}

const CARD_SIDE = 16;
const ROW = rowInCard(CARD_SIDE);
function IdItem({item, onPress, busy}) {
  const colors = useColors();
  const {RIPPLE} = useRipples();
  const styles = useStyles();
  const words = STATE_WORDS[item.state];
  return (
    // No `disabled` on a row that does nothing: a screen reader would read it as dimmed.
    <Pressable
      onPress={onPress}
      accessible
      accessibilityRole={onPress ? 'button' : 'text'}
      accessibilityLabel={`${item.name}, ${words}`}
      accessibilityHint={onPress ? 'Adds a private address' : undefined}
      accessibilityState={{busy}}
      android_ripple={onPress ? RIPPLE : undefined}
      testID={`private-id-${item.iAddress}`}
      style={({pressed}) => [rippleClip, styles.row, ROW.both, onPress && pressedStyle(pressed, styles.pressed)]}>
      <CredentialTile logo={item.name.charAt(0).toUpperCase()} />
      <View style={styles.rowText}>
        <Text style={[type.label, styles.text]}>{breakAtDots(item.name)}</Text>
        <Text style={[type.body, styles.muted]}>{words}</Text>
      </View>
      {busy ? <ActivityIndicator size="small" color={colors.text} /> : onPress ? <Icon name="chevronRightSmall" /> : null}
    </Pressable>
  );
}

export default function PrivateAddressScreen({navigation}) {
  const colors = useColors();
  const styles = useStyles();
  const {systemID, hasKey} = useProfileNetwork();
  const {loaded, ids} = useLinkedIdentities();
  // {own, list}, null until it was read.
  const [data, setData] = useState(null);
  const [failed, setFailed] = useState(false);
  const [round, setRound] = useState(0);
  const again = () => setRound(n => n + 1);
  useEffect(() => {
    if (!loaded) return undefined;
    let alive = true;
    setFailed(false);
    privateStates(ids, systemID).then(
      found => alive && setData(found),
      () => alive && setFailed(true),
    );
    return () => {
      alive = false;
    };
  }, [loaded, ids, systemID, round]);

  // The tapped one ({systemID, identity}), else an ID whose update is on its way: it is followed until it is there.
  const [tapped, setTapped] = useState(null);
  const onItsWay = data?.list.find(i => i.state === 'waiting');
  const target = tapped ?? (onItsWay ? {systemID: onItsWay.systemID, identity: onItsWay} : null);
  const step = usePrivateStep({
    target,
    closing: 'page',
    onAdded: () => {
      setTapped(null);
      again();
    },
    onNothing: () => {
      setTapped(null);
      again();
    },
  });
  // One tap leads to the confirm sheet: the step looks first, then asks.
  const asks = useRef(false);
  const {phase, tap} = step;
  const tapRef = useRef(tap);
  tapRef.current = tap;
  useEffect(() => {
    if (phase !== 'offer' || !asks.current) return;
    asks.current = false;
    tapRef.current();
  }, [phase]);
  // The step sent it, or it is over (it can end without the block too): the list says so.
  const before = useRef(null);
  useEffect(() => {
    if (phase === 'waiting' || before.current === 'waiting') setRound(n => n + 1);
    before.current = phase;
  }, [phase]);
  const start = next => {
    if (step.busy) return;
    if (target && target.systemID === next.systemID && target.identity?.iAddress === next.identity?.iAddress) return step.retry();
    asks.current = true;
    setTapped(next);
  };

  const list = data?.list ?? [];
  const canAdd = !!data?.own.fromWords;
  const missing = list.some(i => i.state === 'missing');
  // A refusal of the whole profile is under the list; the step has nothing to add to it.
  const refusal = !data || canAdd ? null : data.own.saved ? REFUSED.ownSeed.text : REFUSED.words.text;
  return (
    <Page navigation={navigation} title="Private address" testID="private-address">
      <Text style={[type.bodyLarge, styles.muted, styles.lead]}>Apps need it to save a connection on your ID.</Text>
      {!data && !failed ? <ActivityIndicator color={colors.text} accessibilityLabel="Loading your IDs" testID="private-address-loading" /> : null}
      {list.length ? (
        <View style={[rippleClip, styles.card]} testID="private-address-list">
          {list.map((item, i) => (
            <View key={`${item.systemID}:${item.iAddress}`} style={i > 0 && styles.divider}>
              <IdItem
                item={item}
                busy={step.busy && phase !== 'waiting' && target?.identity?.iAddress === item.iAddress && target.systemID === item.systemID}
                onPress={item.state === 'missing' ? () => start({systemID: item.systemID, identity: item}) : undefined}
              />
            </View>
          ))}
        </View>
      ) : null}
      {data && !list.length ? <Text style={[type.body, styles.muted]}>{hasKey ? 'This profile has its private address. It has no VerusID yet.' : 'This profile has no VerusID yet.'}</Text> : null}
      {data && !list.length && !hasKey && canAdd ? <ValuButton label={step.label} variant="accent" loading={step.busy && !step.asking} onPress={() => start({systemID, identity: null})} testID="private-address-add" /> : null}
      <StepNotices step={step} />
      {refusal ? <Text style={[type.body, styles.muted]} testID="private-address-refused">{refusal}</Text> : null}
      {canAdd && (missing || !list.length) ? <Text style={[type.body, styles.muted]}>{missing ? 'Tap an ID to add one. Your recovery phrase brings it back.' : 'Your recovery phrase brings it back.'}</Text> : null}
      {failed ? <Text style={[type.body, styles.error]} accessibilityLiveRegion="polite">Your IDs could not be checked. Try again.</Text> : null}
      {failed || list.some(i => i.state === 'unknown') ? <ValuButton label="Try again" variant="subtle" onPress={again} testID="private-address-retry" /> : null}
      {step.sheet}
    </Page>
  );
}

const useStyles = themedStyles(colors => ({
  text: {color: colors.text},
  muted: {color: colors.textSecondary},
  error: {color: colors.error},
  // Under the title: 24 less than the gap of the page.
  lead: {marginTop: -16},
  card: {borderRadius: 24, backgroundColor: colors.surfaceCard, paddingHorizontal: CARD_SIDE},
  row: {flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 68, paddingVertical: 14},
  rowText: {flex: 1, gap: 2},
  divider: {borderTopWidth: 1, borderTopColor: colors.borderSubtle},
  pressed: {opacity: 0.8},
}));
