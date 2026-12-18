// Every real text/background and icon/background pair of the redesign, with its WCAG 2.2 minimum.
// This table is the one place for the contrast numbers: the contrast test
// (theme/__tests__/contrast.test.js) and `corepack pnpm a11y` read it, and the accessibility skill
// points here.
//
// fg: one colour (a token name or a hex value), optionally {color, opacity} for a node opacity.
// bg: the background, bottom layer first; a layer with alpha is painted over the ones below it.
// kind: 'text' (rule 1, below 24 px or 18.5 px bold), 'large' (rule 1, 24 px and up, or 18.5 px
//   bold and up), 'graphic' (rule 2: an icon that carries meaning, a field border, a control outline).
// where: the screen and the element, so a failure says what to look at.
//
// Add a pair when a screen puts a colour on a background that is not in this table yet.
// Not in the table (a person checks them, see the accessibility skill): text on the onboarding
// gradient, on a credential card colour (issuer colours), on iOS Liquid Glass (system material),
// and decorative icons next to a text that names them (Money action card discs, the balance mark).

export const MINIMUM = {text: 4.5, large: 3, graphic: 3}; // Level AA: the gate (a test fails)
export const TARGET = {text: 7, large: 4.5}; // Level AAA: a warning in `corepack pnpm a11y`

import {PROFILE_COLORS, checkColorOn} from '../accounts/accountList';

// Backgrounds as layer stacks.
const SCREEN = ['surface'];
const CARD = ['surfaceCard'];
const ROW = ['surface', 'fillSubtle']; // activity rows, action cards, lists, money cards
const FIELD = ['surface', 'fillField']; // text fields
const FIELD_LIGHT = ['surface', '#0000000F']; // password, unlock, Receive amount, old-wallet password fields
const RAISED = ['surfaceRaised']; // scanner screen, tiles
const ANDROID_BAR = ['androidBar'];
const ANDROID_PILL = ['androidBar', 'androidActivePill'];

