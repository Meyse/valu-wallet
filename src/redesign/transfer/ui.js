// The small parts of Send and Convert (the approved mockups, idea B): cards, rows, chips, messages.
import React from 'react';
import {ActivityIndicator, Pressable, StyleSheet, View} from 'react-native';
import {Text, TEXT_FIELD_LABEL, TextInput, stackStyles, useStacked} from '../components/Text';
import {pressedStyle, rippleClip, useRipples} from '../components/press';
import {GradientOutline} from '../accounts/AccountUi';
import {CoinAvatar} from '../money/parts';
import {fonts, type} from '../theme/tokens';
import {themedStyles, useColors} from '../theme/theme';
import LineIcon from './icons';

export const HIDDEN = '***';

// A currency, or anything with {logoId, badgeTicker}.
export function Logo({of, size = 36}) {
  const colors = useColors();
  return <CoinAvatar look={{logoId: of?.logoId, badgeTicker: of?.badgeTicker}} size={size} ringColor={colors.surface} />;
}

export function Disc({icon, size = 36, color = 'text'}) {
  const styles = useStyles();
  return (
    <View style={[styles.disc, {width: size, height: size, borderRadius: size / 2}]}>
      <LineIcon name={icon} size={Math.round(size * 0.6)} color={color} />
    </View>
  );
}

// The mark of a row that can be chosen: a ring, or a filled one with a check.
export function RadioMark({on}) {
  const styles = useStyles();
  return <View style={[styles.radio, on && styles.radioOn]}>{on ? <LineIcon name="check" size={18} color="textOnAccent" /> : null}</View>;
}

export function Card({children, style, testID}) {
  const styles = useStyles();
  return (
    <View style={[styles.card, style]} testID={testID}>
      {children}
    </View>
  );
}

// "Saved   Manage"
export function SectionTitle({children, action, onAction, testID}) {
  const styles = useStyles();
  return (
    <View style={styles.section}>
      <Text style={[type.bodyStrong, styles.quiet, styles.shrink]} accessibilityRole="header">
        {children}
      </Text>
      {action ? <TextButton label={action} onPress={onAction} testID={testID} /> : null}
    </View>
  );
}

export function TextButton({label, onPress, testID, accessibilityLabel, center = false}) {
  const {RIPPLE} = useRipples();
  const styles = useStyles();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      hitSlop={8}
      testID={testID}
      android_ripple={RIPPLE}
      style={({pressed}) => [rippleClip, styles.textButton, center && styles.selfCenter, pressedStyle(pressed, styles.pressed)]}>
      <Text style={[type.bodyStrong, styles.link, center && styles.center]}>{label}</Text>
    </Pressable>
  );
}

// One row of a list. leading: a node. title, sub at the left; value, valueSub at the right. mark: undefined, or
// whether the row is the chosen one (a ring at the end when `radio`). checked: whether it is the chosen one of a list
// whose rows bring their own ring in `leading`. chevron: it opens more.
export function ListRow({leading, title, tag, sub, value, valueSub, chosen = false, radio = false, checked, chevron = false, disabled = false, first = false, onPress, label, testID}) {
  const {RIPPLE} = useRipples();
  const styles = useStyles();
  const stacked = useStacked();
  const texts = (
    <View style={stacked ? stackStyles.part : styles.rowTexts}>
      <Text style={[styles.rowTitle, styles.text]}>
        {title}
        {tag ? <Text style={[type.caption, styles.good]}>{`  ${tag}`}</Text> : null}
      </Text>
      {sub ? <Text style={[type.caption, styles.quiet]}>{sub}</Text> : null}
    </View>
  );
  const right = value ? (
    <View style={stacked ? stackStyles.part : styles.rowRight}>
      <Text style={[styles.rowTitle, styles.text, !stacked && styles.end]}>{value}</Text>
      {valueSub ? <Text style={[type.caption, styles.quiet, !stacked && styles.end]}>{valueSub}</Text> : null}
    </View>
  ) : null;
  const body = (
    <>
      {!first && !chosen ? <View style={styles.rowLine} /> : null}
      {leading}
      {stacked ? (
        <View style={styles.rowTexts}>
          {texts}
          {right}
        </View>
      ) : (
        <>
          {texts}
          {right}
        </>
      )}
      {radio ? <RadioMark on={chosen} /> : chosen ? <LineIcon name="check" size={20} color="accent" /> : chevron ? <LineIcon name="chev" size={18} color="textSecondary" /> : null}
    </>
  );
  const name = label ?? [title, tag, sub, value, valueSub].filter(Boolean).join(', ');
  if (!onPress && !disabled) {
    return (
      <View style={styles.row} accessible accessibilityLabel={name} testID={testID}>
        {body}
      </View>
    );
  }
  return (
    <Pressable
      onPress={disabled ? undefined : onPress}
      accessibilityRole={radio || checked != null ? 'radio' : 'button'}
      accessibilityLabel={name}
      accessibilityState={radio || checked != null ? {checked: checked ?? chosen, disabled} : {selected: chosen, disabled}}
      testID={testID}
      android_ripple={disabled ? undefined : RIPPLE}
      style={({pressed}) => [rippleClip, styles.row, chosen && styles.rowChosen, disabled && styles.off, !disabled && pressedStyle(pressed, styles.pressed)]}>
      {body}
    </Pressable>
  );
}

