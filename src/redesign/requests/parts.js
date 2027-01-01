// The shared parts of every request sheet, taken out of the built Share Request
// (credentials/ShareRequest.js, which uses them too; DESIGN.md, "Request sheets"). A type builds its page
// from these parts only, so every request has one look: who asks, the heading, the ID that answers,
// cards of rows, facts, an amount, a notice, and the states (loading, a problem, no fitting ID).
import React, {Children, useContext, useEffect, useRef, useState} from 'react';
import {ReactReduxContext} from 'react-redux';
import {AccessibilityInfo, ActivityIndicator, Platform, Pressable, StyleSheet, View} from 'react-native';
import {Text, TEXT_FIELD_LABEL, TextInput, useStacked} from '../components/Text';
import Icon from '../components/Icon';
import CopyButton from '../components/CopyButton';
import ValuButton from '../components/ValuButton';
import {rippleClip, rowInCard, useRipples} from '../components/press';
import {radius, type} from '../theme/tokens';
import {themedStyles, useColors} from '../theme/theme';
import {ProfileIcon, ProfilePhoto} from '../accounts/AccountUi';
import {profileShown} from '../accounts/accountList';
import {useProfileLook} from '../state/profileLook';
import {breakAtDots} from '../credentials/breakableId';
import {FieldGroup, useShownProblem} from '../credentials/sheetKeyboard';
import {signedAtText} from '../credentials/shareFields';
import {exactParts, piecesOf} from './exactText';
import {midSentence} from './words';

// The rows of a card (styles.rows).
const CARD_SIDE = 16;
const ROW = rowInCard(CARD_SIDE);

const initialOf = name => (name || '?').charAt(0).toUpperCase();

// ---- Who asks ---------------------------------------------------------------------------------

// The result of the signature check, in words. Only a request that passed every check is 'valid': it shows
// as the lock alone, and a screen reader says the words. 'unsigned': an invoice or a link that carries no
// signature. 'invalid': the signature check failed; no name is shown then.
export const SIGNATURE = {valid: 'Signature valid', unsigned: 'Not signed', invalid: 'Signature not valid'};

// A pill with the tile, the name, and the lock of a valid signature (else the words of the check). With onPress a tap
// opens the Requester page (chevron); in the confirm and result sheets it is plain (no sheet on a
// sheet).
export function RequesterPill({name, onPress, signature = 'valid', testID = 'request-requester'}) {
  const {RIPPLE} = useRipples();
  const styles = useStyles();
  const words = SIGNATURE[signature];
  const spoken = `${name}, ${midSentence(words)}`;
  // A valid signature says nothing but the lock.
  const valid = signature === 'valid';
  // Large system text: the name needs the width ("VRSCTEST@" broke inside). The marks stand beside the second
  // line, or, with none, one above the other.
  const stacked = useStacked();
  const beside = stacked && !valid;
  const marks = (
    <>
      {valid ? <Icon name="lockSmall" /> : null}
      {onPress ? <Icon name="chevronRightSmall" /> : null}
    </>
  );
  const state = valid ? null : <Text style={[type.caption, stacked && styles.flex, signature === 'invalid' ? styles.errorText : styles.muted]}>{words}</Text>;
  const content = (
    <>
      <View style={styles.requesterTile}>
        <Text style={[type.label, styles.text]}>{signature === 'invalid' ? '?' : initialOf(name)}</Text>
      </View>
      <View style={styles.flex}>
        {/* Who asks is safety information: the whole name, on more lines when it is long. */}
        <Text style={[type.label, styles.text]}>{breakAtDots(name)}</Text>
        {beside ? (
          <View style={styles.requesterState}>
            {state}
            {marks}
          </View>
        ) : (
          state
        )}
      </View>
      {beside ? null : stacked ? <View style={styles.requesterMarks}>{marks}</View> : marks}
    </>
  );
  if (!onPress) {
    return (
      <View style={styles.requester} accessible accessibilityLabel={spoken} testID={testID}>
        {content}
      </View>
    );
  }
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={spoken}
      accessibilityHint="Shows who asks"
      android_ripple={RIPPLE}
      style={[rippleClip, styles.requester]}
      testID={testID}>
      {content}
    </Pressable>
  );
}

