// "To": the field for an address or a VerusID, with Paste, Scan and Clear, and what the check says.
import React, {useEffect, useRef, useState} from 'react';
import {Clipboard, Keyboard, Pressable, View} from 'react-native';
import {Text, TextInput} from '../components/Text';
import {type} from '../theme/tokens';
import {themedStyles, useColors} from '../theme/theme';
import {ADDRESS_TYPE, shortAddress} from './engine';
import {IconButton, Message, TextButton} from './ui';

// A half typed address is not a mistake yet: its error waits for a pause.
const TYPING_MS = 900;

// recipient: useRecipient. onChange(text). route: what it can take, for the placeholder.
export default function RecipientField({text, onChange, recipient, route, onScan, autoFocus = false, testID = 'transfer-to'}) {
  const colors = useColors();
  const styles = useStyles();
  const input = useRef(null);
  const alive = useRef(true);
  const [focused, setFocused] = useState(false);
  const [settled, setSettled] = useState(true);
  const [pasteError, setPasteError] = useState(null);
  useEffect(
    () => () => {
      alive.current = false;
    },
    [],
  );
  useEffect(() => {
    if (settled) return undefined;
    const timer = setTimeout(() => setSettled(true), TYPING_MS);
    return () => clearTimeout(timer);
  }, [text, settled]);
  const change = (value, typed) => {
    setPasteError(null);
    setSettled(!typed);
    onChange(value);
  };
  const paste = async () => {
    try {
      const value = String((await Clipboard.getString()) ?? '').trim();
      if (!alive.current) return;
      if (!value) setPasteError('The clipboard is empty.');
      else change(value, false);
    } catch (e) {
      if (alive.current) setPasteError('Clipboard content could not be read. Try again.');
    }
  };
  const problem = settled || !focused ? recipient.problem : null;
  const bad = Boolean(problem || pasteError);
  // A long address that is right shows its two ends; a tap edits it.
  const short = !focused && recipient.state === 'valid' && text.length > 24;
  const placeholder = route?.addressType === ADDRESS_TYPE.ETHEREUM ? 'Ethereum address' : route?.addressType === ADDRESS_TYPE.GENERIC ? 'Address' : 'Address or VerusID';
  return (
    <View>
      <View style={[styles.field, {borderColor: bad ? colors.error : colors.accent}]}>
        <Text style={[type.body, styles.quiet]} accessibilityElementsHidden importantForAccessibility="no">
          To
        </Text>
        {short ? (
          <Pressable style={styles.short} onPress={() => setFocused(true)} accessibilityRole="button" accessibilityLabel={`To, ${text}`} accessibilityHint="Edits the address" testID={`${testID}-short`}>
            <Text style={[type.body, styles.text]}>{shortAddress(text, 8)}</Text>
          </Pressable>
        ) : (
          <TextInput
            ref={input}
            value={text}
            onChangeText={value => change(value, true)}
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
            autoFocus={autoFocus || focused}
            placeholder={placeholder}
            placeholderTextColor={colors.textPlaceholder}
            accessibilityLabel="To"
            autoCapitalize="none"
            autoCorrect={false}
            spellCheck={false}
            returnKeyType="done"
            onSubmitEditing={Keyboard.dismiss}
            selectionColor={colors.accent}
            cursorColor={colors.accent}
            style={[type.body, styles.input]}
            testID={testID}
          />
        )}
        {text ? null : <TextButton label="Paste" onPress={paste} testID={`${testID}-paste`} />}
        {text ? <IconButton icon="x" size={20} label="Clear" onPress={() => change('', false)} testID={`${testID}-clear`} /> : onScan ? <IconButton icon="scan" size={24} label="Scan QR code" onPress={onScan} testID={`${testID}-scan`} /> : null}
      </View>
      {recipient.checking ? (
        <Message kind="info" busy>
          {text.includes('@') ? 'Checking VerusID…' : 'Checking address…'}
        </Message>
      ) : (
        <Message testID={`${testID}-error`}>{pasteError ?? problem?.message}</Message>
      )}
      {recipient.state === 'unavailable' && !recipient.checking ? (
        <View style={styles.retry}>
          <TextButton label="Try again" onPress={recipient.retry} testID={`${testID}-retry`} />
        </View>
      ) : null}
    </View>
  );
}

const useStyles = themedStyles(colors => ({
  text: {color: colors.text},
  quiet: {color: colors.textSecondary},
  field: {flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 56, borderRadius: 28, borderWidth: 1, paddingLeft: 20, paddingRight: 8},
  input: {flex: 1, minHeight: 48, padding: 0, color: colors.text},
  short: {flex: 1, minHeight: 48, justifyContent: 'center'},
  retry: {paddingLeft: 38, paddingTop: 4},
}));