// "From   Main address v": a label and its value on one line of a card. icon 'cd': it opens a choice.
export function Line({label, note, value, tone, icon, onPress, busy = false, action = false, first = false, spoken, testID}) {
  const {RIPPLE} = useRipples();
  const styles = useStyles();
  const colors = useColors();
  const stacked = useStacked();
  const body = (
    <>
      {first ? null : <View style={styles.lineRule} />}
      <Text style={[type.body, styles.quiet, stacked ? null : styles.shrink]}>
        {label}
        {note ? ` ${note}` : ''}
      </Text>
      <View style={[styles.lineValue, stacked && styles.lineValueStacked]}>
        {busy ? <ActivityIndicator size="small" color={colors.textSecondary} /> : null}
        {value ? <Text style={[type.bodyStrong, styles.shrink, stacked ? null : styles.end, action ? styles.link : toneStyle(styles, tone)]}>{value}</Text> : null}
        {icon ? <LineIcon name={icon} size={18} color="textSecondary" /> : null}
      </View>
    </>
  );
  const name = spoken ?? [label, note, busy ? 'loading' : value].filter(Boolean).join(', ');
  const box = [styles.line, stacked && styles.lineStacked, onPress && styles.lineTap];
  if (!onPress) {
    return (
      <View style={box} accessible accessibilityLabel={name} testID={testID}>
        {body}
      </View>
    );
  }
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={name} testID={testID} android_ripple={RIPPLE} style={({pressed}) => [rippleClip, box, pressedStyle(pressed, styles.pressed)]}>
      {body}
    </Pressable>
  );
}
const toneStyle = (styles, tone) => (tone === 'danger' ? styles.bad : tone === 'warning' ? styles.warn : styles.text);

// A fact of Review: an icon, the label above the value, and what is at the end. loud: a larger value (the total).
export function FactRow({icon, label, value, tone, note, end, loud = false, onPress, first = false, spoken, children, testID}) {
  const {RIPPLE} = useRipples();
  const styles = useStyles();
  const body = (
    <>
      {first ? null : <View style={styles.factRule} />}
      {icon ? <LineIcon name={icon} color="textSecondary" /> : null}
      <View style={styles.rowTexts}>
        <Text style={[type.caption, styles.quiet]}>{label}</Text>
        {value ? <Text style={[loud ? type.titleSmall : type.bodyStrong, toneStyle(styles, tone)]}>{value}</Text> : children}
      </View>
      {note ? <Text style={[type.body, styles.quiet]}>{note}</Text> : null}
      {onPress ? <LineIcon name="chev" size={18} color="textSecondary" /> : end}
    </>
  );
  const name = spoken ?? [label, value, note].filter(Boolean).join(', ');
  if (!onPress) {
    // With something to press at its end the row itself is no element of its own.
    return (
      <View style={styles.fact} {...(end ? null : {accessible: true, accessibilityLabel: name})} testID={testID}>
        {body}
      </View>
    );
  }
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={name} testID={testID} android_ripple={RIPPLE} style={({pressed}) => [rippleClip, styles.fact, pressedStyle(pressed, styles.pressed)]}>
      {body}
    </Pressable>
  );
}

