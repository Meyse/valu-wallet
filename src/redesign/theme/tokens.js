// Valu Wallet redesign tokens. Values come from DESIGN.md (Paper file "Valu Wallet").
// Components use these names, never hex literals. Colours: useColors and themedStyles (theme.js).
import {Platform} from 'react-native';

// The dark set: the app as it always was. A value here changes only with a decision of Max
// (theme/__tests__/darkUnchanged.test.js holds the values of 2026-12-24).
const dark = {
  surface: '#292929',
  surfaceCard: '#1F1F1F',
  surfaceRaised: '#3D3D3D',
  fillSubtle: '#00000052',
  fillField: '#00000052', // p-2-0 fields use the activity-row fill (flow note R03e)
  fillIconButton: '#FFFFFF1A',
  // Android back and close button: the soft round fill of Android 17 (DESIGN.md, Platform: Android).
  // A dark grey at 66 %: a light circle on the page (#383838 on #292929) that stays dark on the
  // bright onboarding gradient and the camera, so the white icon stays readable. Android only.
  fillBackButton: '#404040A8',
  tabbar: '#3C3C3CB3',
  tabActive: '#3F3F3F',
  text: '#FFFFFF',
  textSecondary: '#EBEBEB',
  textMuted: '#737373',
  textOnPrimary: '#3D3D3D',
  // Placeholder and zero amount: white at 47.5 % (design 40 %), the least that reaches 4.5:1 on the
  // lightest field fill (#0000000F).
  textPlaceholder: '#FFFFFF79',
  border: '#FFFFFF1A',
  borderOnLight: '#0000001A',
  borderSubtle: '#FFFFFF14',
  // Outline of a text field that has no other edge: white at 33 %, the least that reaches 3:1 on
  // the field fill and on surfaceCard.
  borderField: '#FFFFFF55',
  primary: '#FAFAFA',
  // Accent text, icons and outlines on dark: #1F89FA (design) lightened to reach 4.5:1 on surface.
  accent: '#2E91FA',
  // Fill of the accent button under white text: the same blue darkened to reach 4.5:1.
  accentFill: '#0573E9',
  success: '#42DF5E',
  successSoft: '#90F993',
  highlight: '#FFD56F',
  // The free Valu ID (Figma "Create a Valu@ address"): the part the app adds after the typed name
  // ("_4821.valuid@") and the fill of the "available" tag, under dark text.
  idSuffix: '#51D9FF',
  idTag: '#DCF5FA',
  error: '#FF6B6B',
  sheetBackdrop: '#1C1C1F99',
  // Opaque-looking cover of the account opening screen: it keeps the old 94 % look.
  openingBackdrop: '#1C1C1FF0',
  progressTrack: '#FFFFFF26',
  actionReceive: '#1F89FA',
  actionTransfer: '#F153AB',
  actionBuy: '#899BFF',
  actionSell: '#5DB9BA',
  assetVrsc: '#3165D4',
  // The discs of a request row (requests/parts.js) under a white icon: a warning and a quiet fact.
  discWarning: '#B56A12',
  discQuiet: '#6D6B76',
  // Android Brand take (Paper p-3-0, A02-A09)
  androidActive: '#6DB4FF',
  // Material 3 navigation bar: one step lighter than the page; the pill is the accent at 26 %.
  androidBar: '#333333',
  androidActivePill: '#1F89FA42',
  // Material 3 scrim behind a bottom sheet: black at 32 %.
  androidScrim: '#00000052',
  // Android press feedback: the content colour at a low alpha (components/press.js).
  ripple: '#FFFFFF29',
  rippleOnPrimary: '#00000029',
  rippleOnAccent: '#FFFFFF29',
  // Label, icon and spinner on the accent fill, and on any other saturated fill.
  textOnAccent: '#FFFFFF',
  textOnDanger: '#292929',
  // Second text on the primary fill (the big tile of a choice sheet).
  textOnPrimaryQuiet: '#525252',
  // A quieter text is textSecondary with a node opacity: step labels, footnotes, word numbers.
  opacityQuiet: 0.6,
  opacityZero: 0.53,
  link: '#6DB4FF',
  // Outline icons drawn in the step yellow (a graphic, 3:1); `highlight` is the text form.
  warningIcon: '#FFD56F',
  accentIcon: '#1F89FA',
  accentIconSoft: '#5AB0FF',
  // The trailing marks of a Home row: textSecondary at 80 %.
  trail: '#EBEBEBCC',
  // The second button of a pair.
  buttonSubtle: '#00000052',
  buttonSubtleBorder: '#FFFFFF1A',
  // The softer text field (passwords, Receive amount, unlock) and its edge.
  fillFieldSoft: '#0000000F',
  borderFieldStrong: '#FFFFFF',
  // Edit profile, iOS: the inset rows on the sheet and their placeholder.
  fillInset: '#292929',
  textPlaceholderInset: '#FFFFFF85',
  // The panel over the onboarding glow.
  fillPanel: '#292929B3',
  // Rows and tiles of a choice sheet.
  fillTile: '#FFFFFF0A',
  fillTilePressed: '#FFFFFF14',
  fillChosen: '#FFFFFF1A',
  fillChosenAccent: '#1F89FA1F',
  fillError: '#FF6B6B1A',
  fillPending: '#FFD56F24',
  fillConfirmed: '#90F99324',
  // The app icon tile on the onboarding glow.
  fillAppTile: '#3D3D3D',
  // The same tile with the Valu logo: white, as the app icon.
  fillLogoTile: '#FFFFFF',
  // A round button on the page, where the system draws no glass.
  fillGlass: '#FFFFFF1A',
  fillAvatarBackup: '#23402C',
  // The page behind the camera until it starts, under the 50 % scrim. The same in both sets.
  cameraBackdrop: '#3D3D3D',
  // A sheet: partial, and at full height (iOS: the card colour of the design).
  sheet: '#292929',
  sheetTall: Platform.OS === 'ios' ? '#1F1F1F' : '#292929',
  sheetHandle: '#FFFFFF66',
  drawnScrim: '#0000004D',
  chartBar: '#3D3D3D',
  chartBarSelected: '#FAFAFA',
  movingTrack: '#FFFFFF1F',
  movingSegment: '#FFFFFF',
  cardShadow: '0px 4px 16px rgba(0, 0, 0, 0.32)',
  // The 1 px gradient stroke of the Money cards: white 8 % at the top, black 8 % at the bottom.
  cardStrokeTop: '#FFFFFF',
  cardStrokeBottom: '#000000',
  cardStrokeOpacity: 0.08,
  // The identity check picture: glyph of the badge, ring of the badge on a Home row.
  badgeInk: '#1F1F1F',
  badgeRingRow: '#1C1C1C',
  // Customize your profile, the icon picker.
  fillEmoji: '#737373A3',
  borderEmojiChosen: '#F7F7F7A3',
  dimEmoji: '#00000052',
  // Welcome to Valu Wallet: the hexagon card.
  hexagonFill: '#000000',
  hexagonFillOpacity: 0.32,
  // Edge of a tile of a choice sheet, of the panel over the onboarding glow, of a chosen word, of the
  // name pill of a request, of the Valu badge on the profile photo.
  borderTile: '#FFFFFF14',
  borderPanel: '#FFFFFF1A',
  borderChosen: '#FFFFFF',
  borderPill: '#B1FFCAE6',
  badgeEdge: '#000000',
  fillRowPressed: '#00000052',
  // The blue-to-green line of the "Your ID" ring, the pass cards and the Valu ID hexagon, left to right.
  outlineStart: '#51A4FD',
  outlineMiddle: '#21CBFF',
  outlineEnd: '#45FC7E',
  // The two back cards of the pass picture while the HumanPass is not ready.
  outlineBackOpacity: 0.85,
  // Android: the highlight behind selected text (components/Text.js uses it in the light set only).
  selection: '#2E91FA',
  // The dots of the Valu ID sheet that are not the current page.
  opacityDot: 87 / 255,
  // A disabled filled button. null: the dark set dims the button's own colours to 40 %.
  fillDisabled: null,
  textDisabled: null,
  // The fill of the account row in a sheet (Remove profile, Already have): none, borderTile draws it.
  fillItemRow: '#00000000',
  // The chosen part of the Send | Convert switch on iOS (transfer/TransferPage.js).
  segmentOn: '#5A5A5E',
};

