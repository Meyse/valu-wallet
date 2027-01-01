// The credential that answers a share request and every field of it that leaves the wallet: the parts that
// Share Request (ShareRequest.js) and the share step of a request with more steps (requests/share) draw.
// Presentation only: the fields come from sharedFields() in shareResponse.js.
import React, {useState} from 'react';
import {Image, Pressable, StyleSheet, View} from 'react-native';
import {Text} from '../components/Text';
import Icon from '../components/Icon';
import {rippleClip, rowInCard, useRipples} from '../components/press';
import {radius, type} from '../theme/tokens';
import {themedStyles} from '../theme/theme';
import {FactRow, InfoRow} from '../requests/parts';
import {midSentence} from '../requests/words';
import {leafValueKind, plainFactShown, plainTypeWord} from './credentialFormat';
import {CredentialTile} from './HomeRequests';
import {jpegHasLocationData} from './photoMetadata';
import {fieldsWord} from './shareFields';
import {confirmSentence} from './shareResponse';

// A search value of a plain fact (an age, real human) as the sheet shows it ("21+", "Yes"), never the
// raw "true" (display only: the request is matched with the value it holds).
export const plainCriterion = c => (c?.text != null && plainFactShown(c.text, c.key) != null ? {...c, text: plainFactShown(c.text, c.key)} : c);

// The last row of the first page: every field, one level down.
const CARD_SIDE = 16;
const ROW = rowInCard(CARD_SIDE);
function AllFieldsRow({count, onPress}) {
  const {RIPPLE} = useRipples();
  const styles = useStyles();
  const label = `All ${fieldsWord(count)}`;
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint="Shows every field that is sent"
      android_ripple={RIPPLE}
      style={[rippleClip, styles.moreRow, ROW.both]}
      testID="share-all-fields">
      <Text style={[type.body, styles.text, styles.flex]}>{label}</Text>
      <Icon name="chevronRightSmall" />
    </Pressable>
  );
}

// A binary field that leaves the wallet: an image as the picture; other data as its type and size,
// with the exact bytes as hex on a second line (shortened; a tap shows it in full).
function BinaryRow({label, bytes, mimetype}) {
  const styles = useStyles();
  // An image the decoder cannot show: the bytes as hex, as for other data.
  const [broken, setBroken] = useState(false);
  const size = `${bytes?.length ?? 0} bytes`;
  // The photo is signed, so its metadata cannot be removed: say what it holds (also when it cannot be
  // shown).
  const location = mimetype === 'image/jpeg' && jpegHasLocationData(bytes) ? 'This photo contains location data.' : null;
  if (!broken && bytes && typeof mimetype === 'string' && mimetype.startsWith('image/')) {
    return (
      <View style={styles.dataRowStacked} testID="share-binary-image">
        <Text style={[type.body, styles.muted]}>{label}</Text>
        <Image source={{uri: `data:${mimetype};base64,${bytes.toString('base64')}`}} style={styles.binaryImage} accessibilityIgnoresInvertColors accessibilityLabel={label} onError={() => setBroken(true)} />
        <Text style={[type.caption, styles.muted]}>{`${mimetype}, ${size}`}</Text>
        {location ? (
          <Text style={[type.caption, styles.muted]} testID="share-photo-location">
            {location}
          </Text>
        ) : null}
      </View>
    );
  }
  return <FactRow label={label} value={`${mimetype || 'Data'}, ${size}`} sub={bytes ? bytes.toString('hex') || '(empty)' : null} note={location} noteTestID="share-photo-location" />;
}

// One field that leaves the wallet, as a row of a list. A friendly word (an ID's name, the type's
// plain word, an age leaf as "21+") shows with the exact value sent on a second line. Other values
// show exactly as sent: the leaves have no boolean data type, so the text "false" is not shown as "No".
// asked: the first page (the Figma row form; required: "Required" for a field the request names); else a
// row of "All fields". nameOf(iAddress, system) -> the name of an ID; system: the chain of the item.
function FieldRow({f, divided, asked = false, required = false, nameOf, system}) {
  const styles = useStyles();
  if (f.bytes !== undefined) {
    return (
      <View style={divided && styles.rowDivider}>
        <BinaryRow label={f.label} bytes={f.bytes} mimetype={f.mimetype} />
      </View>
    );
  }
  const kind = leafValueKind(f.leafKey);
  const friendly = kind === 'identity' ? nameOf(f.value, system) : kind === 'type' ? plainTypeWord(f.value) : plainFactShown(f.value, f.leafKey) ?? f.value;
  // Age and Real human are plain facts: no raw "true" under them (the bytes sent do not change).
  const differs = friendly !== f.value && plainFactShown(f.value, f.leafKey) == null;
  return (
    <View style={divided && styles.rowDivider}>
      {asked ? (
        <InfoRow tone="share" label={f.label} value={friendly} sub={differs ? f.value : null} word={required ? 'Required' : null} testID="share-asked-row" />
      ) : (
        <FactRow label={f.label} value={friendly} sub={differs ? f.value : null} />
      )}
    </View>
  );
}