// kind: 'error' | 'warning' | 'info'. A new one is announced (Android: the live region; iOS: ErrorText's way).
export function Message({kind = 'error', children, busy = false, style, testID}) {
  const styles = useStyles();
  const colors = useColors();
  // Large text needs the whole width: the colour and the words say enough without the picture.
  const stacked = useStacked();
  if (!children) return null;
  const color = kind === 'error' ? 'error' : kind === 'warning' ? 'highlight' : 'textSecondary';
  return (
    <View style={[styles.message, stacked && styles.messageWide, style]} accessible accessibilityRole={kind === 'info' ? undefined : 'alert'} accessibilityLabel={String(children)} accessibilityLiveRegion="polite" testID={testID}>
      {busy ? <ActivityIndicator size="small" color={colors.textSecondary} /> : stacked ? null : <LineIcon name={kind === 'warning' ? 'warn' : 'info'} size={18} color={color} />}
      <Text style={[type.bodySmall, styles.messageText, kind === 'error' ? styles.bad : kind === 'warning' ? styles.warn : styles.quiet]}>{children}</Text>
    </View>
  );
}

// Who gets it. verusId: a name of a VerusID has the coloured edge of the Valu ID. spoken: in place of a short
// address, the whole one for a screen reader.
export function RecipientPill({title, sub, icon = 'person', verusId = false, spoken, onPress, testID}) {
  const {RIPPLE} = useRipples();
  const styles = useStyles();
  const body = (
    <>
      <Disc icon={icon} size={32} />
      <View style={styles.rowTexts}>
        <Text style={[type.body, styles.text]} numberOfLines={1} ellipsizeMode="middle">
          {title}
        </Text>
        {sub ? <Text style={[type.caption, styles.quiet]}>{sub}</Text> : null}
      </View>
    </>
  );
  // Over the pill, not in it: the pill cuts its ripple at its edge, and would cut the ring too.
  const ring = verusId ? <GradientOutline radius={29} width={3} /> : null;
  const box = [styles.pill, !verusId && styles.pillEdge];
  const name = ['To', ...(spoken ? [spoken, icon === 'scan' ? sub : null] : [title, sub])].filter(Boolean).join(', ');
  if (!onPress) {
    return (
      <View style={box} accessible accessibilityLabel={name} testID={testID}>
        {body}
        {ring}
      </View>
    );
  }
  return (
    <View>
      <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={name} accessibilityHint="Changes the recipient" testID={testID} android_ripple={RIPPLE} style={({pressed}) => [rippleClip, box, pressedStyle(pressed, styles.pressed)]}>
        {body}
      </Pressable>
      {ring}
    </View>
  );
}

// A round-ended button with a soft fill: a coin, "Save to address book", MAX. low: on a page with little height.
export function Chip({label, leading, trailing, onPress, small = false, low = false, disabled = false, accessibilityLabel, testID}) {
  const {RIPPLE} = useRipples();
  const styles = useStyles();
  return (
    <Pressable
      onPress={disabled ? undefined : onPress}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{disabled}}
      hitSlop={small ? 12 : 4}
      testID={testID}
      android_ripple={disabled ? undefined : RIPPLE}
      style={({pressed}) => [rippleClip, styles.chip, small && styles.chipSmall, low && styles.chipLow, disabled && styles.off, !disabled && pressedStyle(pressed, styles.pressed)]}>
      {leading}
      <Text style={[small ? styles.chipSmallText : type.bodyStrong, styles.text, styles.shrink]}>{label}</Text>
      {trailing}
    </Pressable>
  );
}

export function SearchField({value, onChangeText, label, testID}) {
  const styles = useStyles();
  const colors = useColors();
  return (
    <View style={styles.search}>
      <LineIcon name="search" size={20} color="textSecondary" />
      <TextInput
        value={value}
        onChangeText={onChangeText}
        placeholder={label}
        placeholderTextColor={colors.textPlaceholder}
        accessibilityLabel={label}
        autoCapitalize="none"
        autoCorrect={false}
        returnKeyType="search"
        selectionColor={colors.accent}
        cursorColor={colors.accent}
        style={[type.body, styles.input]}
        testID={testID}
      />
      {value ? <IconButton icon="x" label="Clear search" onPress={() => onChangeText('')} /> : null}
    </View>
  );
}

