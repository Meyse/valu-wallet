// Import 02 - Choose a way (Paper p-2-0): a sheet with a grabber over Welcome. A swipe down, a tap
// on the backdrop or Back closes it.
// With cloud backup (Paper "Import 02 - Choose a way"): the large light tile "From iCloud" (Android:
// "From Google Drive"), the rows "Recovery phrase" and "Private key", and the small tiles Scan QR and
// From NFC chip. Without cloud ("Alternative - Import 02 - Choose a way, without cloud"): the large
// light tile is "Recovery phrase", then the row "Private key" and the same two small tiles.
// (Paper had one "Import phrase" choice for words or key; two choices since Max, 2026-12-17.)
// The tiles are shared with the backup sheet (BackupWaySheet).
import React from 'react';
import {ActivityIndicator, Pressable, View} from 'react-native';
import {Text, useStacked} from '../../components/Text';
import {SheetFrame} from '../../components/Sheet';
import Icon from '../../components/Icon';
import {radius, type} from '../../theme/tokens';
import {themedStyles, useColors} from '../../theme/theme';
import {pressedStyle, rippleClip, useRipples} from '../../components/press';

export function SmallTile({icon, label, onPress, testID}) {
  const {RIPPLE} = useRipples();
  const styles = useStyles();
  const stacked = useStacked();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      testID={testID}
      android_ripple={RIPPLE}
      style={({pressed}) => [rippleClip, styles.small, stacked && styles.smallStacked, pressedStyle(pressed, styles.smallPressed)]}>
      <Icon name={icon} />
      <Text style={[type.label, styles.smallLabel]}>{label}</Text>
    </Pressable>
  );
}

// pending: the tap is being checked (Backup: the cloud check); a spinner in place of the chevron,
// and no second tap.
export function BigTile({icon, title, body, onPress, testID, pending = false}) {
  const colors = useColors();
  const {RIPPLE_ON_PRIMARY} = useRipples();
  const styles = useStyles();
  return (
    <Pressable
      onPress={pending ? undefined : onPress}
      accessibilityRole="button"
      accessibilityLabel={`${title}. ${body}`}
      accessibilityState={{busy: pending}}
      testID={testID}
      android_ripple={RIPPLE_ON_PRIMARY}
      style={({pressed}) => [rippleClip, styles.big, pending && styles.bigPressed, pressedStyle(pressed, styles.bigPressed)]}>
      <View style={styles.bigTop}>
        <Icon name={icon} />
        {pending ? <ActivityIndicator color={colors.textOnPrimary} testID={`${testID}-pending`} /> : <Icon name="chevronDark" />}
      </View>
      <View style={styles.bigTexts}>
        <Text style={[type.titleSmall, styles.bigTitle]}>{title}</Text>
        <Text style={[type.body, styles.bigBody]}>{body}</Text>
      </View>
    </Pressable>
  );
}

