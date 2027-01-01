// The sheets about addresses: saved ones, "Add address", the own ones and "Someone else" of a conversion, the memo.
import React, {useEffect, useState} from 'react';
import {Keyboard, View} from 'react-native';
import {useSelector} from 'react-redux';
import {deleteAddressFromBook, saveAddressToBook, updateAddressInBook} from '../../actions/actions/addressBook/dispatchers/addressBook';
import {ADDRESS_TYPE as BOOK_TYPE, ADDRESS_TYPE_LABELS, detectAddressType} from '../../utils/constants/addressBook';
import {Text} from '../components/Text';
import {type} from '../theme/tokens';
import {themedStyles} from '../theme/theme';
import {ADDRESS_TYPE, addressTypeOf, checkMemo, shortAddress, useRecipient} from './engine';
import PartSheet from './PartSheet';
import RecipientField from './RecipientField';
import {Empty} from './sheets';
import {Card, Disc, IconButton, LabelField, ListRow, Logo, Message, Paragraph, SearchField, TextButton} from './ui';
import {ownTitle} from './words';

const SEARCH_FROM = 7;
export const isName = address => String(address ?? '').endsWith('@');

export function SavedRows({entries, chosen, onPick, chevron = false}) {
  return (
    <Card>
      {entries.map((e, i) => (
        <ListRow
          key={e.id ?? e.address}
          first={i === 0}
          leading={<Disc icon="person" />}
          title={e.label || shortAddress(e.address)}
          sub={e.label && e.label !== e.address ? shortAddress(e.address) : null}
          radio={!chevron}
          chevron={chevron}
          chosen={!chevron && e.address === chosen}
          onPress={() => onPick(e)}
          testID={`transfer-saved-${i}`}
        />
      ))}
    </Card>
  );
}

export function OwnRows({own, chosen, onPick, label}) {
  return (
    <Card>
      {own.map((o, i) => {
        const title = ownTitle(o, own);
        // The address under its name, never under itself.
        const sub = o.name || title === shortAddress(o.address) ? null : shortAddress(o.address);
        return (
          <ListRow
            key={o.address}
            first={i === 0}
            leading={o.name ? <Disc icon="person" /> : <Logo of={{logoId: /^0x/.test(o.address) ? 'ETH' : 'VRSC'}} />}
            title={title}
            sub={sub}
            label={[label, title, sub].filter(Boolean).join(', ')}
            radio
            chosen={o.address === chosen}
            onPress={() => onPick(o)}
            testID={`transfer-own-${i}`}
          />
        );
      })}
    </Card>
  );
}

// The type of an address for the address book, or null when it is no address. A text that looks like a Verus or
// an Ethereum address must be a right one: a typing mistake is never saved.
export const bookType = address => {
  const text = String(address ?? '').trim();
  const network = addressTypeOf(text);
  if (!network) return null;
  if (isName(text)) return BOOK_TYPE.VERUS_ID;
  const found = detectAddressType(text);
  if (network !== ADDRESS_TYPE.GENERIC) return found ?? BOOK_TYPE.OTHER_CRYPTO;
  return [BOOK_TYPE.VERUS_R, BOOK_TYPE.VERUS_I, BOOK_TYPE.ETHEREUM].includes(found) || /^0x/i.test(text) ? null : found;
};
export const bookAddressProblem = address => {
  const text = String(address ?? '').trim();
  if (!text || bookType(text)) return null;
  if (text.startsWith('@')) return 'Enter the name before the @.';
  return /^0x/i.test(text) ? 'Enter a valid Ethereum address.' : 'Enter a valid address or VerusID.';
};