// The Requester page, one level down: only what the wallet knows from the request. A row with no data
// is left out. signer: {identityID, systemID, systemName, sigtime}. extra: more rows ({label, value}).
export function RequesterPage({name, signature = 'valid', signer, destination, extra = [], testID = 'request-requester-rows'}) {
  const styles = useStyles();
  const s = signer ?? {};
  const rows = [
    s.identityID ? {label: 'ID address', value: s.identityID} : null,
    signedAtText(s.sigtime) ? {label: 'Signed', value: signedAtText(s.sigtime)} : null,
    s.systemName && s.systemName !== s.systemID ? {label: 'Network', value: s.systemName} : null,
    destination?.host ? {label: 'The answer goes to', value: destination.host} : null,
    ...extra,
  ].filter(Boolean);
  return (
    <>
      <View style={styles.requesterHead}>
        <View style={[styles.requesterTile, styles.requesterTileLarge]}>
          <Text style={[type.titleSmall, styles.text]}>{initialOf(name)}</Text>
        </View>
        <Text style={[type.titleSmall, styles.text, styles.center]} accessibilityLabel={signature === 'valid' ? `${name}, signature valid` : name}>
          {breakAtDots(name)}
        </Text>
        {signature === 'valid' ? null : <Text style={[type.body, styles.muted]}>{SIGNATURE[signature]}</Text>}
      </View>
      {rows.length ? <FactsCard copy rows={rows} testID={testID} /> : null}
      <Text style={[type.body, styles.muted]}>
        {signature === 'valid' ? 'Valu Wallet checked the signature of this request.' : 'This request has no signature, so Valu Wallet cannot check who made it.'}
      </Text>
    </>
  );
}

// ---- Heading ----------------------------------------------------------------------------------

// "Request: <what>", and one line under it when there is something to add.
export function Heading({title, body, titleTestID = 'request-headline', bodyTestID = 'request-summary'}) {
  const styles = useStyles();
  return (
    <View style={styles.headline}>
      <Text style={[type.titleSmall, styles.text]} accessibilityRole="header" accessibilityLabel={title} testID={titleTestID}>
        {breakAtDots(title)}
      </Text>
      {body ? (
        <Text style={[type.body, styles.muted]} accessibilityLabel={body} testID={bodyTestID}>
          {breakAtDots(body)}
        </Text>
      ) : null}
    </View>
  );
}

// ---- The ID that answers ----------------------------------------------------------------------

// The open profile (photo, name, icon), read once from the store: a sheet does not outlive a profile
// switch (the session check at the tap). No store (unit tests): null.
export function useOpenProfile() {
  const active = useContext(ReactReduxContext)?.store?.getState?.()?.authentication?.activeAccount ?? null;
  const look = useProfileLook(active?.accountHash ?? null);
  return active ? profileShown({id: active.id, accountHash: active.accountHash}, look) : null;
}

// The profile photo, the profile name, the ID that signs the answer, and the profile icon. One screen
// reader element (identity.spoken: its words in that sentence, when it is no name). verb: what the ID does ("Share as", "Sign in as"). onPress: more than one ID fits,
// a tap opens the choice page.
export function IdRow({identity, verb = 'Answer as', onPress, testID = 'request-id'}) {
  const {RIPPLE} = useRipples();
  const styles = useStyles();
  const profile = useOpenProfile();
  const named = !!profile?.name && profile.name !== identity.name;
  const spoken = `${verb} ${identity.spoken ?? identity.name}${named ? `, profile ${profile.name}` : ''}`;
  // Large system text: the names go under the pictures, at full width.
  const stacked = useStacked();
  const photo = <ProfilePhoto size={40} uri={profile?.photo ?? null} name={profile?.name ?? identity.name} />;
  const names = (
    <View style={!stacked && styles.flex}>
      <Text style={[type.label, styles.text]}>{named ? profile.name : breakAtDots(identity.name)}</Text>
      {named ? (
        // The ID that signs shows whole, on more lines when it is long.
        <Text style={[type.bodySmall, styles.muted]}>{breakAtDots(identity.name)}</Text>
      ) : null}
    </View>
  );
  const marks = (
    <>
      {profile?.icon ? <ProfileIcon icon={profile.icon} size={32} /> : null}
      {onPress ? <Icon name="chevronRightSmall" /> : null}
    </>
  );
  const content = stacked ? (
    <>
      <View style={styles.idPictures}>
        {photo}
        <View style={styles.flex} />
        {marks}
      </View>
      {names}
    </>
  ) : (
    <>
      {photo}
      {names}
      {marks}
    </>
  );
  if (!onPress) {
    return (
      <View style={[styles.idRow, stacked && styles.idStacked]} accessible accessibilityLabel={spoken} testID={testID}>
        {content}
      </View>
    );
  }
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={spoken}
      accessibilityHint="Shows your other IDs that can answer"
      android_ripple={RIPPLE}
      style={[rippleClip, styles.idRow, stacked && styles.idStacked]}
      testID={testID}>
      {content}
    </Pressable>
  );
}