// inText: next to a small text, whose line keeps its height.
export function IconButton({icon, label, onPress, color = 'text', size = 22, inText = false, testID}) {
  const {RIPPLE_ICON} = useRipples();
  const styles = useStyles();
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label} hitSlop={4} testID={testID} android_ripple={RIPPLE_ICON} style={({pressed}) => [styles.iconButton, inText && styles.iconInText, pressedStyle(pressed, styles.pressed)]}>
      <LineIcon name={icon} size={size} color={color} />
    </Pressable>
  );
}

// A field with its label inside, above the text ("Advanced", "Add address", the custom fee).
export function LabelField({label, value, onChangeText, end, unit, error, hint, hintKind = 'info', multiline = false, inputProps, onPress, placeholder, testID}) {
  const {RIPPLE} = useRipples();
  const styles = useStyles();
  const colors = useColors();
  const [focused, setFocused] = React.useState(false);
  const input = React.useRef(null);
  const text = onChangeText ? (
    <TextInput
      ref={input}
      value={value}
      onChangeText={onChangeText}
      placeholder={placeholder}
      placeholderTextColor={colors.textPlaceholder}
      accessibilityLabel={label}
      autoCapitalize="none"
      autoCorrect={false}
      multiline={multiline}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      selectionColor={colors.accent}
      cursorColor={colors.accent}
      style={[type.bodyStrong, styles.fieldInput, multiline && styles.fieldMemo]}
      testID={testID}
      {...inputProps}
    />
  ) : (
    <Text style={[type.bodyStrong, value ? styles.text : styles.quiet]}>{value || placeholder}</Text>
  );
  const box = [styles.field, {borderColor: error ? colors.error : focused ? colors.accent : colors.borderField}];
  const inside = (
    <>
      <View style={styles.rowTexts}>
        <Text {...(onChangeText ? TEXT_FIELD_LABEL : null)} style={[type.caption, styles.quiet]}>
          {label}
        </Text>
        {text}
      </View>
      {unit ? <Text style={[type.caption, styles.quiet]}>{unit}</Text> : null}
      {end}
    </>
  );
  return (
    <View style={styles.fieldGroup}>
      {onPress ? (
        <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={[label, value || placeholder].filter(Boolean).join(', ')} testID={testID} android_ripple={RIPPLE} style={({pressed}) => [rippleClip, box, pressedStyle(pressed, styles.pressed)]}>
          {inside}
        </Pressable>
      ) : (
        <View style={box}>{inside}</View>
      )}
      {error ? <Message>{error}</Message> : hint ? hintKind === 'plain' ? <Text style={[type.bodySmall, styles.quiet, styles.hint]}>{hint}</Text> : <Message kind={hintKind}>{hint}</Message> : null}
    </View>
  );
}

// A line that stands for a value that is not there yet.
export function Skeleton({width = 130, height = 14}) {
  const styles = useStyles();
  return <View style={[styles.skeleton, {width, height, borderRadius: height / 2}]} accessible accessibilityLabel="Loading" />;
}

export function Paragraph({title, children}) {
  const styles = useStyles();
  return (
    <View style={styles.paragraph}>
      {title ? <Text style={[type.bodyStrong, styles.text]}>{title}</Text> : null}
      <Text style={[styles.reading, styles.quiet]}>{children}</Text>
    </View>
  );
}