// draft: null (closed), or {id, label, address}: an entry with an id is changed, without one it is new.
// onChanged(before, after): a saved entry has another address now, or none ('': it was removed).
export function AddressSheet({draft, onChange, onClose, onDismiss, onScan, onChanged}) {
  const book = useSelector(state => state.addressBook?.addresses);
  const accountHash = useSelector(state => state.authentication.activeAccount?.accountHash);
  const [shown, setShown] = useState(draft);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [removes, setRemoves] = useState(false);
  useEffect(() => {
    if (draft) setShown(draft);
    else {
      setRemoves(false);
      setBusy(false);
      setError(null);
    }
  }, [draft]);
  const {id, label = '', address = ''} = draft ?? shown ?? {};
  const kept = id ? book?.find(e => e.id === id) : null;
  const text = address.trim();
  const problem = bookAddressProblem(text);
  const kind = text && !problem ? ADDRESS_TYPE_LABELS[bookType(text)] ?? null : null;
  const change = next => {
    setError(null);
    onChange({...draft, ...next});
  };
  const changed = async (work, after) => {
    const before = kept?.address;
    await work;
    if (before != null && before !== after) onChanged?.(before, after);
  };
  const run = async (work, failed) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await work();
      onClose();
    } catch (e) {
      setError(failed);
      setBusy(false);
    }
  };
  const save = () => {
    const entry = {address: text, label: label.trim(), type: bookType(text)};
    run(() => (id ? changed(updateAddressInBook(id, entry, accountHash), text) : saveAddressToBook(entry, accountHash)), 'The address could not be saved. Try again.');
  };
  const remove = () => run(() => changed(deleteAddressFromBook(id, accountHash), ''), 'The address could not be removed. Try again.');
  const askRemove = () => {
    Keyboard.dismiss();
    setError(null);
    setRemoves(true);
  };
  // The question of the removal is a step of the same sheet (as "Remove profile" in accounts/).
  return (
    <PartSheet
      visible={draft != null}
      onClose={onClose}
      onDismiss={onDismiss}
      onBack={removes && !busy ? () => setRemoves(false) : undefined}
      step={removes ? 'remove' : 'edit'}
      title={removes ? `Remove ${kept?.label || shortAddress(kept?.address)}?` : id ? 'Edit address' : 'Add address'}
      buttons={
        removes
          ? [
              {label: 'Keep address', onPress: () => setRemoves(false), disabled: busy, testID: 'transfer-address-keep'},
              {label: 'Remove', variant: 'danger', onPress: remove, loading: busy, testID: 'transfer-address-remove-confirm'},
            ]
          : [
              {label: 'Save', onPress: save, loading: busy, disabled: !label.trim() || !text || problem != null, testID: 'transfer-address-save'},
              {label: 'Cancel', onPress: onClose, disabled: busy, testID: 'transfer-address-cancel'},
            ]
      }
      testID="transfer-address-sheet">
      {removes ? (
        <>
          <Paragraph>This removes the address from your address book.</Paragraph>
          <Message>{error}</Message>
        </>
      ) : (
        <>
          <LabelField label="Label" value={label} onChangeText={value => change({label: value})} inputProps={{autoCapitalize: 'words', editable: !busy, maxLength: 60}} testID="transfer-address-label" />
          <LabelField
            label="Address"
            value={address}
            onChangeText={value => change({address: value})}
            inputProps={{editable: !busy}}
            end={onScan ? <IconButton icon="scan" label="Scan QR code" onPress={() => onScan(draft)} /> : null}
            error={text.length > 9 || text.startsWith('@') ? problem : null}
            testID="transfer-address-address"
          />
          {kind ? <Good>{kind}</Good> : null}
          <Message>{error}</Message>
          {id ? <TextButton label="Remove this address" center onPress={askRemove} testID="transfer-address-remove" /> : null}
        </>
      )}
    </PartSheet>
  );
}

function Good({children}) {
  const styles = useStyles();
  return (
    <Text style={[type.bodySmall, styles.good]} accessibilityLiveRegion="polite">
      {`✓ ${children}`}
    </Text>
  );
}

// All saved addresses that this payment can go to. "Manage addresses": every entry of the book, to change or remove.
export function SavedSheet({visible, onClose, onDismiss, entries, chosen, onPick, onEdit}) {
  const book = useSelector(state => state.addressBook?.addresses) ?? [];
  const [manage, setManage] = useState(false);
  const [query, setQuery] = useState('');
  useEffect(() => {
    if (!visible) return;
    setManage(false);
    setQuery('');
  }, [visible]);
  const list = manage ? book : entries;
  const wanted = query.trim().toLowerCase();
  const found = list.filter(e => !wanted || [e.label, e.address].some(v => String(v ?? '').toLowerCase().includes(wanted)));
  return (
    <PartSheet
      visible={visible}
      onClose={onClose}
      onDismiss={onDismiss}
      onBack={manage ? () => setManage(false) : undefined}
      title={manage ? 'Manage addresses' : 'Saved addresses'}
      step={manage ? 'manage' : 'saved'}
      buttons={manage ? [{label: 'Add address', variant: 'subtle', onPress: () => onEdit({label: '', address: ''}), testID: 'transfer-saved-add'}] : [{label: 'Manage addresses', variant: 'subtle', onPress: () => setManage(true), testID: 'transfer-saved-manage'}]}
      testID="transfer-saved-sheet">
      {list.length >= SEARCH_FROM ? <SearchField value={query} onChangeText={setQuery} label="Search saved addresses" /> : null}
      {found.length ? <SavedRows entries={found} chosen={chosen} chevron={manage} onPick={manage ? e => onEdit({id: e.id, label: e.label ?? '', address: e.address}) : onPick} /> : <Empty>{list.length ? 'No matching addresses.' : 'No saved addresses for this network.'}</Empty>}
    </PartSheet>
  );
}