// One choice of a list (an ID, a currency): a radio with a soft fill, a full outline and a check.
// disabled: it cannot be picked; `detail` then says why, in full.
export function Choice({label, detail, selected, disabled = false, onPress, testID}) {
  const {RIPPLE} = useRipples();
  const styles = useStyles();
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="radio"
      accessibilityState={{checked: selected, disabled}}
      accessibilityLabel={[label, detail].filter(Boolean).join(', ')}
      testID={testID}
      android_ripple={RIPPLE}
      style={[rippleClip, styles.choice, selected && styles.choiceSelected]}>
      <View style={styles.flex}>
        <Text style={[type.label, disabled ? styles.muted : styles.text]} numberOfLines={1} ellipsizeMode="middle">
          {breakAtDots(label)}
        </Text>
        {detail ? (
          <Text style={[type.caption, styles.muted]} numberOfLines={disabled ? undefined : 1}>
            {detail}
          </Text>
        ) : null}
      </View>
      {selected ? <Icon name="checkDisc" /> : null}
    </Pressable>
  );
}

// ---- Cards ------------------------------------------------------------------------------------

// A card of rows with a line between them. Empty children are left out.
export function RowsCard({children, testID}) {
  const styles = useStyles();
  return (
    <View style={[rippleClip, styles.rows]} testID={testID}>
      {Children.toArray(children).map((child, index) => (
        // The line is a view of its own: a view around some rows only made these rows differ for a screen reader.
        <React.Fragment key={child.key ?? index}>
          {index > 0 ? <View style={styles.rowDivider} /> : null}
          {child}
        </React.Fragment>
      ))}
    </View>
  );
}

const LONG_TOKEN = /\S{18,}/;
// Only a value that is one long word (an address, a hash) is shortened. A sentence with a long name in it wraps: cut in
// the middle it would lose its meaning. So does the name of an ID ("TestBob.antafri.VRSCTEST@"), at its dots.
const isLongToken = text => typeof text === 'string' && /^\S{17,}[^\s@]$/.test(text);
// Android draws the end of a text that is shortened in the middle past its box, so the last letters of an address were cut
// at the edge of the card. An address (i and R: 34 characters) needs no shortening: it takes one line, or two on a small phone.
const isCut = text => isLongToken(text) && !(Platform.OS === 'android' && text.length <= 40);
const lineLimit = (text, open) => (!open && isCut(text) ? 1 : undefined);
const wrapped = text => (isLongToken(text) ? text : breakAtDots(text));

// The disc colours of a row: a thing that happens or leaves, a key or a lock, a risk, a quiet fact.
const DISC = {action: 'actionReceive', key: 'actionSell', warning: 'discWarning', quiet: 'discQuiet', share: 'actionBuy'};

