// Theme for the native Sumsub screens (identity check), from the Valu design tokens
// (src/redesign/theme/tokens.js, DESIGN.md "Colour", "Radii", "Typography").
//
// Sources for the keys and values (keep this list when you change a key):
// - Structure (universal / ios / android; colors, fonts, metrics), colour format #RRGGBBAA,
//   fonts.assets: https://docs.sumsub.com/docs/plugins-customization
// - iOS SDK 1.47.1 headers SNSThemeColors.h, SNSThemeFonts.h, SNSThemeMetrics.h (in
//   ios/Pods/IdensicMobileSDK after pod install).
// - Android SDK 1.47.0 (com.sumsub.sns:idensic-mobile-sdk): SNSColorElement,
//   SNSTypographyElement, SNSMetricElement, SNSThemeMetric$CardStyle, and the decompiled theme
//   parser (R8 names theme.m and theme.p; findings of 2026-12-14). It reads fonts.assets
//   (name, file). For the REACT_NATIVE format it does NOT read assets/: it loads the font from
//   res/raw with ResourcesCompat.getFont, by a resource name built from `file` (see androidFonts).
// - Android colour keys: https://docs.sumsub.com/docs/android-theme-api
// - The mapping from each SDK element to the redesign pattern: the Sumsub plan of 2026-12-14,
//   table A. The key list in src/utils/__tests__/unit/sumsubTheme.unit.test.js comes from the
//   same sources; a wrong key fails without an error at runtime, so the test catches it.
//
// What the SDK does not let us set: layout, line height, letter spacing, a primary button
// border, the Android button font, Android press and disabled fills, the card border colour.
//
// Each colour below is the dark value; LIGHT has the light value of the same key (the light set of
// the tokens, DESIGN.md "Light set"). The SDK takes the one of the phone's appearance setting.
// Keys that sit under text get solid colours: the alpha tokens are blended onto the surface
// they sit on (for example the border #FFFFFF1A on #292929 becomes #3F3F3F).

// Max, 2026-12-14: lighter greys so they pass 4.5:1 (contrast question q0133; small text needs
// 4.5:1, .claude/skills/accessibility/SKILL.md rule 1). Before: #737373 on #292929 (3.07:1) and
// #777777 on the field fill #1C1C1C (3.8:1).
const CONTENT_WEAK = '#909090FF'; // 4.557:1 on #292929 (#8F8F8F gives 4.499:1, under 4.5)
const FIELD_PLACEHOLDER = '#848484FF'; // 4.56:1 on the field fill #1C1C1C

// The SDK draws links and info text in this colour (token androidActive, 6.7:1 on #292929).
const LINK = '#6DB4FFFF';

const colors = {
  // Common
  navigationBarItem: '#FFFFFFFF',
  alertTint: '#1F89FAFF',

  // Backgrounds
  backgroundCommon: '#292929FF',
  backgroundNeutral: '#1F1F1FFF',
  backgroundCritical: '#4B3434FF', // error at 16 % on the surface
  backgroundSuccess: '#2D4631FF', // success at 16 % on the surface
  backgroundWarning: '#4B4534FF', // highlight at 16 % on the surface
  backgroundInfo: '#27384AFF', // accent at 16 % on the surface
  bottomSheetBackground: '#292929FF',
  bottomSheetHandle: '#7F7F7FFF', // white at 40 % on the sheet

  // Content
  cameraBackground: '#000000FF',
  // Scanner scrim, black at 70 %. The camera close and torch icons take cameraContent (one flat
  // colour, no backing circle), so white icons need a dark layer under them on a white scene:
  // white on a white scene under 70 % black is 8.4:1 (under 50 % it was 3.95:1). Device check
  // still open: whether the overlay reaches the area behind the camera toolbar.
  cameraBackgroundOverlay: '#000000B3',
  cameraContent: '#FFFFFFFF', // white, see cameraBackgroundOverlay
  cardBorderedBackground: '#1F1F1FFF',
  cardPlainBackground: '#1F1F1FFF',
  contentStrong: '#FFFFFFFF',
  contentNeutral: '#EBEBEBFF',
  contentWeak: CONTENT_WEAK,
  contentLink: LINK,
  contentInfo: LINK,
  contentSuccess: '#42DF5EFF',
  contentWarning: '#FFD56FFF',
  contentCritical: '#FF6B6BFF',

  // Fields (the country search field): the redesign text field, fill #00000052 on #292929
  fieldBackground: '#1C1C1CFF',
  fieldBackgroundInvalid: '#412F2FFF',
  fieldBorder: '#737373FF', // 3.07:1, a field edge needs 3:1
  fieldContent: '#FFFFFFFF',
  fieldPlaceholder: FIELD_PLACEHOLDER,
  fieldTint: '#1F89FAFF',

  // List
  listSelectedItemBackground: '#3D3D3DFF',
  listSeparator: '#3F3F3FFF',

  // Progress bar: the redesign ProgressBar, fill #FAFAFA on the track white at 15 %
  progressBarTint: '#FAFAFAFF',
  progressBarBackground: '#494949FF',

  // Primary button: white fill, dark label
  primaryButtonBackground: '#FAFAFAFF',
  primaryButtonContent: '#3D3D3DFF',

  // Secondary button: the round icon button fill (white at 10 %) on the surface
  secondaryButtonBackground: '#3F3F3FFF',
  secondaryButtonContent: '#FFFFFFFF',

  // Link button
  linkButtonContent: LINK,
  linkButtonContentDisabled: '#737373FF',
};