// The light set "Grouped grey" with blue main buttons (Max, 2026-12-25): white cards on a pale grey
// page, no outline and no shadow. Same names as the dark set, so a screen needs no light code of its own.
const light = {
  surface: '#F2F2F7',
  surfaceCard: '#FFFFFF',
  surfaceRaised: '#E4E4EA',
  fillSubtle: '#FFFFFF',
  fillField: '#FFFFFF',
  fillIconButton: '#EEEEF3',
  fillBackButton: '#FFFFFFA8',
  tabbar: '#FFFFFFBD',
  tabActive: '#00000012',
  text: '#111113',
  textSecondary: '#4A4A52',
  textMuted: '#7C7C85',
  textOnPrimary: '#FFFFFF',
  textPlaceholder: '#67676F',
  border: '#E1E1E7',
  borderOnLight: '#00000000',
  borderSubtle: '#E1E1E7',
  borderField: '#84848D',
  primary: '#0A5FC6',
  accent: '#0A5FC6',
  accentFill: '#0A5FC6',
  success: '#1A7F37',
  successSoft: '#1A7F37',
  highlight: '#9A5A00',
  idSuffix: '#0A5FC6',
  idTag: '#DCF5FA',
  error: '#C4232D',
  sheetBackdrop: '#0000004D',
  openingBackdrop: '#F2F2F7F0',
  progressTrack: '#D5D5DC',
  actionReceive: '#1668D8',
  actionTransfer: '#D0348D',
  actionBuy: '#5563E0',
  actionSell: '#1C7F86',
  assetVrsc: '#3165D4',
  // The discs of a request row (requests/parts.js) under a white icon: a warning and a quiet fact.
  discWarning: '#B56A12',
  discQuiet: '#6D6B76',
  androidActive: '#0A5AB8',
  androidBar: '#FFFFFF',
  androidActivePill: '#00000012',
  androidScrim: '#0000004D',
  ripple: '#0000001F',
  rippleOnPrimary: '#FFFFFF33',
  rippleOnAccent: '#FFFFFF33',
  textOnAccent: '#FFFFFF',
  textOnDanger: '#FFFFFF',
  textOnPrimaryQuiet: '#E6EFFA',
  opacityQuiet: 0.85,
  opacityZero: 0.85,
  link: '#0A5FC6',
  warningIcon: '#B26A00',
  accentIcon: '#0A5FC6',
  accentIconSoft: '#0A5FC6',
  trail: '#55555D',
  buttonSubtle: '#E4E4EA',
  buttonSubtleBorder: '#00000000',
  fillFieldSoft: '#FFFFFF',
  borderFieldStrong: '#84848D',
  fillInset: '#F2F2F7',
  textPlaceholderInset: '#67676F',
  fillPanel: '#FFFFFFD9',
  fillTile: '#FFFFFF',
  fillTilePressed: '#E4E4EA',
  fillChosen: '#0A5FC61A',
  fillChosenAccent: '#0A5FC614',
  fillError: '#C4232D14',
  fillPending: '#B26A0014',
  fillConfirmed: '#1A7F3714',
  fillAppTile: '#FFFFFF',
  fillLogoTile: '#FFFFFF',
  fillGlass: '#FFFFFFA8',
  fillAvatarBackup: '#DDF1E2',
  cameraBackdrop: '#3D3D3D',
  sheet: '#FFFFFF',
  sheetTall: '#FFFFFF',
  // 60 %, not the 30 % of the mockup: the handle is the Close element of a sheet and needs 3:1.
  sheetHandle: '#3C3C4399',
  drawnScrim: '#0000004D',
  chartBar: '#878791',
  chartBarSelected: '#1C1C1E',
  movingTrack: '#D5D5DC',
  movingSegment: '#0A5FC6',
  cardShadow: 'none',
  cardStrokeTop: '#FFFFFF',
  cardStrokeBottom: '#000000',
  cardStrokeOpacity: 0,
  badgeInk: '#FFFFFF',
  badgeRingRow: '#FFFFFF',
  fillEmoji: '#E4E4EA',
  borderEmojiChosen: '#0A5FC6',
  dimEmoji: '#0000008C',
  hexagonFill: '#FFFFFF',
  hexagonFillOpacity: 1,
  borderTile: '#00000000',
  borderPanel: '#00000000',
  borderChosen: '#0A5FC6',
  borderPill: '#1A7F37',
  badgeEdge: '#FFFFFF',
  fillRowPressed: '#E4E4EA',
  outlineStart: '#1668D8',
  outlineMiddle: '#0E86B4',
  outlineEnd: '#16934A',
  outlineBackOpacity: 1,
  selection: '#0A5FC640',
  opacityDot: 0.55,
  fillDisabled: '#E4E4EA',
  textDisabled: '#5C5C64',
  fillItemRow: '#F2F2F7',
  segmentOn: '#FFFFFF',
};