// One thing that happens or leaves the phone: a 32 round tile, the label, the value under it, and a
// word at the right ("Required", "High risk"). A long value with no spaces shows on one line,
// shortened in the middle; a tap shows it in full. `sub`: the exact value when the row shows a
// friendly word for it. onPress: opens a page one level down (chevron). One screen reader element.
// whole: a page that shows data to check: the value always shows in full. copy: a long value has the copy
// button.
export function InfoRow({icon = 'lockSmall', tone = 'action', label, value, sub, whole = false, copy = false, word, wordTone, onPress, hint = 'Shows details', testID = 'request-row'}) {
  const colors = useColors();
  const {RIPPLE} = useRipples();
  const styles = useStyles();
  const [open, setOpen] = useState(false);
  // Large system text (130 % and up): the word goes under the value, so the value keeps the width.
  const stacked = useStacked();
  const wordText = word ? <Text style={[type.bodySmall, wordTone === 'warning' ? styles.warningText : styles.muted]}>{word}</Text> : null;
  const long = !onPress && !whole && (isCut(value) || isCut(sub));
  const spoken = [label, value, sub, word ? word.toLowerCase() : null].filter(Boolean).join(', ');
  const press = onPress ?? (long ? () => setOpen(o => !o) : undefined);
  const copies = copy && !onPress && (LONG_TOKEN.test(value ?? '') || (!!sub && LONG_TOKEN.test(sub)));
  const row = (
    // No `disabled` on a row that does not expand: a screen reader would read it as dimmed.
    <Pressable
      onPress={press}
      accessible
      accessibilityRole={press ? 'button' : 'text'}
      accessibilityLabel={spoken}
      accessibilityHint={onPress ? hint : long ? (open ? 'Shortens the value' : 'Shows the full value') : undefined}
      android_ripple={press ? RIPPLE : undefined}
      style={[rippleClip, styles.infoRow, copies ? [styles.flex, ROW.left] : ROW.both]}
      testID={testID}>
      <View style={[styles.disc, {backgroundColor: colors[DISC[tone] ?? DISC.action]}]}>
        <Icon name={icon} size={20} color={colors.textOnAccent} />
      </View>
      <View style={styles.infoText}>
        <Text style={[type.label, styles.text]}>{breakAtDots(label)}</Text>
        {value ? (
          <Text style={[type.body, styles.muted]} numberOfLines={lineLimit(value, !long || open)} ellipsizeMode="middle">
            {wrapped(value)}
          </Text>
        ) : null}
        {sub ? (
          <Text style={[type.caption, styles.muted]} numberOfLines={lineLimit(sub, !long || open)} ellipsizeMode="middle">
            {wrapped(sub)}
          </Text>
        ) : null}
        {stacked ? wordText : null}
      </View>
      {stacked ? null : wordText}
      {onPress ? <Icon name="chevronRightSmall" /> : null}
    </Pressable>
  );
  return copies ? <WithCopy label={label} value={exactOf(value, sub)}>{row}</WithCopy> : row;
}

// One fact: the label at the left, the value at the right. A long value with no spaces (a hex ID, an
// i-address, an ID name) shows on its own line under the label, shortened in the middle; a tap shows it
// in full. `sub`: a second line (the i-address under an identity's name). `note`: a sentence under it.
// Large system text (useStacked, 130 % and up): a short value goes on its own line under the label,
// at full width. Side by side, the value had less than half the row and broke inside a word.
// copy: a page one level down: a long value (an address, an ID, a hash) has the copy button.
export function FactRow({label, value, sub, note, noteTestID, copy = false}) {
  const {RIPPLE} = useRipples();
  const styles = useStyles();
  const [open, setOpen] = useState(false);
  const stacked = useStacked();
  const long = LONG_TOKEN.test(value) || (!!sub && LONG_TOKEN.test(sub));
  // Only a value that a tap opens is cut.
  const opens = isCut(value) || isCut(sub);
  if (!long && !sub) {
    return (
      <View style={stacked ? styles.factStacked : styles.fact}>
        <Text style={[type.body, styles.muted, !stacked && styles.factLabel]}>{label}</Text>
        <Text style={[type.bodyStrong, styles.text, !stacked && styles.factValue]}>{value}</Text>
      </View>
    );
  }
  const row = (
    // No `disabled` on a row that does not expand: a screen reader would read it as dimmed.
    <Pressable
      onPress={opens ? () => setOpen(o => !o) : undefined}
      accessible
      accessibilityRole={opens ? 'button' : 'text'}
      accessibilityLabel={[label, value, sub, note].filter(Boolean).join(', ')}
      accessibilityHint={opens ? (open ? 'Shortens the value' : 'Shows the full value') : undefined}
      android_ripple={opens ? RIPPLE : undefined}
      style={[rippleClip, styles.factStacked, copy && long ? [styles.flex, ROW.left] : ROW.both]}>
      <Text style={[type.body, styles.muted]}>{label}</Text>
      <Text style={[type.bodyStrong, styles.text]} numberOfLines={lineLimit(value, open)} ellipsizeMode="middle">
        {wrapped(value)}
      </Text>
      {sub ? (
        <Text style={[type.caption, styles.muted]} numberOfLines={lineLimit(sub, open)} ellipsizeMode="middle">
          {wrapped(sub)}
        </Text>
      ) : null}
      {note ? (
        <Text style={[type.caption, styles.muted]} testID={noteTestID}>
          {note}
        </Text>
      ) : null}
    </Pressable>
  );
  return copy && long ? <WithCopy label={label} value={exactOf(value, sub)}>{row}</WithCopy> : row;
}

