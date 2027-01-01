// Send, page 1: who gets it. An address or a VerusID, a saved one, or an own address.
import React, {useState} from 'react';
import {Keyboard, StyleSheet, View} from 'react-native';
import ValuButton from '../components/ValuButton';
import {currencyDisplay, recipientFromCode} from './engine';
import {canReach} from './form';
import LineIcon from './icons';
import {AddressSheet, isName, OwnRows, SavedRows, SavedSheet} from './addressSheets';
import RecipientField from './RecipientField';
import {ROUTES} from './routes';
import TransferPage, {useTypingRoom} from './TransferPage';
import {useTransfer} from './TransferContext';
import {useAfterDismiss} from '../components/useAfterDismiss';
import {Chip, RadioMark, RecipientPill, SectionTitle} from './ui';

const SHOWN = 4;

export default function SendRecipient({navigation}) {
  const {send, mode, setMode, onClose, entry, scanFor, labelOf, recipientMoved} = useTransfer();
  const {recipient} = send;
  const text = send.recipientText;
  const [savedOpen, setSavedOpen] = useState(false);
  const [draft, setDraft] = useState(null);
  const next = useAfterDismiss();
  // With an address of another network in the field the lists are of the first network.
  const {saved, own} = recipient;
  const listed = saved.some(e => e.address === text) || own.some(o => o.address === text);
  const lists = !text || listed;
  const scan = (take, onText) => {
    Keyboard.dismiss();
    scanFor({take, onText});
    navigation.navigate(ROUTES.SCAN);
  };
  // Once the coin is chosen, a request for another coin does not fit. A request gives more than its address: all of
  // it becomes the payment.
  const scanRecipient = () => {
    let found;
    const take = (raw, state) => {
      found = recipientFromCode(raw, {source: send.bound ? send.source : null, state});
      const {request} = found;
      if (request && !send.assets.some(a => a.id === request.coinId && a.ready.some(s => canReach(s, request.address)))) {
        const {ticker} = currencyDisplay(request.coinId);
        found = {problem: {message: `This request asks for ${ticker}. You have none that you can send now.`}};
      }
      return found;
    };
    scan(take, value => (found.request ? send.takeRequest(found.request) : send.setRecipient(value)));
  };
  const scanBook = kept => {
    setDraft(null);
    next.after('draft', () => scan((raw, state) => recipientFromCode(raw, {state}), value => setDraft({...kept, address: value})));
  };
  const go = () => {
    Keyboard.dismiss();
    navigation.navigate(ROUTES.AMOUNT);
  };
  const more = advancedMenu(send.source, () => navigation.navigate(ROUTES.ADVANCED));
  const nobody = text && !recipient.checking && send.source && !canReach(send.source, text) && !recipient.problem;
  const typing = useTypingRoom();
  const button = <ValuButton label="Continue" onPress={go} disabled={!recipient.canContinue || !send.source || Boolean(nobody)} loading={recipient.checking} style={wide} testID="transfer-continue" />;
  return (
    <TransferPage
      title="Transfer"
      mode={typing ? undefined : mode}
      onMode={setMode}
      onClose={onClose}
      more={more}
      footer={typing ? undefined : button}
      testID="transfer-recipient">
      <RecipientField text={text} onChange={send.setRecipient} recipient={send.source ? recipient : NO_COIN(text)} route={entry.coinId ? send.route : null} onScan={scanRecipient} />
      {lists ? (
        <>
          {saved.length ? (
            <SectionTitle action={saved.length > SHOWN ? `See all ${saved.length}` : 'Manage'} onAction={() => setSavedOpen(true)} testID="transfer-saved-open">
              Saved
            </SectionTitle>
          ) : null}
          {saved.length ? <SavedRows entries={saved.slice(0, SHOWN)} chosen={text} onPick={e => send.setRecipient(e.address)} /> : null}
          {own.length ? <SectionTitle>Your addresses</SectionTitle> : null}
          {own.length ? <OwnRows own={own} chosen={text} onPick={o => send.setRecipient(o.address)} /> : null}
        </>
      ) : recipient.state === 'valid' ? (
        <View style={styles.found}>
          <RadioMark on />
          <View style={styles.fill}>
            <RecipientPill title={labelOf(text, recipient.address) ?? recipient.name ?? recipient.address} sub={labelOf(text, recipient.address) ? recipient.name ?? recipient.address : null} verusId={isName(recipient.name)} testID="transfer-found" />
          </View>
        </View>
      ) : null}
      {!lists && recipient.canSave ? (
        <View style={styles.save}>
          <Chip leading={<LineIcon name="book" size={20} />} label="Save to address book" onPress={() => setDraft({label: '', address: text})} testID="transfer-save" />
        </View>
      ) : null}
      {typing ? <View style={styles.inline}>{button}</View> : null}
      <SavedSheet
        visible={savedOpen}
        onClose={() => setSavedOpen(false)}
        onDismiss={() => next.dismissed('saved')}
        entries={saved}
        chosen={text}
        onPick={e => {
          send.setRecipient(e.address);
          setSavedOpen(false);
        }}
        onEdit={value => {
          setSavedOpen(false);
          next.after('saved', () => setDraft(value));
        }}
      />
      <AddressSheet draft={draft} onChange={setDraft} onClose={() => setDraft(null)} onScan={scanBook} onDismiss={() => next.dismissed('draft')} onChanged={recipientMoved} />
    </TransferPage>
  );
}

// No coin of the wallet can pay this address (or nothing holds funds).
const NO_COIN = text => ({state: text ? 'invalid' : 'empty', problem: text ? {message: 'This address is for coins you don’t hold.'} : null, checking: false});

export const wide = {alignSelf: 'stretch'};
// "Advanced form" (V01): for a coin that can convert or leave its network.
export const advancedMenu = (source, onPress) => (source && /^(vrpc|eth|erc20)/.test(source.channel) ? {icon: 'more', label: 'More options', items: [{label: 'Advanced form', icon: 'form', onPress}]} : undefined);

const styles = StyleSheet.create({
  found: {marginTop: 16, flexDirection: 'row', gap: 12, alignItems: 'center'},
  fill: {flex: 1},
  inline: {marginTop: 16},
  save: {marginTop: 16, marginLeft: 40, alignItems: 'flex-start'},
});
