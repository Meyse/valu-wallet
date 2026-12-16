// Valu Wallet redesign tokens. Values come from DESIGN.md (Paper file "Valu Wallet").
// Components import these names, never hex literals.
import {Platform} from 'react-native';

export const colors = {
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
  // Android Brand take (Paper p-3-0, A02-A09)
  androidActive: '#6DB4FF',
  // Material 3 navigation bar: one step lighter than the page; the pill is the accent at 26 %.
  androidBar: '#333333',
  androidActivePill: '#1F89FA42',
  // Material 3 scrim behind a bottom sheet: black at 32 %.
  androidScrim: '#00000052',
};

// The blue-to-green stroke of the "Your ID" header ring (accounts/AccountUi.js, GradientOutline)
// and of the identity check pass cards (credentials/PassFan.js): left to right.
export const OUTLINE_GRADIENT = ['#51A4FD', '#21CBFF', '#45FC7E'];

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