// The exact text of a row: the address under a name, else the value itself.
const exactOf = (value, sub) => (sub && LONG_TOKEN.test(sub) ? sub : value);
// A row with a copy button beside it, so that a screen reader has both.
function WithCopy({label, value, children}) {
  const styles = useStyles();
  return (
    <View style={styles.withCopy}>
      {children}
      <CopyButton value={value} label={midSentence(label)} testID="request-copy" />
    </View>
  );
}

// A card of facts: [{label, value, sub}]. Fee, total, network. copy: see FactRow.
export function FactsCard({rows, copy = false, testID = 'request-facts'}) {
  const list = (rows || []).filter(Boolean);
  if (!list.length) return null;
  return (
    <RowsCard testID={testID}>
      {list.map(r => (
        <FactRow key={r.label} copy={copy} {...r} />
      ))}
    </RowsCard>
  );
}

// ---- Amount and notice --------------------------------------------------------------------------

// The amount of a payment or a claim: a label, the number with its currency, and one line under it.
export function Amount({label = 'Amount', value, unit, note, testID = 'request-amount'}) {
  const styles = useStyles();
  return (
    <View style={styles.amount} accessible accessibilityLabel={[`${label} ${value} ${unit}`, note].filter(Boolean).join(', ')} testID={testID}>
      <Text style={[type.body, styles.muted]}>{label}</Text>
      <View style={styles.amountLine}>
        <Text style={[type.display, styles.text]}>{value}</Text>
        <Text style={[type.titleSmall, styles.text]}>{unit}</Text>
      </View>
      {note ? <Text style={[type.body, styles.muted]}>{note}</Text> : null}
    </View>
  );
}

// A sentence the user must read before the tap, with an optional action ({label, onPress, testID}).
export function Notice({text, action, alert = null, testID = 'request-notice'}) {
  const styles = useStyles();
  const [box, words] = useShownProblem(alert);
  return (
    <View ref={box} collapsable={false} style={styles.notice} testID={testID} accessibilityLiveRegion="polite">
      <Text ref={words} style={[type.body, styles.text]} accessibilityLabel={text}>
        {breakAtDots(text)}
      </Text>
      {action ? <ValuButton label={action.label} variant="subtle" onPress={action.onPress} testID={action.testID} /> : null}
    </View>
  );
}

// A whole text of the requester, or bytes as hex (mono), in a card. A character that shows nothing or
// moves text is drawn as a mark in the warning colour ("[U+202E]", exactText.js), so the text on the
// screen is the text that is there.
export function ExactText({text, mono = false, testID = 'request-exact-text'}) {
  const styles = useStyles();
  return (
    <View style={styles.notice} testID={testID}>
      {piecesOf(text).map((piece, i) => (
        <Text key={i} style={[type.body, mono ? styles.mono : styles.text]}>
          {exactParts(mono ? piece : piece.replace(/\n$/, '')).map((p, j) => (p.mark ? <Text key={j} style={[type.bodyStrong, styles.warningText]}>{p.text}</Text> : p.text))}
        </Text>
      ))}
    </View>
  );
}

// The button at the end of a page one level down: the user read the page and goes on ("I checked
// this"). It is under the content, not pinned, so a long page is scrolled first.
export function PageButton({label, onPress, testID = 'request-page-button'}) {
  return <ValuButton label={label} variant="accent" onPress={onPress} testID={testID} />;
}

// ---- A name field ------------------------------------------------------------------------------