// Press and disabled colours exist on iOS only (the Android SDK draws its own press).
const iosColors = {
  toolbarTint: '#FFFFFFFF',
  toolbarBackground: '#292929FF',

  primaryButtonBackgroundHighlighted: '#DBDBDBFF',
  primaryButtonContentHighlighted: '#3A3A3AFF',
  primaryButtonBackgroundDisabled: '#7D7D7DFF', // the button at 40 % opacity
  primaryButtonContentDisabled: '#313131FF',

  secondaryButtonBackgroundHighlighted: '#4B4B4BFF',
  secondaryButtonBackgroundDisabled: '#333333FF',
  secondaryButtonContentHighlighted: '#FFFFFFFF',
  secondaryButtonContentDisabled: '#737373FF',

  linkButtonBackgroundHighlighted: '#3F3F3FFF',
};

const androidColors = {
  statusBarColor: '#292929FF',
  primaryButtonContentDisabled: '#737373FF',
  fieldBorderFocused: '#1F89FAFF',
  fieldBorderDisabled: '#3F3F3FFF',
};

const metrics = {
  // The Android full-screen page and the onboarding gutter are 20, so the X and the content
  // share one edge. Titles are left-aligned, as on StepScreen.
  screenHorizontalMargin: 20,
  screenHeaderAlignment: 'left',
  sectionHeaderAlignment: 'left',

  buttonCornerRadius: 24,
  buttonHeight: 50, // ValuButton minHeight 50 (iOS points; Android: see androidMetrics)
  buttonBorderWidth: 0, // otherwise the secondary button gets a white outline

  fieldCornerRadius: 24,
  fieldBorderWidth: 1,

  cardCornerRadius: 24,
  cardBorderWidth: 1,
  documentTypeCardStyle: 'bordered',
  selectedCountryCardStyle: 'bordered',
  verificationStepCardStyle: 'bordered',

  listSeparatorMarginLeft: 20,
  listSeparatorMarginRight: 20,

  activityIndicatorStyle: 'medium',

  documentFrameBorderWidth: 3, // the scanner corner marks
  documentFrameCornerRadius: 16,
};

const iosMetrics = {
  bottomSheetCornerRadius: 38, // Figma "Sheet Top Radius"
  agreementItemCardStyle: 'bordered',
  preferredCloseBarItemAlignment: 'left',
  preferredCloseBarItemStyle: 'icon',
};

// Android: the SDK primary button is a MaterialComponents button (material 1.12.0) with
// insetTop and insetBottom of 6 dp. buttonHeight sets the whole view height in dp
// (SNSPrimaryButton.onMeasure, EXACTLY), so the visible fill is buttonHeight - 12. At 50 the
// device showed a 38 dp fill. 62 gives the 50 dp of ValuButton (minHeight 50).
// The agreement card key is agreementItemCardStyle on Android too (SNSMetricElement
// AGREEMENT_CARD_STYLE has that value); agreementCardStyle was ignored.
const ANDROID_BUTTON_INSETS = 12;
const androidMetrics = {
  bottomSheetCornerRadius: 28, // M3 modal bottom sheet
  agreementItemCardStyle: 'bordered',
  buttonHeight: 50 + ANDROID_BUTTON_INSETS,
};

const SEMIBOLD = 'Inter18pt-SemiBold';
const REGULAR = 'Inter18pt-Regular';

// The text roles of both platforms. Line height and letter spacing cannot be set.
const fontRoles = {
  headline1: {name: SEMIBOLD, size: 28},
  headline2: {name: SEMIBOLD, size: 20},
  subtitle1: {name: SEMIBOLD, size: 16},
  subtitle2: {name: REGULAR, size: 16},
  body: {name: REGULAR, size: 14},
  caption: {name: REGULAR, size: 12},
};

// iOS finds Inter by name: it is registered in Info.plist UIAppFonts.
const iosFonts = {
  ...fontRoles,
  button: {name: SEMIBOLD, size: 16}, // ValuButton label, Inter 600 16
};

