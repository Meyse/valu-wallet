// The dark set did not change when the light set came (Max, 2026-12-25: "dark mode we keep as is").
// The values below are those of main before it (8f4b5338). A change here needs a decision of Max.
import {palettes} from '../tokens';

// theme/tokens.js of main.
const TOKENS = {
  surface: '#292929',
  surfaceCard: '#1F1F1F',
  surfaceRaised: '#3D3D3D',
  fillSubtle: '#00000052',
  fillField: '#00000052',
  fillIconButton: '#FFFFFF1A',
  fillBackButton: '#404040A8',
  tabbar: '#3C3C3CB3',
  tabActive: '#3F3F3F',
  text: '#FFFFFF',
  textSecondary: '#EBEBEB',
  textMuted: '#737373',
  textOnPrimary: '#3D3D3D',
  textPlaceholder: '#FFFFFF79',
  border: '#FFFFFF1A',
  borderOnLight: '#0000001A',
  borderSubtle: '#FFFFFF14',
  borderField: '#FFFFFF55',
  primary: '#FAFAFA',
  accent: '#2E91FA',
  accentFill: '#0573E9',
  success: '#42DF5E',
  successSoft: '#90F993',
  highlight: '#FFD56F',
  idSuffix: '#51D9FF',
  idTag: '#DCF5FA',
  error: '#FF6B6B',
  sheetBackdrop: '#1C1C1F99',
  openingBackdrop: '#1C1C1FF0',
  progressTrack: '#FFFFFF26',
  actionReceive: '#1F89FA',
  actionTransfer: '#F153AB',
  actionBuy: '#899BFF',
  actionSell: '#5DB9BA',
  assetVrsc: '#3165D4',
  androidActive: '#6DB4FF',
  androidBar: '#333333',
  androidActivePill: '#1F89FA42',
  androidScrim: '#00000052',
};

// Colours that main had as a literal in a component; now a token with this dark value.
const FROM_LITERALS = {
  ripple: '#FFFFFF29',
  rippleOnPrimary: '#00000029',
  rippleOnAccent: '#FFFFFF29',
  textOnAccent: '#FFFFFF',
  textOnDanger: '#292929',
  textOnPrimaryQuiet: '#525252',
  opacityQuiet: 0.6,
  opacityZero: 0.53,
  link: '#6DB4FF',
  warningIcon: '#FFD56F',
  accentIcon: '#1F89FA',
  accentIconSoft: '#5AB0FF',
  trail: '#EBEBEBCC',
  buttonSubtle: '#00000052',
  buttonSubtleBorder: '#FFFFFF1A',
  fillFieldSoft: '#0000000F',
  borderFieldStrong: '#FFFFFF',
  fillInset: '#292929',
  textPlaceholderInset: '#FFFFFF85',
  fillPanel: '#292929B3',
  fillTile: '#FFFFFF0A',
  fillTilePressed: '#FFFFFF14',
  fillChosen: '#FFFFFF1A',
  fillChosenAccent: '#1F89FA1F',
  fillError: '#FF6B6B1A',
  fillPending: '#FFD56F24',
  fillConfirmed: '#90F99324',
  fillAppTile: '#3D3D3D',
  fillGlass: '#FFFFFF1A',
  fillAvatarBackup: '#23402C',
  cameraBackdrop: '#3D3D3D',
  sheet: '#292929',
  sheetHandle: '#FFFFFF66',
  drawnScrim: '#0000004D',
  chartBar: '#3D3D3D',
  chartBarSelected: '#FAFAFA',
  movingTrack: '#FFFFFF1F',
  movingSegment: '#FFFFFF',
  cardShadow: '0px 4px 16px rgba(0, 0, 0, 0.32)',
  cardStrokeTop: '#FFFFFF',
  cardStrokeBottom: '#000000',
  cardStrokeOpacity: 0.08,
  badgeInk: '#1F1F1F',
  badgeRingRow: '#1C1C1C',
  fillEmoji: '#737373A3',
  borderEmojiChosen: '#F7F7F7A3',
  dimEmoji: '#00000052',
  hexagonFill: '#000000',
  hexagonFillOpacity: 0.32,
  borderTile: '#FFFFFF14',
  borderPanel: '#FFFFFF1A',
  borderChosen: '#FFFFFF',
  borderPill: '#B1FFCAE6',
  badgeEdge: '#000000',
  fillRowPressed: '#00000052',
  outlineStart: '#51A4FD',
  outlineMiddle: '#21CBFF',
  outlineEnd: '#45FC7E',
  outlineBackOpacity: 0.85,
  selection: '#2E91FA',
  opacityDot: 87 / 255,
};

// Tokens of a part that only the light set draws differently: the dark set keeps the look of main
// (null: no override; '#00000000': the transparent row of main).
const LIGHT_ONLY = {fillDisabled: null, textDisabled: null, fillItemRow: '#00000000'};

// The full-height sheet: main took surfaceCard on iOS and surface on Android (tests run as iOS).
const PER_PLATFORM = {sheetTall: '#1F1F1F'};

// The white tile behind the real logo (Max, 2026-12-25: "make dark mode blue too").
// The discs of the request sheets: new tokens of the approved mock-ups (Max, 2026-12-29); no dark value
// of main changes.
const DECIDED = {fillLogoTile: '#FFFFFF', discWarning: '#B56A12', discQuiet: '#6D6B76', segmentOn: '#5A5A5E'};

it('the dark set has the values of main, and nothing else', () => {
  expect(palettes.dark.page).toEqual({...TOKENS, ...FROM_LITERALS, ...LIGHT_ONLY, ...PER_PLATFORM, ...DECIDED});
});

it('dark has one set: the content of a sheet has the page colours', () => {
  expect(palettes.dark.sheet).toBe(palettes.dark.page);
});

it('the light set has a value for each dark token', () => {
  expect(Object.keys(palettes.light.page).sort()).toEqual(Object.keys(palettes.dark.page).sort());
  expect(Object.keys(palettes.light.sheet).sort()).toEqual(Object.keys(palettes.dark.page).sort());
});
