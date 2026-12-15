// The Sumsub SDK ignores a theme key it does not know, without an error. This test lists the
// keys the SDK knows and fails on any other key, and on a colour that is not #RRGGBBAA.
//
// Key sources (see the header of src/utils/sumsub/sumsubTheme.js):
// - iOS SDK 1.47.1 headers SNSThemeColors.h, SNSThemeFonts.h, SNSThemeMetrics.h
// - Android SDK 1.47.0 class strings SNSColorElement, SNSTypographyElement, SNSMetricElement,
//   and the theme parser (fonts.assets with name and file)
// - https://docs.sumsub.com/docs/plugins-customization and .../android-theme-api
// Add a key here only after you find it in one of these sources.

const fs = require('fs');
const path = require('path');
const {sumsubTheme} = require('../../sumsub/sumsubTheme');

// Colour keys both SDKs know (iOS SNSThemeColors and Android SNSColorElement).
const COMMON_COLOURS = [
  'navigationBarItem',
  'alertTint',
  'backgroundCommon',
  'backgroundNeutral',
  'backgroundCritical',
  'backgroundSuccess',
  'backgroundWarning',
  'backgroundInfo',
  'bottomSheetBackground',
  'bottomSheetHandle',
  'cameraBackground',
  'cameraBackgroundOverlay',
  'cameraContent',
  'cardBorderedBackground',
  'cardPlainBackground',
  'contentStrong',
  'contentNeutral',
  'contentWeak',
  'contentLink',
  'contentInfo',
  'contentSuccess',
  'contentWarning',
  'contentCritical',
  'fieldBackground',
  'fieldBackgroundInvalid',
  'fieldBorder',
  'fieldContent',
  'fieldPlaceholder',
  'fieldTint',
  'listSelectedItemBackground',
  'listSeparator',
  'progressBarTint',
  'progressBarBackground',
  'primaryButtonBackground',
  'primaryButtonContent',
  'primaryButtonContentDisabled',
  'secondaryButtonBackground',
  'secondaryButtonContent',
  'linkButtonContent',
  'linkButtonContentDisabled',
];

const IOS_COLOURS = [
  ...COMMON_COLOURS,
  'toolbarTint',
  'toolbarBackground',
  'primaryButtonBackgroundHighlighted',
  'primaryButtonContentHighlighted',
  'primaryButtonBackgroundDisabled',
  'secondaryButtonBackgroundHighlighted',
  'secondaryButtonBackgroundDisabled',
  'secondaryButtonContentHighlighted',
  'secondaryButtonContentDisabled',
  'linkButtonBackgroundHighlighted',
];

const ANDROID_COLOURS = [
  ...COMMON_COLOURS,
  'statusBarColor',
  'fieldBorderFocused',
  'fieldBorderDisabled',
];

const COMMON_METRICS = [
  'screenHorizontalMargin',
  'screenHeaderAlignment',
  'sectionHeaderAlignment',
  'buttonCornerRadius',
  'buttonHeight',
  'buttonBorderWidth',
  'fieldCornerRadius',
  'fieldBorderWidth',
  'fieldHeight',
  'cardCornerRadius',
  'cardBorderWidth',
  'documentTypeCardStyle',
  'selectedCountryCardStyle',
  'verificationStepCardStyle',
  'listSeparatorMarginLeft',
  'listSeparatorMarginRight',
  'activityIndicatorStyle',
  'documentFrameBorderWidth',
  'documentFrameCornerRadius',
  'bottomSheetCornerRadius',
  'viewportBorderWidth',
];

const IOS_METRICS = [
  ...COMMON_METRICS,
  'agreementItemCardStyle',
  'preferredCloseBarItemAlignment',
  'preferredCloseBarItemStyle',
  'respectsPreferredContentSizeCategory',
];

// Android SNSMetricElement values (decompiled SDK 1.47.0): the enum AGREEMENT_CARD_STYLE has the
// value agreementItemCardStyle; the parser looks keys up by that value.
const ANDROID_METRICS = [...COMMON_METRICS, 'agreementItemCardStyle'];

const FONT_ROLES = ['headline1', 'headline2', 'subtitle1', 'subtitle2', 'body', 'caption'];

