// Send and Convert: one full-height sheet (iOS) or one full-screen page (Android) with its own stack of pages.
//   Send     Start (who) -> Amount -> Review
//   Convert  Start (pay, receive, to) -> Review
// A scanned payment starts at Amount, or at Coin when it can be paid with more than one coin. openTransfer.js opens it.
import React, {useMemo, useState} from 'react';
import {Platform} from 'react-native';
import {createStackNavigator} from '@react-navigation/stack';
import {createNativeStackNavigator} from '@react-navigation/native-stack';
import {useSelector} from 'react-redux';
import CopyButton from '../components/CopyButton';
import {SYSTEM_BAR} from '../components/nativeSheet';
import {androidPageOptions, useReduceMotion} from '../components/stackMotion';
import {useStacked} from '../components/Text';
import ValuButton from '../components/ValuButton';
import {type} from '../theme/tokens';
import {useColors} from '../theme/theme';
import AdvancedPage from './AdvancedPage';
import ConvertPage from './ConvertPage';
import {publishDone} from './done';
import {clearSubmission, getSubmission, MODE, shortAddress} from './engine';
import {entryOf} from './openTransfer';
import Review, {Failure} from './Review';
import {ROUTES} from './routes';
import ScanAddress from './ScanAddress';
import SendAmount from './SendAmount';
import SendRecipient, {wide} from './SendRecipient';
import {AssetRows, Empty} from './sheets';
import TransferPage from './TransferPage';
import {TransferProvider, useTransfer} from './TransferContext';
import {Card, FactRow, RecipientPill, SectionTitle} from './ui';

// Debug builds: the dev menu can choose how the next send ends, with no broadcast.
if (__DEV__) require('./engine/devOutcome');

const IS_IOS = Platform.OS === 'ios';
const Stack = IS_IOS ? createNativeStackNavigator() : createStackNavigator();

function Start(props) {
  const {mode} = useTransfer();
  return mode === MODE.CONVERT ? <ConvertPage {...props} /> : <SendRecipient {...props} />;
}

// S38: a scanned address that more than one coin can pay.
function PickCoin({navigation}) {
  const {send, onClose} = useTransfer();
  return (
    <TransferPage title="Send" onClose={onClose} testID="transfer-pick-coin">
      <RecipientPill icon="scan" title={shortAddress(send.recipientText)} spoken={send.recipientText} sub="Scanned address" testID="transfer-scanned" />
      {send.assets.length ? <SectionTitle>Choose a coin</SectionTitle> : <Empty>This address is for coins you don’t hold.</Empty>}
      {send.assets.length ? (
        <AssetRows
          assets={send.assets.filter(a => a.ready.length)}
          hidden={send.hidden}
          onPick={asset => {
            send.pickSource(asset.ready[0]);
            navigation.navigate(ROUTES.AMOUNT);
          }}
        />
      ) : null}
    </TransferPage>
  );
}

function Scan({navigation}) {
  const {scan} = useTransfer();
  return <ScanAddress navigation={navigation} take={(raw, state) => scan.current.take(raw, state)} onText={text => scan.current.onText(text)} />;
}

// S30: it may have been sent, or an earlier try turned out to be sent. No second try from here, only the history.
function Unclear() {
  const {unclear, onClose} = useTransfer();
  const history = () => {
    publishDone({kind: 'history', coinId: unclear?.coinId});
    onClose();
  };
  return (
    <TransferPage title="" onClose={onClose} footer={<ValuButton label="Open history" onPress={history} style={wide} testID="transfer-history" />} testID="transfer-unclear">
      <Failure icon="warn" tone="warningIcon" title={unclear?.title ?? 'Status unknown'} message={unclear?.message}>
        {unclear?.txid ? (
          <Card style={wide}>
            <FactRow first label="Transaction ID" value={shortAddress(unclear.txid, 8)} end={<CopyButton value={unclear.txid} label="transaction ID" />} />
          </Card>
        ) : null}
      </Failure>
    </TransferPage>
  );
}

// The page to start with. A send that still runs, or whose result nobody saw, shows first; one of another
// profile never shows here.
const firstPage = (entry, accountHash) => {
  const {step, review, result} = getSubmission();
  if (step || result) {
    if (review?.session.accountHash === accountHash) return ROUTES.REVIEW;
    if (result) clearSubmission();
  }
  if (!entry.request) return ROUTES.START;
  return entry.request.coinId || entry.request.oneCoin ? ROUTES.AMOUNT : ROUTES.COIN;
};

const iosOptions = (colors, largeText) => ({
  headerShown: SYSTEM_BAR,
  headerTransparent: true,
  headerShadowVisible: false,
  // Large text: the hard edge of the system, because the soft one leaves the keys readable behind the switch. Only
  // then: with the hard one the glass buttons stay grey when the phone changes between light and dark (iOS 26.5).
  scrollEdgeEffects: {top: largeText ? 'hard' : 'automatic'},
  title: '',
  headerTitleStyle: {fontFamily: type.label.fontFamily, fontSize: type.label.fontSize, fontWeight: '600', color: colors.text},
  headerTintColor: colors.text,
  headerBackButtonDisplayMode: 'minimal',
  contentStyle: {backgroundColor: colors.sheetTall},
});

function Pages({entry, onClose, accountHash}) {
  const colors = useColors('sheet');
  const still = useReduceMotion();
  const largeText = useStacked();
  const [first] = useState(() => firstPage(entry, accountHash));
  const options = useMemo(() => (IS_IOS ? iosOptions(colors, largeText) : {headerShown: false, cardStyle: {backgroundColor: colors.sheetTall}, ...androidPageOptions(still)}), [colors, still, largeText]);
  return (
    <TransferProvider entry={entry} onClose={onClose}>
      <Stack.Navigator initialRouteName={first} screenOptions={options}>
        <Stack.Screen name={ROUTES.START} component={Start} />
        <Stack.Screen name={ROUTES.COIN} component={PickCoin} />
        <Stack.Screen name={ROUTES.AMOUNT} component={SendAmount} />
        <Stack.Screen name={ROUTES.REVIEW} component={Review} />
        <Stack.Screen name={ROUTES.ADVANCED} component={AdvancedPage} />
        <Stack.Screen name={ROUTES.SCAN} component={Scan} />
        <Stack.Screen name={ROUTES.UNCLEAR} component={Unclear} />
      </Stack.Navigator>
    </TransferProvider>
  );
}

export default function TransferSheet({navigation, route}) {
  const accountHash = useSelector(state => state.authentication.activeAccount?.accountHash ?? null);
  const [entry] = useState(() => entryOf(route.params?.entryId));
  // Another profile starts again: nothing of the one before stays on the pages.
  return <Pages key={accountHash ?? 'none'} entry={entry} accountHash={accountHash} onClose={() => navigation.goBack()} />;
}