// Light only: a sheet is white, so a card, a row or a field inside it takes the page grey, and a
// grey fill one step more.
const lightSheet = {
  ...light,
  surface: '#FFFFFF',
  surfaceCard: '#F2F2F7',
  fillSubtle: '#F2F2F7',
  fillField: '#F2F2F7',
  fillFieldSoft: '#F2F2F7',
  fillTile: '#F2F2F7',
  fillIconButton: '#EDEDF2',
  fillBackButton: '#EDEDF2',
  buttonSubtle: '#EDEDF2',
  badgeRingRow: '#F2F2F7',
};

// palettes[scheme][level]. Components read them with useColors and themedStyles (theme/theme.js),
// so an open screen follows a change of the phone setting.
export const palettes = {
  dark: {page: dark, sheet: dark},
  light: {page: light, sheet: lightSheet},
};

// The stops of the blue-to-green line (accounts/AccountUi.js GradientOutline, credentials/PassFan.js,
// credentials/ValuIdHex.js, home/ValuIdSlideArt.js): left to right.
export const outlineGradient = colors => [colors.outlineStart, colors.outlineMiddle, colors.outlineEnd];

export const fonts = {
  regular: 'Inter18pt-Regular',
  semibold: 'Inter18pt-SemiBold',
};

const t = (family, size, lineHeight) => ({
  fontFamily: family,
  fontSize: size,
  lineHeight,
  letterSpacing: 0,
  // Android picks the file by family name; a fontWeight would make it synthesise.
  ...(Platform.OS === 'ios' ? {} : {includeFontPadding: false}),
});