// No autocorrect and no spell check: a name stays as it was typed (onboarding/screens/CreateValuId.js).
const NO_AUTOFILL = Platform.select({
  ios: {textContentType: 'none', autoCorrect: false, spellCheck: false},
  default: {autoComplete: 'off', importantForAutofill: 'no', autoCorrect: false, spellCheck: false, keyboardType: 'visible-password'},
});
const NAME_TONE = {quiet: 'muted', good: 'goodText', bad: 'errorText'};

// A name with the rest of its ID behind it (".club@"), and one line under it that says the state in
// words. tone: 'quiet', 'good' or 'bad'. mark: 'busy', 'good', 'bad' or null (at the end of the field).
export function NameField({label, value, onChangeText, tail, placeholder, message, tone = 'quiet', mark, maxLength, onSubmit, disabled = false, testID = 'request-name'}) {
  const colors = useColors();
  const styles = useStyles();
  const stacked = useStacked();
  const input = useRef(null);
  const [focused, setFocused] = useState(false);
  // A long parent name, or large text: the tail goes on a line of its own, never cut off.
  const under = stacked || (tail ?? '').length > 18;
  const tailText = tail ? (
    <Text style={[type.bodyLarge, styles.muted, !under && styles.tail]} testID={`${testID}-tail`}>
      {tail}
    </Text>
  ) : null;
  // VoiceOver: a result is said once while the focus stays in the field (TalkBack reads the live region).
  const said = tone === 'quiet' ? '' : message;
  useEffect(() => {
    if (Platform.OS === 'ios' && said) AccessibilityInfo.announceForAccessibility?.(said);
  }, [said]);
  return (
    <FieldGroup style={styles.nameGroup}>
      <Text {...TEXT_FIELD_LABEL} style={[type.label, styles.text]}>
        {label}
      </Text>
      {/* The whole field takes the tap. Not a stop of its own: the input inside is. */}
      <Pressable
        onPress={() => input.current?.focus()}
        accessible={false}
        importantForAccessibility="no"
        style={[styles.nameField, focused && styles.nameFocused, tone === 'bad' && styles.nameBad]}>
        <View style={[styles.nameText, under && styles.nameUnder]}>
          <TextInput
            ref={input}
            value={value}
            onChangeText={onChangeText}
            editable={!disabled}
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
            onSubmitEditing={onSubmit}
            maxLength={maxLength}
            placeholder={placeholder}
            placeholderTextColor={colors.textPlaceholder}
            autoCapitalize="none"
            returnKeyType="done"
            submitBehavior="blurAndSubmit"
            selectionColor={colors.accent}
            cursorColor={colors.accent}
            accessibilityLabel={tail ? `${label}, ends with ${tail}` : label}
            style={[type.bodyLarge, styles.nameInput, under && styles.nameInputUnder]}
            testID={testID}
            {...NO_AUTOFILL}
          />
          {tailText}
        </View>
        <View style={styles.nameMark}>
          {mark === 'busy' ? <ActivityIndicator size="small" color={colors.text} /> : mark ? <Icon name={mark === 'good' ? 'rowCheck' : 'rowWarning'} size={24} color={mark === 'good' ? colors.success : colors.error} /> : null}
        </View>
      </Pressable>
      <Text style={[type.bodySmall, styles[NAME_TONE[tone]]]} accessibilityLiveRegion="polite" accessibilityRole={tone === 'bad' ? 'alert' : undefined} testID={`${testID}-message`}>
        {message}
      </Text>
    </FieldGroup>
  );
}

// ---- States -----------------------------------------------------------------------------------

export function LoadingState({testID = 'request-loading'}) {
  const colors = useColors();
  return <ActivityIndicator color={colors.text} accessibilityLabel="Loading" testID={testID} />;
}

// The one look of every page that has no answer: refused, expired, offline, not supported, no
// fitting ID, reply not delivered, result not known (requests/problems.js has the words). The buttons
// are in the footer of the sheet.
export function ProblemState({title, text, children, testID = 'request-problem'}) {
  const styles = useStyles();
  return (
    <View style={styles.problem} testID={testID} accessibilityLiveRegion="polite">
      <Icon name="shieldAlertYellow" />
      <Text style={[type.title, styles.text]} accessibilityRole="header">
        {title}
      </Text>
      <Text style={[type.body, styles.muted]} accessibilityLabel={text}>
        {breakAtDots(text)}
      </Text>
      {children}
    </View>
  );
}