// Android loads Inter from res/raw. The REACT_NATIVE parser of the Sumsub SDK builds the
// resource name from `file`: remove spaces, "/" -> "_", remove "-", drop the extension, lower
// case. A name with no resource fails without an error and the SDK keeps Roboto. Files:
// android/app/src/main/res/raw/inter18pt_semibold.ttf and inter18pt_regular.ttf (the same bytes
// as the fonts in assets/fonts). `name` is only the label the roles below refer to.
// Android 1.47.0 has no button font role.
const androidFonts = {
  assets: [
    {name: SEMIBOLD, file: 'inter18pt_semibold.ttf'},
    {name: REGULAR, file: 'inter18pt_regular.ttf'},
  ],
  ...fontRoles,
};

// The light value of each key above.
const LIGHT = {
  navigationBarItem: '#111113FF',
  alertTint: '#0A5FC6FF',

  backgroundCommon: '#F2F2F7FF',
  backgroundNeutral: '#FFFFFFFF',
  backgroundCritical: '#F6E3E6FF', // error at 8 % on the page
  backgroundSuccess: '#E1E9E8FF', // success at 8 % on the page
  backgroundWarning: '#EDE7E3FF', // the warning icon colour at 8 % on the page
  backgroundInfo: '#DFE6F3FF', // accent at 8 % on the page
  bottomSheetBackground: '#FFFFFFFF',
  bottomSheetHandle: '#8A8A8EFF',

  // The camera keeps its dark scrim and white icons in both sets.
  cameraBackground: '#000000FF',
  cameraBackgroundOverlay: '#000000B3',
  cameraContent: '#FFFFFFFF',
  cardBorderedBackground: '#FFFFFFFF',
  cardPlainBackground: '#FFFFFFFF',
  contentStrong: '#111113FF',
  contentNeutral: '#4A4A52FF',
  contentWeak: '#67676FFF',
  contentLink: '#0A5FC6FF',
  contentInfo: '#0A5FC6FF',
  contentSuccess: '#1A7F37FF',
  contentWarning: '#9A5A00FF',
  contentCritical: '#C4232DFF',

  fieldBackground: '#FFFFFFFF',
  fieldBackgroundInvalid: '#FAEDEEFF',
  fieldBorder: '#84848DFF',
  fieldContent: '#111113FF',
  fieldPlaceholder: '#67676FFF',
  fieldTint: '#0A5FC6FF',

  listSelectedItemBackground: '#E4E4EAFF',
  listSeparator: '#E1E1E7FF',

  progressBarTint: '#0A5FC6FF',
  progressBarBackground: '#D5D5DCFF',

  // Primary button: blue fill, white label. Secondary: neutral grey.
  primaryButtonBackground: '#0A5FC6FF',
  primaryButtonContent: '#FFFFFFFF',
  secondaryButtonBackground: '#E4E4EAFF',
  secondaryButtonContent: '#111113FF',
  linkButtonContent: '#0A5FC6FF',
  linkButtonContentDisabled: '#84848DFF',

  toolbarTint: '#111113FF',
  toolbarBackground: '#F2F2F7FF',
  primaryButtonBackgroundHighlighted: '#2C75CDFF', // the button at 85 % opacity
  primaryButtonBackgroundDisabled: '#95B7E3FF', // the button at 40 % opacity
  primaryButtonContentHighlighted: '#FFFFFFFF',
  primaryButtonContentDisabled: '#FFFFFFFF',
  secondaryButtonBackgroundHighlighted: '#D5D5DCFF',
  secondaryButtonBackgroundDisabled: '#EBEBF0FF',
  secondaryButtonContentHighlighted: '#111113FF',
  secondaryButtonContentDisabled: '#84848DFF',
  linkButtonBackgroundHighlighted: '#E4E4EAFF',

  statusBarColor: '#F2F2F7FF',
  fieldBorderFocused: '#0A5FC6FF',
  fieldBorderDisabled: '#D5D5DCFF',
};

// Android: the SDK draws its own grey fill under the label of a disabled button.
const LIGHT_ANDROID = {...LIGHT, primaryButtonContentDisabled: '#67676FFF'};

const mapColours = (map, light = LIGHT) =>
  Object.fromEntries(Object.entries(map).map(([key, dark]) => [key, {light: light[key], dark}]));

export const sumsubTheme = {
  universal: {
    colors: mapColours(colors),
    metrics,
  },
  ios: {
    colors: mapColours(iosColors),
    fonts: iosFonts,
    metrics: iosMetrics,
  },
  android: {
    colors: mapColours(androidColors, LIGHT_ANDROID),
    fonts: androidFonts,
    metrics: androidMetrics,
  },
};