// The credential as a small row (the thing that leaves the phone). One row per matching item; with more
// than one, the selected row has a soft fill and a full outline.
export function CredentialRows({candidates, chosen, onPick, nameOf}) {
  const {RIPPLE} = useRipples();
  const styles = useStyles();
  return candidates.map(c => {
    const selected = c.id === chosen?.id;
    const pickable = candidates.length > 1;
    const issuer = c.card.issuer ? `Issued by ${nameOf(c.card.issuer.iAddress, c.signatureData?.systemID, c.card.issuer.name)}` : '';
    return (
      <Pressable
        key={c.id}
        onPress={() => onPick(c.id)}
        disabled={!pickable}
        accessibilityRole={pickable ? 'radio' : undefined}
        accessibilityState={pickable ? {checked: selected} : undefined}
        accessibilityLabel={`${c.card.name}${issuer ? `, ${midSentence(issuer)}` : ''}`}
        testID={`share-item-${c.id.slice(0, 8)}`}
        android_ripple={pickable ? RIPPLE : undefined}
        style={[rippleClip, pickable ? styles.choice : styles.item, pickable && selected && styles.choiceSelected]}>
        <CredentialTile colour={c.card.colour} logo={c.card.logo} logoImage={c.card.logoImage} title={c.card.name} />
        <View style={styles.flex}>
          <Text style={[type.label, styles.text]} numberOfLines={1}>
            {c.card.name}
          </Text>
          {issuer ? (
            <Text style={[type.caption, styles.muted]} numberOfLines={1} ellipsizeMode="middle">
              {issuer}
            </Text>
          ) : null}
        </View>
        {pickable ? selected ? <Icon name="checkDisc" /> : <View style={styles.pickEmpty} /> : null}
      </Pressable>
    );
  });
}

// A search key that is not sent still tells the requester something when the credential matches.
export function AlsoConfirms({ask, kindWord}) {
  const styles = useStyles();
  return ask.criteria
    .filter(c => !c.shared)
    .map(c => confirmSentence(plainCriterion(c), kindWord))
    .filter(Boolean)
    .map((sentence, i) => (
      <Text key={`confirms-${i}`} style={[type.caption, styles.text]} testID="share-confirms">
        {sentence}
      </Text>
    ));
}

// A request for some fields (partial): every one of them here. A whole credential: the personal fields,
// and every field one level down. count: all fields that leave.
export function FirstFields({fields, partial, count, onAll, nameOf, system}) {
  const styles = useStyles();
  return (
    <View style={[rippleClip, styles.rows]} testID={partial ? 'share-sent-fields' : 'share-first-fields'}>
      {fields.map((f, index) => (
        <FieldRow key={f.key} f={f} divided={index > 0} asked required={partial} nameOf={nameOf} system={system} />
      ))}
      {partial ? null : (
        <View style={fields.length > 0 && styles.rowDivider}>
          <AllFieldsRow count={count} onPress={onAll} />
        </View>
      )}
    </View>
  );
}

// All fields: every field that leaves the wallet, in groups (groupSentFields, shareFields.js).
export function FieldGroups({groups, nameOf, system}) {
  const styles = useStyles();
  return (
    <View style={styles.pageGroups} testID="share-sent-fields">
      {groups.map(g => (
        <View key={g.title} style={styles.fieldGroup}>
          <Text style={[type.label, styles.text]} accessibilityRole="header">
            {g.title}
          </Text>
          <View style={[rippleClip, styles.rows]}>
            {g.fields.map((f, index) => (
              <FieldRow key={f.key} f={f} divided={index > 0} nameOf={nameOf} system={system} />
            ))}
            {g.note ? (
              <View style={g.fields.length > 0 && styles.rowDivider} testID="share-salt-note">
                <Text style={[type.body, styles.muted, styles.noteRow]}>{g.note}</Text>
              </View>
            ) : null}
            {g.keyNote ? (
              // One screen reader element for both lines.
              <View
                style={[styles.keyNoteRow, (g.fields.length > 0 || !!g.note) && styles.rowDivider]}
                accessible
                accessibilityLabel={g.keyNote.kinds ? `${g.keyNote.title}. ${g.keyNote.kinds}` : g.keyNote.title}
                testID="share-key-note">
                <Text style={[type.body, styles.muted]}>{g.keyNote.title}</Text>
                {g.keyNote.kinds ? <Text style={[type.caption, styles.muted]}>{g.keyNote.kinds}</Text> : null}
              </View>
            ) : null}
          </View>
        </View>
      ))}
    </View>
  );
}

const useStyles = themedStyles(colors => ({
  flex: {flex: 1},
  text: {color: colors.text},
  muted: {color: colors.textSecondary},
  // The one credential that answers: a plain row (with more than one: the choice rows below).
  item: {flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 48},
  moreRow: {flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 48, paddingVertical: 12},
  pageGroups: {gap: 24},
  fieldGroup: {gap: 8},
  rows: {borderRadius: radius.lg, backgroundColor: colors.fillSubtle, paddingHorizontal: CARD_SIDE},
  rowDivider: {borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border},
  dataRowStacked: {gap: 4, paddingVertical: 12},
  // A row of "All fields" that is a sentence, not a field (the salt row).
  noteRow: {paddingVertical: 12},
  // The key data row: the same padding, with a smaller second line (the kinds).
  keyNoteRow: {paddingVertical: 12, gap: 2},
  binaryImage: {width: 112, height: 112, borderRadius: 8, resizeMode: 'contain'},
  choice: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 14,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
  },
  pickEmpty: {width: 24, height: 24, borderRadius: 12, borderWidth: 1.5, borderColor: colors.textMuted},
  choiceSelected: {backgroundColor: colors.fillChosenAccent, borderColor: colors.accent},
}));
