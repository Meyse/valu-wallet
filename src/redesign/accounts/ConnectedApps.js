// "Connected apps" (Profile; mock-up apps): the apps that this profile connected, their phones and the storage
// they share, and the way to disconnect. The state is in connectedAppsState.js. Two pages of the main stack: the
// list, and one app above it.
import React, {useRef} from 'react';
import {ActivityIndicator, Platform, Pressable, RefreshControl, ScrollView, View} from 'react-native';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {STORAGE_ACCESS_STATE} from '../../utils/appAuthorization/constants';
import Icon from '../components/Icon';
import {BACK_SIZE, TopBar, useTopBarTop} from '../components/Layout';
import {pressedStyle, rippleClip, rowInCard, useRipples} from '../components/press';
import Sheet from '../components/Sheet';
import {Text} from '../components/Text';
import ValuButton from '../components/ValuButton';
import {CredentialTile} from '../credentials/HomeRequests';
import {useIdentityNamesOn} from '../credentials/identityNames';
import {FieldRevealProvider, useSheetKeyboard} from '../credentials/sheetKeyboard';
import {feeText, networkName} from '../requests/connectAppFlow';
import {TxList} from '../money/TxRows';
import {FactsCard} from '../requests/parts';
import {type} from '../theme/tokens';
import {themedStyles, useColors} from '../theme/theme';
import {phoneKey, storageActions, storageKey, useConnectedAppsState, useSharedConnectedApps} from './connectedAppsState';

const phones = n => `${n} phone${n === 1 ? '' : 's'}`;
const named = users => users.map(u => u.title || u.identityID).join(', ');

export function appLine(app) {
  if (!app.instances.length) return app.approvalUnknown ? 'Its phones could not be checked' : 'No connected phone';
  return [phones(app.instances.length), app.storage.length ? 'shared storage' : null].filter(Boolean).join(', ');
}

// The state of a shared storage ID, in words.
export function storageLine(storage) {
  const {walletOnly, owned, canAdd} = storageActions(storage);
  if (storage.status === STORAGE_ACCESS_STATE.UNAVAILABLE) return 'Valu Wallet could not check who controls it. Refresh to try again.';
  if (storage.status === STORAGE_ACCESS_STATE.NEEDS_RECOVERY) return 'This profile cannot take full control of it now. The ID that can recover it can.';
  if (!owned) return 'Valu Wallet cannot find the ID that manages it.';
  if (canAdd) return 'Only this profile can sign for it. You can add it to your IDs.';
  if (walletOnly) return 'Only this profile can sign for it. Take it back to clear the records of the app.';
  return 'The app can sign for it and spend its funds.';
}

// Where the scroll area starts. Android: below the top bar. iOS: below the status bar, and the glass button floats over it.
export const pageStart = ({ios = Platform.OS === 'ios', top, statusBar}) => (ios ? statusBar : top + BACK_SIZE);
// Also the page of privateAddress/PrivateAddressScreen.js (with no `state`).
export function Page({navigation, title, state, children, testID}) {
  const colors = useColors();
  const styles = useStyles();
  const top = useTopBarTop();
  const insets = useSafeAreaInsets();
  const start = pageStart({top, statusBar: insets.top});
  // No field here: only a problem that the page brings into view (useShownProblem). iOS: the glass button lies over the top.
  const scrollRef = useRef(null);
  const {field, onOffset} = useSheetKeyboard({active: false, scrollRef, covered: () => ({top: top + BACK_SIZE - start, bottom: insets.bottom})});
  return (
    <View style={styles.root} testID={testID}>
      <ScrollView
        ref={scrollRef}
        onScroll={e => onOffset(e.nativeEvent.contentOffset.y)}
        scrollEventThrottle={16}
        style={{marginTop: start}}
        contentContainerStyle={[styles.content, {paddingTop: top + BACK_SIZE + 40 - start, paddingBottom: insets.bottom + 32}]}
        refreshControl={state ? <RefreshControl refreshing={false} onRefresh={state.refresh} tintColor={colors.text} accessibilityLabel="Refresh" /> : undefined}>
        <Text style={[type.title, styles.text]} accessibilityRole="header">
          {title}
        </Text>
        <FieldRevealProvider value={field}>{children}</FieldRevealProvider>
        {state?.error ? (
          <Text style={[type.body, styles.error]} accessibilityLiveRegion="polite" testID="connected-apps-error">
            {state.error}
          </Text>
        ) : null}
        {(state?.notes ?? []).map(note => (
          <Text key={note} style={[type.body, styles.muted]} testID="connected-apps-note">
            {note}
          </Text>
        ))}
        {state && (state.loaded || state.error) ? <ValuButton label="Refresh" variant="subtle" loading={state.loading} onPress={state.refresh} testID="connected-apps-refresh" /> : null}
      </ScrollView>
      <TopBar onBack={() => navigation.goBack()} />
    </View>
  );
}