// Paper: the 72-high dark row with the icon at the left (Import 02, "Import phrase").
// danger: a destructive action (Edit profile, Remove photo): the title and the icon in the error red.
export function RowTile({icon, title, body, onPress, testID, danger = false}) {
  const colors = useColors();
  const {RIPPLE} = useRipples();
  const styles = useStyles();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${title}. ${body}`}
      testID={testID}
      android_ripple={RIPPLE}
      style={({pressed}) => [rippleClip, styles.rowTile, pressedStyle(pressed, styles.smallPressed)]}>
      <Icon name={icon} size={danger ? 28 : undefined} color={danger ? colors.error : undefined} />
      <View style={styles.rowTexts}>
        <Text style={[type.label, danger ? styles.dangerLabel : styles.smallLabel]}>{title}</Text>
        <Text style={[type.body, styles.rowBody]}>{body}</Text>
      </View>
    </Pressable>
  );
}

// The two small tiles side by side. Large system text (components/Text.js, STACK_SCALE): one above
// the other, so a label keeps whole words (accessibility rule 6).
export function SmallTileRow({children}) {
  const sheetStyles = useSheetStyles();
  const styles = useStyles();
  const stacked = useStacked();
  return <View style={[sheetStyles.row, stacked && styles.rowStacked]}>{children}</View>;
}

// Words and key are two choices (Max, 2026-12-17): a private key no longer hides behind the phrase
// screen. 24 words is the Verus standard; the phrase screen has a link for 12.
const PHRASE = {title: 'Recovery phrase', body: '24 words'};
const KEY = {title: 'Private key', body: 'One long code'};

// cloud: null for the sheet without cloud, else {title, body} of the cloud tile.
export default function ImportWaySheet({visible, onClose, onChoose, cloud = null}) {
  const styles = useStyles();
  return (
    <SheetFrame visible={visible} onClose={onClose} grabber cardStyle={styles.card} testID="import-way-sheet">
      <WaySheetTitle>Recover your profile</WaySheetTitle>
      {cloud ? (
        <>
          <BigTile
            icon="cloudDark"
            title={cloud.title}
            body={cloud.body}
            onPress={() => onChoose('cloud')}
            testID="import-way-cloud"
          />
          <RowTile icon="wayPaper" {...PHRASE} onPress={() => onChoose('phrase')} testID="import-way-phrase" />
        </>
      ) : (
        <BigTile icon="wayPhrase" {...PHRASE} onPress={() => onChoose('phrase')} testID="import-way-phrase" />
      )}
      <RowTile icon="wayKey" {...KEY} onPress={() => onChoose('key')} testID="import-way-key" />
      <SmallTileRow>
        <SmallTile icon="wayQr" label="Scan QR" onPress={() => onChoose('qr')} testID="import-way-qr" />
        <SmallTile icon="wayNfc" label="From NFC chip" onPress={() => onChoose('nfc')} testID="import-way-nfc" />
      </SmallTileRow>
    </SheetFrame>
  );
}

// The visible title of a sheet of choices (Max, 2026-12-14): the first element, a header.
export function WaySheetTitle({children}) {
  const sheetStyles = useSheetStyles();
  return (
    <Text style={[type.titleSmall, sheetStyles.title]} accessibilityRole="header">
      {children}
    </Text>
  );
}

export const useSheetStyles = themedStyles(colors => ({
  card: {padding: 12, gap: 8},
  // In line with the text of the tiles. The space above and below is that of "Select account"
  // (32 from the handle, 24 to the first tile; measured on iOS 2026-12-14).
  title: {color: colors.text, paddingHorizontal: 16, paddingTop: 12, paddingBottom: 12},
  row: {flexDirection: 'row', gap: 8},
}));

const useStyles = themedStyles(colors => ({
  card: {padding: 12, gap: 8},
  big: {
    minHeight: 124,
    padding: 16,
    borderRadius: radius.md,
    backgroundColor: colors.primary,
    justifyContent: 'space-between',
  },
  bigPressed: {opacity: 0.85},
  bigTop: {flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center'},
  bigTexts: {gap: 4},
  bigTitle: {color: colors.textOnPrimary},
  bigBody: {color: colors.textOnPrimaryQuiet},
  rowStacked: {flexDirection: 'column'},
  small: {
    flex: 1,
    minHeight: 104,
    padding: 16,
    borderRadius: radius.md,
    backgroundColor: colors.fillTile,
    borderWidth: 1,
    borderColor: colors.borderTile,
    justifyContent: 'space-between',
  },
  // Stacked: the tile takes the height of its content, not a share of the row.
  smallStacked: {flexGrow: 0, flexShrink: 0, flexBasis: 'auto'},
  smallPressed: {backgroundColor: colors.fillTilePressed},
  smallLabel: {color: colors.text},
  dangerLabel: {color: colors.error},
  rowTile: {
    minHeight: 72,
    padding: 16,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderRadius: radius.md,
    backgroundColor: colors.fillTile,
    borderWidth: 1,
    borderColor: colors.borderTile,
  },
  rowTexts: {gap: 2, flexShrink: 1},
  rowBody: {color: colors.textSecondary},
}));