// A send error, pinned above the button of the page.
export function SheetError({children, testID = 'request-error'}) {
  const styles = useStyles();
  return children ? (
    <Text style={[type.body, styles.sendError]} accessibilityLiveRegion="polite" testID={testID}>
      {children}
    </Text>
  ) : null;
}

const useStyles = themedStyles(colors => ({
  flex: {flex: 1},
  text: {color: colors.text},
  muted: {color: colors.textSecondary},
  errorText: {color: colors.error},
  warningText: {color: colors.highlight},
  goodText: {color: colors.success},
  center: {textAlign: 'center'},
  // The requester pill (Figma item row): 58 high, padding 8 12 8 8, 1 px light line, radius 20, no
  // fill; on the first page the whole pill is the touch target.
  requester: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 58,
    paddingVertical: 8,
    paddingLeft: 8,
    paddingRight: 12,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
  },
  requesterState: {flexDirection: 'row', alignItems: 'center', gap: 12},
  requesterMarks: {alignItems: 'center', gap: 8},
  requesterTile: {width: 40, height: 40, borderRadius: 12, backgroundColor: colors.surfaceRaised, alignItems: 'center', justifyContent: 'center'},
  requesterTileLarge: {width: 56, height: 56, borderRadius: 14},
  requesterHead: {alignItems: 'center', gap: 8},
  headline: {gap: 4},
  // The ID that answers: photo, names, profile icon (Figma: no card, 16 at the sides).
  idRow: {flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, minHeight: 48},
  idStacked: {flexDirection: 'column', alignItems: 'stretch', gap: 8},
  idPictures: {flexDirection: 'row', alignItems: 'center', gap: 12},
  choice: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 14,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
  },
  choiceSelected: {backgroundColor: colors.fillChosenAccent, borderColor: colors.accent},
  rows: {borderRadius: radius.lg, backgroundColor: colors.fillSubtle, paddingHorizontal: CARD_SIDE},
  rowDivider: {height: StyleSheet.hairlineWidth, backgroundColor: colors.border},
  // A row in the Figma request form: a 32 round tile, label and value, a word at the right.
  infoRow: {flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 14, minHeight: 64},
  disc: {width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center'},
  infoText: {flex: 1, gap: 2},
  fact: {flexDirection: 'row', alignItems: 'flex-start', gap: 16, paddingVertical: 12},
  factStacked: {gap: 4, paddingVertical: 12},
  withCopy: {flexDirection: 'row', alignItems: 'center', gap: 12},
  factLabel: {flexShrink: 0, maxWidth: '45%'},
  factValue: {flex: 1, textAlign: 'right'},
  amount: {gap: 4},
  // The number and its currency wrap at a large text size.
  amountLine: {flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', gap: 8},
  notice: {gap: 12, padding: 16, borderRadius: radius.md, backgroundColor: colors.fillSubtle},
  // Bytes: the system's monospace, as the addresses of a transaction (money/TxSheet.js).
  mono: {color: colors.text, fontFamily: Platform.select({ios: 'Menlo', default: 'monospace'})},
  // The name field (DESIGN.md Text field: the field fill, a 3:1 edge, blue when focused).
  nameGroup: {gap: 8},
  nameField: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minHeight: 56,
    paddingLeft: 16,
    paddingRight: 14,
    borderRadius: radius.md,
    backgroundColor: colors.fillField,
    borderWidth: 1,
    borderColor: colors.borderField,
  },
  nameFocused: {borderColor: colors.accent},
  nameBad: {borderColor: colors.error},
  nameText: {flex: 1, flexDirection: 'row', alignItems: 'center'},
  nameUnder: {flexDirection: 'column', alignItems: 'stretch', paddingBottom: 12},
  // The input is as wide as its text, so the tail stands right behind the name.
  nameInput: {color: colors.text, flexShrink: 1, minWidth: 24, paddingVertical: 12, paddingHorizontal: 0},
  nameInputUnder: {paddingBottom: 0},
  tail: {flexShrink: 0},
  nameMark: {width: 24, height: 24, alignItems: 'center', justifyContent: 'center'},
  problem: {gap: 12, alignItems: 'flex-start'},
  // width: in the Android button row the message keeps a line of its own, above the buttons.
  sendError: {color: colors.error, textAlign: 'center', width: '100%'},
}));