const CARD_SIDE = 16;
const ROW = rowInCard(CARD_SIDE);
function AppRow({title, line, onPress, testID}) {
  const {RIPPLE} = useRipples();
  const styles = useStyles();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${title}, ${line}`}
      accessibilityHint="Shows its phones"
      android_ripple={RIPPLE}
      testID={testID}
      style={({pressed}) => [rippleClip, styles.row, ROW.both, pressedStyle(pressed, styles.pressed)]}>
      <CredentialTile logo={title.charAt(0).toUpperCase()} />
      <View style={styles.rowText}>
        <Text style={[type.label, styles.text]}>{title}</Text>
        <Text style={[type.body, styles.muted]}>{line}</Text>
      </View>
      <Icon name="chevronRightSmall" />
    </Pressable>
  );
}

export default function ConnectedApps({navigation}) {
  const colors = useColors();
  const styles = useStyles();
  const state = useConnectedAppsState();
  const {apps, unassigned, loaded, unread, error} = state;
  const open = params => navigation.navigate('RedesignConnectedApp', params);
  return (
    <Page navigation={navigation} title="Connected apps" state={state} testID="connected-apps">
      {!loaded && !error ? <ActivityIndicator color={colors.text} accessibilityLabel="Loading connected apps" testID="connected-apps-loading" /> : null}
      {apps.length ? (
        <>
          <View style={[rippleClip, styles.card]} testID="connected-apps-list">
            {apps.map((app, i) => (
              <View key={app.key} style={i > 0 && styles.divider}>
                <AppRow title={app.title} line={appLine(app)} onPress={() => open({appKey: app.key})} testID={`connected-app-${app.appID}`} />
              </View>
            ))}
          </View>
          <Text style={[type.body, styles.muted]}>Tap an app to see its phones or disconnect it.</Text>
        </>
      ) : null}
      {/* A failed read is not "none": the note under it says which ID, and Refresh is there. */}
      {loaded && !apps.length && !unassigned.length && !error && unread ? (
        <View style={styles.empty} testID="connected-apps-unread">
          <Text style={[type.titleSmall, styles.text]}>Your apps could not be read</Text>
          <Text style={[type.body, styles.muted]}>There can be connected apps that this page does not show.</Text>
        </View>
      ) : null}
      {loaded && !apps.length && !unassigned.length && !error && !unread ? (
        <View style={styles.empty} testID="connected-apps-empty">
          <Text style={[type.titleSmall, styles.text]}>No connected apps</Text>
          <Text style={[type.body, styles.muted]}>To connect an app, start in the app. Then open its link or scan its code here. You still approve each request.</Text>
        </View>
      ) : null}
      {unassigned.length ? (
        <>
          <Text style={[type.titleSmall, styles.text]} accessibilityRole="header">
            Storage to check
          </Text>
          <View style={[rippleClip, styles.card]}>
            {unassigned.map((s, i) => (
              <View key={s.key} style={i > 0 && styles.divider}>
                <AppRow title={s.title} line="Valu Wallet cannot find its app." onPress={() => open({storageKey: s.key})} testID={`connected-storage-${s.storageID}`} />
              </View>
            ))}
          </View>
        </>
      ) : null}
    </Page>
  );
}

// ---- One app ----------------------------------------------------------------------------------------

// The transactions of a removal: what the network took, and apart from it the one that it did not answer for. partial: not
// every network has its payment, so each one is named.
function SentList({sent, testID}) {
  const styles = useStyles();
  const {list, partial, unsure} = sent;
  return (
    <>
      {list.length ? <TxList named={partial} list={list} testID={testID} /> : null}
      {unsure ? (
        <View>
          {list.length ? <Text style={[type.bodyStrong, styles.text]}>Not confirmed by the network</Text> : null}
          <TxList named list={[unsure]} testID={`${testID}-unsure`} />
        </View>
      ) : null}
    </>
  );
}
const SENT_IN_PART = 'Sent in part. After it confirms, refresh. Then choose the same action again if it is not finished.';

function Phone({app, phone, state}) {
  const styles = useStyles();
  const sent = state.sent[phoneKey(app, phone)];
  return (
    <View style={styles.item} testID={`connected-phone-${phone.delegateID}`}>
      <FactsCard
        copy
        testID={`connected-phone-facts-${phone.delegateID}`}
        rows={[
          {label: 'Phone', value: phone.title, sub: phone.delegateID},
          {label: 'Connected to', value: named(phone.users)},
          {label: 'Network', value: networkName(phone.systemID)},
        ]}
      />
      {sent ? <SentList sent={sent} testID={`connected-phone-tx-${phone.delegateID}`} /> : null}
      {sent ? (
        <Text style={[type.body, styles.muted]} accessibilityLiveRegion="polite">
          {sent.partial ? SENT_IN_PART : 'Disconnect sent. It ends after one block.'}
        </Text>
      ) : (
        <>
          <ValuButton label={phone.users.length > 1 ? 'Disconnect from all these IDs' : 'Disconnect'} accessibilityLabel={`Disconnect ${phone.title}`} variant="subtle" onPress={() => state.disconnect(app, phone)} testID={`connected-disconnect-${phone.delegateID}`} />
          {phone.users.length > 1
            ? phone.users.map(u => (
                <ValuButton key={u.identityID} label={`Disconnect from ${u.title} only`} variant="subtle" onPress={() => state.disconnect(app, phone, [u])} testID={`connected-disconnect-${phone.delegateID}-${u.identityID}`} />
              ))
            : null}
        </>
      )}
    </View>
  );
}

function Storage({storage, state}) {
  const styles = useStyles();
  const {canAdd, canRemove} = storageActions(storage);
  const sent = state.sent[storageKey(storage)];
  return (
    <View style={styles.item} testID={`connected-storage-item-${storage.storageID}`}>
      <FactsCard
        copy
        testID={`connected-storage-facts-${storage.storageID}`}
        rows={[
          {label: 'Storage ID', value: storage.title, sub: storage.storageID},
          storage.users.length ? {label: 'Managed by', value: named(storage.users)} : null,
          {label: 'Network', value: networkName(storage.storageSystemID)},
        ]}
      />
      {sent ? <SentList sent={sent} testID={`connected-storage-tx-${storage.storageID}`} /> : null}
      <Text style={[type.body, styles.muted]}>{sent ? (sent.partial ? SENT_IN_PART : 'Sent. It ends after one block.') : storageLine(storage)}</Text>
      {storage.recordProblem ? <Text style={[type.body, styles.muted]}>Some records of this storage could not be checked.</Text> : null}
      {canRemove && !sent ? <ValuButton label="Take back" accessibilityLabel={`Take back ${storage.title}`} variant="subtle" onPress={() => state.takeBack(storage)} testID={`connected-take-back-${storage.storageID}`} /> : null}
      {canRemove && !sent && storage.users.length > 1
        ? storage.users.map(u => <ValuButton key={u.identityID} label={`Take back for ${u.title} only`} variant="subtle" onPress={() => state.takeBack(storage, [u])} testID={`connected-take-back-${storage.storageID}-${u.identityID}`} />)
        : null}
      {canAdd && !sent ? <ValuButton label="Add to wallet" accessibilityLabel={`Add ${storage.title} to your wallet`} variant="subtle" onPress={() => state.addToWallet(storage)} testID={`connected-add-${storage.storageID}`} /> : null}
    </View>
  );
}

// The question with its fee, and the result.
function ActionSheet({state}) {
  const colors = useColors();
  const {action} = state;
  const phase = action?.phase;
  const over = phase === 'done' || phase === 'part' || phase === 'failed';
  const fee = action?.fee;
  // The engine names the payer by its address. A wallet address stays one.
  const nameOf = useIdentityNamesOn(fee?.payer ? [{iAddress: fee.payer, systemId: fee.systemID}] : []);
  const close = {label: over ? 'Close' : 'Cancel', onPress: state.dismiss, disabled: phase === 'sending', testID: 'connected-action-close'};
  const doneWords = action?.already ? 'This was done before. Nothing was paid.' : action?.done;
  return (
    <Sheet
      visible={!!action}
      onClose={state.dismiss}
      swipe={phase !== 'sending'}
      holdsAction
      facts
      icon={<Icon name={phase === 'done' ? 'send48' : 'shieldAlertYellow'} />}
      title={phase === 'part' ? (action.list.length ? 'Sent in part' : 'Not confirmed yet') : phase === 'done' ? (action.kind === 'add' ? 'Added to your wallet' : action.already ? 'Already done' : action.kind === 'storage' ? 'Take back sent' : 'Disconnect sent') : phase === 'failed' ? 'This did not work' : action?.title ?? ''}
      body={phase === 'part' && !action.list.length ? 'The network did not say that it has the transaction. It may have gone out. Wait a minute, then refresh. Choose the same action again only if nothing changed.' : phase === 'part' ? `Each network needs a payment of its own, and ${action.unsure ? 'not all were confirmed by the network. The last one may have gone out too.' : 'not all were sent.'} After they confirm, refresh. Then choose the same action again if it is not finished.` : phase === 'done' ? doneWords : phase === 'failed' ? action.error : action?.body}
      testID="connected-action"
      buttons={
        phase === 'done' || phase === 'part'
          ? [{...close, label: 'Done', testID: 'connected-action-done'}]
          : phase === 'failed'
            ? [{label: 'Try again', variant: 'accent', onPress: action.retry, testID: 'connected-action-retry'}, close]
            : action?.free
              ? []
              : [{label: action?.button ?? '', variant: 'accent', onPress: state.agree, disabled: phase === 'fee', loading: phase === 'sending', testID: 'connected-action-confirm'}, close]
      }>
      {phase === 'fee' ? <ActivityIndicator color={colors.text} accessibilityLabel="Checking the fee" testID="connected-action-fee-loading" /> : null}
      {fee && !over ? (
        <FactsCard
          testID="connected-action-fee"
          rows={[
            {label: 'Network fee', value: feeText(fee)},
            {label: 'Paid from', value: fee.payer ? nameOf(fee.payer, fee.systemID) : 'Your wallet'},
            {label: 'Network', value: networkName(fee.systemID)},
          ]}
        />
      ) : null}
      {phase === 'part' ? <SentList sent={{...action, partial: true}} testID="connected-action-part" /> : null}
      {phase === 'done' && action.list.length ? <TxList list={action.list} testID="connected-action-txid" /> : null}
    </Sheet>
  );
}

export function ConnectedApp({navigation, route}) {
  const styles = useStyles();
  const state = useSharedConnectedApps();
  const {appKey, storageKey: only} = route.params ?? {};
  // Storage that finds its app in a later read stays the open page.
  const app = state?.apps.find(a => (only ? a.storage.some(s => s.key === only) : a.key === appKey)) ?? null;
  const storage = only ? [...(app?.storage ?? []), ...(state?.unassigned ?? [])].filter(s => s.key === only) : app?.storage ?? [];
  if (!state || (!app && !storage.length)) {
    return (
      <Page navigation={navigation} title="Connected apps" state={state} testID="connected-app">
        <Text style={[type.body, styles.muted]} testID="connected-app-gone">
          {state?.unread ? 'This app could not be read. Refresh to try again.' : 'This app is no longer connected.'}
        </Text>
        {state ? <ActionSheet state={state} /> : null}
      </Page>
    );
  }
  return (
    <Page navigation={navigation} title={app ? app.title : 'Storage to check'} state={state} testID="connected-app">
      {app && !only ? (
        <>
          <Text style={[type.titleSmall, styles.text]} accessibilityRole="header">
            Phones
          </Text>
          {app.instances.length ? (
            app.instances.map(p => <Phone key={p.key} app={app} phone={p} state={state} />)
          ) : (
            <Text style={[type.body, styles.muted]}>{app.approvalUnknown ? 'Valu Wallet could not check its phones. Refresh to try again.' : 'No phone is connected. Shared storage stays until you take it back.'}</Text>
          )}
        </>
      ) : null}
      {storage.length ? (
        <>
          <Text style={[type.titleSmall, styles.text]} accessibilityRole="header">
            Shared storage
          </Text>
          {storage.map(s => (
            <Storage key={s.key} storage={s} state={state} />
          ))}
        </>
      ) : null}
      {app && !only ? <FactsCard testID="connected-app-facts" rows={[{label: 'App', value: app.title, sub: app.appID}, {label: 'Network', value: networkName(app.systemID)}]} /> : null}
      <ActionSheet state={state} />
    </Page>
  );
}

const useStyles = themedStyles(colors => ({
  root: {flex: 1, backgroundColor: colors.surface},
  content: {paddingHorizontal: 20, gap: 24},
  text: {color: colors.text},
  muted: {color: colors.textSecondary},
  error: {color: colors.error},
  card: {borderRadius: 24, backgroundColor: colors.surfaceCard, paddingHorizontal: CARD_SIDE},
  row: {flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 68, paddingVertical: 14},
  rowText: {flex: 1, gap: 2},
  divider: {borderTopWidth: 1, borderTopColor: colors.borderSubtle},
  pressed: {opacity: 0.8},
  empty: {gap: 8},
  item: {gap: 12},
}));