const useStyles = themedStyles(colors => ({
  text: {color: colors.text},
  quiet: {color: colors.textSecondary},
  link: {color: colors.link},
  good: {color: colors.successSoft},
  warn: {color: colors.highlight},
  bad: {color: colors.error},
  shrink: {flexShrink: 1},
  end: {textAlign: 'right'},
  center: {textAlign: 'center'},
  selfCenter: {alignSelf: 'center'},
  pressed: {opacity: 0.7},
  off: {opacity: 0.5},
  disc: {backgroundColor: colors.fillIconButton, alignItems: 'center', justifyContent: 'center'},
  radio: {width: 28, height: 28, borderRadius: 14, borderWidth: 1, borderColor: colors.textSecondary, alignItems: 'center', justifyContent: 'center'},
  radioOn: {backgroundColor: colors.accentFill, borderColor: colors.accentFill},
  card: {borderRadius: 20, backgroundColor: colors.fillSubtle, overflow: 'hidden'},
  section: {flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8, paddingHorizontal: 4, paddingTop: 20, paddingBottom: 8},
  textButton: {minHeight: 32, justifyContent: 'center', paddingHorizontal: 8, marginHorizontal: -8, borderRadius: 16, maxWidth: '100%'},
  row: {flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 60, paddingVertical: 10, paddingHorizontal: 16},
  rowLine: {position: 'absolute', top: 0, left: 60, right: 16, height: StyleSheet.hairlineWidth, backgroundColor: colors.border},
  rowChosen: {backgroundColor: colors.fillChosenAccent, borderRadius: 20, borderWidth: 1, borderColor: colors.accent, paddingHorizontal: 15, paddingVertical: 9},
  rowTexts: {flex: 1, minWidth: 0},
  rowTitle: {fontFamily: fonts.semibold, fontSize: 15, lineHeight: 20},
  rowRight: {alignItems: 'flex-end', flexShrink: 1, maxWidth: '55%'},
  line: {flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, minHeight: 42, paddingLeft: 12, paddingRight: 12, paddingVertical: 6},
  lineTap: {minHeight: 48, paddingRight: 6},
  lineStacked: {flexDirection: 'column', alignItems: 'flex-start', gap: 2},
  lineRule: {position: 'absolute', top: 0, left: 12, right: 12, height: StyleSheet.hairlineWidth, backgroundColor: colors.border},
  lineValue: {flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 6, flexShrink: 1, flexGrow: 1},
  lineValueStacked: {alignSelf: 'stretch', justifyContent: 'space-between'},
  fact: {flexDirection: 'row', alignItems: 'center', gap: 16, minHeight: 60, paddingVertical: 12, paddingHorizontal: 16},
  factRule: {position: 'absolute', top: 0, left: 16, right: 16, height: StyleSheet.hairlineWidth, backgroundColor: colors.border},
  message: {flexDirection: 'row', alignItems: 'flex-start', gap: 8, paddingHorizontal: 12, paddingTop: 10},
  messageWide: {paddingHorizontal: 0},
  messageText: {flex: 1, lineHeight: 18},
  pill: {flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 58, paddingHorizontal: 14, paddingVertical: 8, borderRadius: 29},
  pillEdge: {borderWidth: 1, borderColor: colors.border},
  chip: {flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 40, borderRadius: 20, paddingVertical: 4, paddingHorizontal: 10, backgroundColor: colors.fillIconButton, maxWidth: '100%'},
  chipSmall: {minHeight: 24, paddingVertical: 2, paddingHorizontal: 10, borderRadius: 12},
  chipLow: {minHeight: 36},
  chipSmallText: {fontFamily: fonts.semibold, fontSize: 12, lineHeight: 16},
  search: {flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 48, borderRadius: 24, paddingHorizontal: 14, backgroundColor: colors.fillIconButton, marginBottom: 12},
  input: {flex: 1, color: colors.text, padding: 0, minHeight: 44},
  iconButton: {width: 40, height: 40, alignItems: 'center', justifyContent: 'center'},
  iconInText: {marginVertical: -11, marginLeft: -4},
  fieldGroup: {marginBottom: 8},
  field: {flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 58, borderWidth: 1, borderRadius: 20, paddingVertical: 8, paddingHorizontal: 14},
  fieldInput: {color: colors.text, padding: 0, minHeight: 22},
  fieldMemo: {minHeight: 60, textAlignVertical: 'top'},
  hint: {paddingHorizontal: 14, paddingTop: 6},
  skeleton: {backgroundColor: colors.fillIconButton, marginVertical: 2},
  paragraph: {gap: 2, paddingHorizontal: 4},
  reading: {fontFamily: fonts.regular, fontSize: 15, lineHeight: 22},
}));