const KNOWN = {
  universal: {colors: COMMON_COLOURS, metrics: COMMON_METRICS, fonts: FONT_ROLES},
  ios: {colors: IOS_COLOURS, metrics: IOS_METRICS, fonts: [...FONT_ROLES, 'button']},
  android: {colors: ANDROID_COLOURS, metrics: ANDROID_METRICS, fonts: [...FONT_ROLES, 'assets']},
};

const COLOUR = /^#[0-9A-F]{8}$/;

// Returns one line per problem, so a failure names the key.
const problems = (theme) => {
  const out = [];
  Object.entries(theme).forEach(([platform, sections]) => {
    if (!KNOWN[platform]) {
      out.push(`unknown platform ${platform}`);
      return;
    }
    Object.entries(sections).forEach(([section, values]) => {
      const known = KNOWN[platform][section];
      if (!known) {
        out.push(`unknown section ${platform}.${section}`);
        return;
      }
      Object.entries(values).forEach(([key, value]) => {
        const where = `${platform}.${section}.${key}`;
        if (!known.includes(key)) out.push(`unknown key ${where}`);
        if (section === 'colors') {
          ['light', 'dark'].forEach((mode) => {
            if (!COLOUR.test(value?.[mode] ?? '')) out.push(`not #RRGGBBAA: ${where}.${mode}`);
          });
        }
      });
    });
  });
  return out;
};

// The resource name rule of the SDK parser: remove spaces, "/" -> "_", remove "-", drop the
// part after the last ".", lower case.
const sdkRawName = (file) => {
  const name = file.replace(/ /g, '').replace(/\//g, '_').replace(/-/g, '');
  const dot = name.lastIndexOf('.');
  return (dot === -1 ? name : name.slice(0, dot)).toLowerCase();
};

describe('Sumsub theme', () => {
  it('uses only keys the SDK knows and #RRGGBBAA colours', () => {
    expect(problems(sumsubTheme)).toEqual([]);
  });

  it('reports an unknown key and a short colour', () => {
    const broken = {
      universal: {colors: {contentLnk: {light: '#FFFFFF', dark: '#FFFFFFFF'}}},
    };
    expect(problems(broken)).toEqual([
      'unknown key universal.colors.contentLnk',
      'not #RRGGBBAA: universal.colors.contentLnk.light',
    ]);
  });

  // The Android SDK (REACT_NATIVE format) loads each font from res/raw, by a resource name it
  // builds from `file` (decompiled parser, SDK 1.47.0). See androidFonts in sumsubTheme.js.
  it('points each Android font file at a res/raw resource the SDK finds', () => {
    const rawDir = path.join(__dirname, '../../../../android/app/src/main/res/raw');
    const rawNames = fs.existsSync(rawDir)
      ? fs.readdirSync(rawDir).map((name) => name.replace(/\.[^.]*$/, ''))
      : [];
    sumsubTheme.android.fonts.assets.forEach(({file}) => {
      expect(rawNames).toContain(sdkRawName(file));
    });
  });

  // ValuButton minHeight 50. iOS takes buttonHeight as the button height in points. Android sets
  // the view height to buttonHeight dp and draws the fill 6 dp in from the top and the bottom
  // (MaterialComponents button insets), so the Android value is 12 more.
  it('gives the Sumsub primary button the height of ValuButton on both platforms', () => {
    const VALU_BUTTON_HEIGHT = 50;
    const MATERIAL_BUTTON_INSETS = 12;
    const iosHeight = sumsubTheme.ios.metrics.buttonHeight ?? sumsubTheme.universal.metrics.buttonHeight;
    const androidHeight = sumsubTheme.android.metrics.buttonHeight ?? sumsubTheme.universal.metrics.buttonHeight;
    expect(iosHeight).toBe(VALU_BUTTON_HEIGHT);
    expect(androidHeight - MATERIAL_BUTTON_INSETS).toBe(VALU_BUTTON_HEIGHT);
  });

  it('builds the res/raw name the way the SDK does', () => {
    expect(sdkRawName('fonts/Inter18pt-SemiBold.ttf')).toBe('fonts_inter18ptsemibold');
    expect(sdkRawName('inter18pt_regular.ttf')).toBe('inter18pt_regular');
  });
});