export const type = {
  display: t(fonts.semibold, 48, 58),
  title: t(fonts.semibold, 28, 36),
  titleCard: t(fonts.semibold, 28, 34),
  titleSmall: t(fonts.semibold, 20, 24),
  // Android: the title of a full-screen page and of a tall sheet, next to the back or close button.
  titlePage: t(fonts.semibold, 22, 28),
  label: t(fonts.semibold, 16, 19),
  // Button labels (Max, 2026-12-16): the filled button and the text button share one size. iOS: 17
  // semibold, as Apple's buttons. Android: 16, our label size (the setup wizard and Material use one
  // label style for both buttons; the app has no medium weight, so semibold).
  button: Platform.OS === 'ios' ? t(fonts.semibold, 17, 22) : t(fonts.semibold, 16, 19),
  bodyLarge: t(fonts.regular, 16, 19),
  body: t(fonts.regular, 14, 18),
  bodyStrong: t(fonts.semibold, 14, 18),
  labelSmall: t(fonts.semibold, 13, 16),
  bodySmall: t(fonts.regular, 13, 16),
  caption: t(fonts.regular, 12, 15),
  tab: t(fonts.semibold, 11, 13), // design 10 / 12; 11 is the smallest text size (accessibility rule 5)
};

export const space = {
  1: 4,
  2: 8,
  3: 12,
  4: 16,
  5: 20,
  6: 24,
  8: 32,
  9: 36,
  10: 40,
  12: 48,
};

export const radius = {
  xs: 4,
  sm: 12,
  md: 20,
  lg: 24,
  field: 24,
  tile: 32,
  full: 9999,
};

// Paper artboards for onboarding are 402 x 874.
export const ARTBOARD = {width: 402, height: 874};