export const PAIRS = [
  // Edit profile (Max 2026-12-17). iOS: the inset Name and Valu ID rows (surface) on the sheet
  // (surfaceCard); the placeholder "Required" is white at 52 % (textPlaceholder, 47 %, gave 4.47:1
  // on this row). The letter placeholder of the profile photo: white on the grey gradient (#5E5E61
  // at the top, the lighter end).
  {fg: 'text', bg: ['surfaceCard', 'surface'], kind: 'text', where: 'Edit profile (iOS): Name and Valu ID row text'},
  {fg: '#FFFFFF85', bg: ['surfaceCard', 'surface'], kind: 'text', where: 'Edit profile (iOS): Name row placeholder "Required"'},
  {fg: 'error', bg: ['surfaceCard', 'surface'], kind: 'graphic', where: 'Edit profile (iOS): Name row edge with an error'},
  {fg: 'textSecondary', bg: CARD, kind: 'text', where: 'Edit profile (iOS): section headers and footers on the sheet'},
  {fg: 'error', bg: CARD, kind: 'text', where: 'Edit profile (iOS): Name footer error on the sheet'},
  {fg: 'text', bg: ['#5E5E61'], kind: 'large', where: 'Profile photo placeholder: the letter on the grey gradient (lighter end)'},
  // Create a Valu@ address (mockup v2): the added part after the typed name, the prepared tag (its
  // gradient stops), the status line and the marks at the end of the field.
  {fg: 'idSuffix', bg: [...SCREEN, ...FIELD], kind: 'text', where: 'Create a Valu@ address: "_4821.valuid@" after the name'},
  {fg: 'textOnPrimary', bg: ['#21CBFF', '#33E4BF', '#45FC7E'], kind: 'text', where: 'Create a Valu@ address: the ID in the gradient tag'},
  {fg: 'textOnPrimary', bg: ['#21CBFF', '#33E4BF', '#45FC7E'], kind: 'graphic', where: 'Create a Valu@ address: user-check and pencil icons of the tag'},
  {fg: 'success', bg: SCREEN, kind: 'text', where: 'Create a Valu@ address: "Available"'},
  {fg: 'success', bg: [...SCREEN, ...FIELD], kind: 'graphic', where: 'Create a Valu@ address: check mark at the end of the field'},
  {fg: 'error', bg: [...SCREEN, ...FIELD], kind: 'graphic', where: 'Create a Valu@ address: "!" mark at the end of the field'},
  {fg: 'surfaceCard', bg: ['success', 'error'], kind: 'graphic', where: 'Create a Valu@ address: the glyph inside the check and "!" marks'},
  // Customize your profile: the check on a chosen emoji (dimmed item) and on each colour.
  {fg: 'text', bg: ['surface', '#737373A3', '#00000052'], kind: 'graphic', where: 'Customize your profile: check on the chosen emoji'},
  ...PROFILE_COLORS.map(c => ({fg: checkColorOn(c.color), bg: [c.color], kind: 'graphic', where: `Customize your profile: check on the chosen colour ${c.label}`})),
  // Text, rule 1
  {fg: 'text', bg: SCREEN, kind: 'text', where: 'All screens: titles, body, row titles'},
  {fg: 'text', bg: CARD, kind: 'text', where: 'Home: welcome card, request cards; Account card'},
  {fg: 'text', bg: ROW, kind: 'text', where: 'Home: activity rows; Money: action cards, coin list'},
  {fg: 'text', bg: RAISED, kind: 'text', where: 'Scan QR: text on the scanner screen before the camera starts'},
  {fg: 'textSecondary', bg: SCREEN, kind: 'text', where: 'Onboarding Scan QR: hint on its backing over the camera'},
  {fg: 'error', bg: SCREEN, kind: 'text', where: 'Onboarding Scan QR: error on the hint backing over the camera'},
  {fg: 'error', bg: CARD, kind: 'text', where: 'Home Scan QR: error in the top band'},
  {fg: 'textSecondary', bg: SCREEN, kind: 'text', where: 'All screens: subtitles, body under titles'},
  {fg: 'textSecondary', bg: CARD, kind: 'text', where: 'Home: request card meta; Account: card lines'},
  {fg: 'textSecondary', bg: ROW, kind: 'text', where: 'Home: activity row body and time'},
  {fg: {color: 'textSecondary', opacity: 0.6}, bg: SCREEN, kind: 'text', where: 'Onboarding: done and next step labels; Create password footnote'},
  {fg: {color: 'textSecondary', opacity: 0.8}, bg: ROW, kind: 'text', where: 'Money details, Coin detail: quiet captions'},
  {fg: '#EBEBEBCC', bg: CARD, kind: 'graphic', where: 'Home: chevron and close mark of the Valu ID row and the identity check row (textSecondary at 80 %)'},
  {fg: {color: 'textSecondary', opacity: 0.53}, bg: SCREEN, kind: 'text', where: 'Home: zero crypto amount caption'},
  {fg: {color: 'textSecondary', opacity: 0.6}, bg: ROW, kind: 'text', where: 'Import recovery phrase, Backup words: word number in a word field'},
  {fg: {color: 'text', opacity: 0.8}, bg: ROW, kind: 'text', where: 'Money: action card description'},
  {fg: 'text', bg: RAISED, kind: 'text', where: 'iOS: import word suggestion bar, suggested word'},
  {fg: 'textSecondary', bg: RAISED, kind: 'text', where: 'iOS: import word suggestion bar, "4 of 24" count'},
  {fg: 'text', bg: CARD, kind: 'text', where: 'Android: import word suggestion chip label'},
  {fg: 'textSecondary', bg: CARD, kind: 'text', where: 'Android: import word suggestion bar, "4 of 24" count'},
  {fg: 'borderField', bg: CARD, kind: 'graphic', where: 'Android: import word suggestion chip outline'},
  {fg: 'text', bg: ROW, kind: 'text', where: 'Import recovery phrase: "This is a private key, not words." notice'},
  {fg: 'textPlaceholder', bg: FIELD, kind: 'text', where: 'Name profile: field placeholder'},
  {fg: 'textPlaceholder', bg: FIELD_LIGHT, kind: 'text', where: 'Receive amount, old-wallet password: field placeholder'},
  {fg: 'textPlaceholder', bg: SCREEN, kind: 'large', where: 'Home: zero balance "0.00" (48 px)'},
  {fg: 'accent', bg: SCREEN, kind: 'text', where: 'Money: selected range'},
  {fg: 'accent', bg: ROW, kind: 'text', where: 'Home: "See all" under the activity rows'},
  {fg: 'text', bg: ['accentFill'], kind: 'text', where: 'Sheets: accent button label ("Create request", "Go to Home")'},
  {fg: 'primary', bg: SCREEN, kind: 'text', where: 'Text links (ValuButton TextLink) on screens and sheets'},
  {fg: 'textOnPrimary', bg: ['primary'], kind: 'text', where: 'All screens: primary button label; Money: "See details" pill'},
  {fg: '#525252', bg: ['primary'], kind: 'text', where: 'Import way sheet: big option body'},
  {fg: 'surface', bg: ['error'], kind: 'text', where: 'Account: danger button label'},
  {fg: 'error', bg: SCREEN, kind: 'text', where: 'All forms: error text under a field'},
  {fg: 'error', bg: ROW, kind: 'text', where: 'Account: "Remove" row; refusal box'},
  {fg: 'highlight', bg: SCREEN, kind: 'text', where: 'Welcome, Name profile: "Test network" label'},
  {fg: 'highlight', bg: ROW, kind: 'text', where: 'Coin detail: "Pending"; Account: "Not backed up"'},
  {fg: 'highlight', bg: CARD, kind: 'text', where: 'Home: credential offer tag'},
  {fg: 'androidActive', bg: CARD, kind: 'text', where: 'Home: share request tag'},
  {fg: 'successSoft', bg: ROW, kind: 'text', where: 'Coin detail: incoming amount'},
  {fg: 'androidActive', bg: ANDROID_BAR, kind: 'text', where: 'Android tab bar: selected label'},
  // Round 2 (merge of main 9b7cea61): the transaction sheet (Money > a coin > a transaction row).
  // Its fill is surface (Android, iOS before 26; iOS 26 Liquid Glass: a person checks).
  {fg: {color: 'textSecondary', opacity: 0.8}, bg: SCREEN, kind: 'text', where: 'Transaction sheet: date, amount label, fiat value, row labels'},
  {fg: 'successSoft', bg: SCREEN, kind: 'text', where: 'Transaction sheet: incoming amount'},
  {fg: 'highlight', bg: [...SCREEN, '#FFD56F24'], kind: 'text', where: 'Transaction sheet: "Pending" badge'},
  {fg: 'successSoft', bg: [...SCREEN, '#90F99324'], kind: 'text', where: 'Transaction sheet: "Confirmed" badge'},
  {fg: '#6DB4FF', bg: SCREEN, kind: 'text', where: 'Transaction sheet: "View in explorer"'},
  {fg: 'textSecondary', bg: ANDROID_BAR, kind: 'text', where: 'Android tab bar: label'},
  // Icons, borders, outlines, rule 2
  {fg: 'text', bg: ANDROID_BAR, kind: 'graphic', where: 'Android tab bar: icon'},
  {fg: 'androidActive', bg: ANDROID_PILL, kind: 'graphic', where: 'Android tab bar: selected icon on the pill'},
  {fg: 'accent', bg: FIELD, kind: 'graphic', where: 'All forms: focused field border'},
  {fg: 'error', bg: FIELD, kind: 'graphic', where: 'All forms: field border with an error'},
  {fg: 'text', bg: FIELD, kind: 'graphic', where: 'Sign in, passwords, Receive amount: field border'},
  {fg: 'borderField', bg: CARD, kind: 'graphic', where: 'Import cloud, NFC password: field outline on surfaceCard'},
  {fg: 'borderField', bg: FIELD, kind: 'graphic', where: 'Name profile, Import key, Import cloud, NFC password, password pill, phrase words: field outline'},
  {fg: 'text', bg: ['accent'], kind: 'graphic', where: 'Manage profiles: icon on the accent badge'},
  {fg: 'accent', bg: SCREEN, kind: 'graphic', where: 'Share request: selected choice outline; Account tile outline'},
  {fg: 'textMuted', bg: SCREEN, kind: 'graphic', where: 'Share request: empty choice circle'},
  {fg: 'error', bg: SCREEN, kind: 'graphic', where: 'Create password: weak strength segment'},
  {fg: 'highlight', bg: SCREEN, kind: 'graphic', where: 'Create password: fair strength segment'},
  {fg: 'success', bg: SCREEN, kind: 'graphic', where: 'Create password: strong strength segment'},
  {fg: 'primary', bg: ['surface', 'progressTrack'], kind: 'graphic', where: 'Onboarding, Backup: progress bar fill on its track'},
  {fg: '#FFFFFF66', bg: SCREEN, kind: 'graphic', where: 'Sheets: drag handle (the Close element for screen readers)'},
  {fg: 'text', bg: ['surface', 'fillIconButton'], kind: 'graphic', where: 'Home: scan and settings icon buttons; copy button (transaction sheet)'},
  // Merge of main bf6de589: the Android back and close circle (fillBackButton, 40 dp) with its white icon.
  {fg: 'text', bg: ['surface', 'fillBackButton'], kind: 'graphic', where: 'Android: back circle on a page; close circle on a tall sheet'},
  {fg: 'text', bg: ['surfaceCard', 'fillBackButton'], kind: 'graphic', where: 'Android: close circle in the Home Scan QR band'},
  {fg: 'text', bg: ['surfaceRaised', '#00000080', 'fillBackButton'], kind: 'graphic', where: 'Android: close circle on Onboarding Scan QR before the camera starts (over the 50 % scrim)'},
  {fg: 'text', bg: ['#FFFFFF', 'fillBackButton'], kind: 'graphic', where: 'Android: back or close circle on the brightest case (a white camera frame, the light end of the onboarding gradient)'},
  // Close button of a Home row (Valu ID ready, Verify your identity; home/IdentityRow.js).
  {fg: 'textSecondary', bg: ['surfaceCard'], kind: 'graphic', where: 'iOS Home row: close xmark (TipKit form, no fill)'},
  {fg: 'text', bg: ['surfaceCard'], kind: 'graphic', where: 'Android Home row: close icon button (no fill)'},
  // Profile tab ring (Option B): the selected label colour around the look.
  {fg: 'androidActive', bg: ['androidBar', 'androidActivePill'], kind: 'graphic', where: 'Android tab bar: ring of the selected Profile look'},
];