// "To" of a conversion: an own address, or someone else. scanned: the text that a scan read.
export function ToSheet({visible, onClose, onDismiss, convert, scanned, onScan}) {
  const styles = useStyles();
  const [step, setStep] = useState('own');
  const [text, setText] = useState('');
  useEffect(() => {
    if (!visible) return;
    const other = scanned ?? (convert.to && !convert.own.some(o => o.address === convert.to.text) ? convert.to.text : null);
    setStep(other || !convert.own.length ? 'else' : 'own');
    setText(other ?? '');
  }, [visible]); // eslint-disable-line react-hooks/exhaustive-deps -- each opening starts from what is chosen
  const recipient = useRecipient({text, source: convert.source, route: convert.route});
  const pick = to => {
    convert.setTo(to);
    onClose();
  };
  const other = step === 'else';
  return (
    <PartSheet
      visible={visible}
      onClose={onClose}
      onDismiss={onDismiss}
      onBack={other && convert.own.length ? () => setStep('own') : undefined}
      title={other ? 'Someone else' : 'To'}
      step={step}
      buttons={other ? [{label: 'Done', onPress: () => pick({text: text.trim()}), disabled: !recipient.canContinue, testID: 'transfer-to-done'}] : []}
      testID="transfer-to-sheet">
      {other ? (
        <>
          <RecipientField text={text} onChange={setText} recipient={recipient} route={convert.route} onScan={onScan} testID="transfer-to-else" />
          {recipient.saved.length ? (
            <View style={styles.saved}>
              <SavedRows entries={recipient.saved} chosen={text} onPick={e => setText(e.address)} />
            </View>
          ) : null}
        </>
      ) : (
        <>
          <OwnRows own={convert.own} chosen={convert.to?.text ?? convert.self?.address} label="You" onPick={o => pick(o.address === convert.self?.address ? null : {text: o.address})} />
          <Card style={styles.saved}>
            <ListRow first leading={<Disc icon="person" />} title="Someone else" sub="Type, paste, scan or saved" chevron onPress={() => setStep('else')} testID="transfer-to-someone" />
          </Card>
        </>
      )}
    </PartSheet>
  );
}

export function MemoSheet({visible, onClose, memo, onSave}) {
  const styles = useStyles();
  const [text, setText] = useState(memo);
  useEffect(() => {
    if (visible) setText(memo);
  }, [visible]); // eslint-disable-line react-hooks/exhaustive-deps -- each opening starts from the saved memo
  const check = checkMemo(text);
  return (
    <PartSheet
      visible={visible}
      onClose={onClose}
      title="Memo"
      buttons={[
        {
          label: 'Done',
          disabled: !check.valid,
          onPress: () => {
            onSave(text.trim());
            onClose();
          },
          testID: 'transfer-memo-done',
        },
      ]}
      testID="transfer-memo-sheet">
      <LabelField label="Only the recipient can read it." value={text} onChangeText={setText} multiline error={check.message} inputProps={{accessibilityLabel: 'Memo', autoCapitalize: 'sentences', autoCorrect: true}} testID="transfer-memo" />
      {check.near && check.valid ? (
        <Text style={[type.bodySmall, styles.left]} accessibilityLiveRegion="polite">
          {`${check.left} left`}
        </Text>
      ) : null}
    </PartSheet>
  );
}

const useStyles = themedStyles(colors => ({
  good: {color: colors.successSoft, paddingHorizontal: 14, paddingBottom: 8},
  saved: {marginTop: 14},
  left: {color: colors.textSecondary, textAlign: 'right', paddingHorizontal: 14},
}));
