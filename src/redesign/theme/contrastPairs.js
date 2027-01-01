// Every real text/background and icon/background pair of the redesign, with its WCAG 2.2 minimum.
// This table is the one place for the contrast numbers: the contrast test
// (theme/__tests__/contrast.test.js) and `corepack pnpm a11y` read it, and the accessibility skill
// points here.
//
// fg: one colour (a token name or a hex value), optionally {color, opacity} for a node opacity (a
//   number, or a token name: opacityQuiet, opacityZero).
// bg: the background, bottom layer first; a layer with alpha is painted over the ones below it.
// kind: 'text' (rule 1, below 24 px or 18.5 px bold), 'large' (rule 1, 24 px and up, or 18.5 px
//   bold and up), 'graphic' (rule 2: an icon that carries meaning, a field border, a control outline).
// where: the screen and the element, so a failure says what to look at.
//
// Add a pair when a screen puts a colour on a background that is not in this table yet.
// Not in the table (a person checks them, see the accessibility skill): text on the onboarding
// gradient, on a credential card colour (issuer colours), on iOS Liquid Glass (system material),
// and decorative icons next to a text that names them (Money action card discs, the balance mark).

// Every pair is measured in the dark set, in the light set and in the light set inside a sheet
// (theme/tokens.js, palettes). set: 'dark' or 'light' for a pair of one set only.
export const SETS = [
  {name: 'dark', set: 'dark', colors: palettes.dark.page},
  {name: 'light', set: 'light', colors: palettes.light.page},
  {name: 'light, in a sheet', set: 'light', colors: palettes.light.sheet},
];
export const pairsOf = set => PAIRS.filter(p => !p.set || p.set === set.set);

export const MINIMUM = {text: 4.5, large: 3, graphic: 3}; // Level AA: the gate (a test fails)
export const TARGET = {text: 7, large: 4.5}; // Level AAA: a warning in `corepack pnpm a11y`

import {palettes} from './tokens';
import {PROFILE_COLORS, checkColorOn} from '../accounts/accountList';

// Backgrounds as layer stacks.
const SCREEN = ['surface'];
const CARD = ['surfaceCard'];
const ROW = ['surface', 'fillSubtle']; // activity rows, action cards, lists, money cards
const FIELD = ['surface', 'fillField']; // text fields
const FIELD_LIGHT = ['surface', 'fillFieldSoft']; // password, unlock, Receive amount, old-wallet password fields
const RAISED = ['surfaceRaised']; // tiles, the suggestion bar
const SHEET = ['sheet'];
const ANDROID_BAR = ['androidBar'];
const ANDROID_PILL = ['androidBar', 'androidActivePill'];

export const PAIRS = [
  // Edit profile (Max 2026-12-17). iOS: the inset Name and Valu ID rows (surface) on the sheet
  // (surfaceCard); the placeholder "Required" is white at 52 % (textPlaceholder, 47 %, gave 4.47:1
  // on this row). The letter placeholder of the profile photo: white on the grey gradient (#5E5E61
  // at the top, the lighter end).
  {fg: 'text', bg: ['sheetTall', 'fillInset'], kind: 'text', where: 'Edit profile (iOS): Name and Valu ID row text'},
  {fg: 'textPlaceholderInset', bg: ['sheetTall', 'fillInset'], kind: 'text', where: 'Edit profile (iOS): Name row placeholder "Required"'},
  {fg: 'error', bg: ['sheetTall', 'fillInset'], kind: 'graphic', where: 'Edit profile (iOS): Name row edge with an error'},
  {fg: 'textSecondary', bg: ['sheetTall'], kind: 'text', where: 'Edit profile (iOS): section headers and footers on the sheet'},
  // The request sheets (requests/parts.js): the refused page, the discs and the words of a row.
  {fg: 'text', bg: ['sheetTall'], kind: 'large', where: 'Request sheet: title of a refused request'},
  {fg: 'warningIcon', bg: ['sheetTall'], kind: 'graphic', where: 'Request sheet: shield of a refused request'},
  {fg: 'highlight', bg: ['sheetTall', 'fillSubtle'], kind: 'text', where: 'Request sheet: warning word of a row'},
  {fg: 'text', bg: ['sheetTall', 'fillSubtle'], kind: 'text', where: 'Request sheet: row label and fact value'},
  {fg: 'textSecondary', bg: ['sheetTall', 'fillSubtle'], kind: 'text', where: 'Request sheet: row value, fact label and notice'},
  // The name field (requests/parts.js NameField) on the sheet.
  {fg: 'text', bg: ['sheetTall', 'fillField'], kind: 'text', where: 'Request sheet: name in the name field'},
  {fg: 'textSecondary', bg: ['sheetTall', 'fillField'], kind: 'text', where: 'Request sheet: the rest of the ID behind the name'},
  {fg: 'textPlaceholder', bg: ['sheetTall', 'fillField'], kind: 'text', where: 'Request sheet: name field placeholder'},
  ...['borderField', 'accent', 'error', 'success'].map(fg => ({fg, bg: ['sheetTall', 'fillField'], kind: 'graphic', where: `Request sheet: name field edge or mark (${fg})`})),
  {fg: 'success', bg: ['sheetTall'], kind: 'text', where: 'Request sheet: "This name is free."'},
  ...['actionReceive', 'actionSell', 'discWarning', 'discQuiet'].map(disc => ({fg: 'textOnAccent', bg: [disc], kind: 'graphic', ...(disc === 'actionSell' ? {set: 'light'} : null), where: `Request sheet: icon in the ${disc} disc of a row`})),
  // The text field of a request page (requests/fields.js): amount, recipient, password of a link.
  {fg: 'text', bg: ['sheetTall', 'fillFieldSoft'], kind: 'text', where: 'Request sheet: text field'},
  {fg: 'textSecondary', bg: ['sheetTall', 'fillFieldSoft'], kind: 'text', where: 'Request sheet: currency in the amount field'},
  {fg: 'textPlaceholder', bg: ['sheetTall', 'fillFieldSoft'], kind: 'text', where: 'Request sheet: placeholder of a text field'},
  ...['borderFieldStrong', 'accent', 'error'].map(fg => ({fg, bg: ['sheetTall', 'fillFieldSoft'], kind: 'graphic', where: `Request sheet: edge of a text field (${fg})`})),
  {fg: 'error', bg: ['sheetTall'], kind: 'text', where: 'Edit profile (iOS): Name footer error on the sheet'},
  {fg: 'textOnAccent', bg: ['#5E5E61'], kind: 'large', where: 'Profile photo placeholder: the letter on the grey gradient (lighter end)'},
  // Create a Valu@ address (mockup v2): the added part after the typed name, the prepared tag (its
  // gradient stops), the status line and the marks at the end of the field.
  {fg: 'idSuffix', bg: [...SCREEN, ...FIELD], kind: 'text', where: 'Create a Valu@ address: "_4821.valuid@" after the name'},
  {fg: '#3D3D3D', bg: ['#21CBFF', '#33E4BF', '#45FC7E'], kind: 'text', where: 'Create a Valu@ address: the ID in the gradient tag'},
  {fg: '#3D3D3D', bg: ['#21CBFF', '#33E4BF', '#45FC7E'], kind: 'graphic', where: 'Create a Valu@ address: user-check and pencil icons of the tag'},
  {fg: 'success', bg: SCREEN, kind: 'text', where: 'Create a Valu@ address: "Available"'},
  {fg: 'success', bg: [...SCREEN, ...FIELD], kind: 'graphic', where: 'Create a Valu@ address: check mark at the end of the field'},
  {fg: 'error', bg: [...SCREEN, ...FIELD], kind: 'graphic', where: 'Create a Valu@ address: "!" mark at the end of the field'},
  {fg: 'badgeInk', bg: ['success', 'error'], kind: 'graphic', where: 'Create a Valu@ address: the glyph inside the check and "!" marks'},
  // Customize your profile: the check on a chosen emoji (dimmed item) and on each colour.
  {fg: 'textOnAccent', bg: ['surface', 'fillEmoji', 'dimEmoji'], kind: 'graphic', where: 'Customize your profile: check on the chosen emoji'},
  ...PROFILE_COLORS.map(c => ({fg: checkColorOn(c.color), bg: [c.color], kind: 'graphic', where: `Customize your profile: check on the chosen colour ${c.label}`})),
  // Text, rule 1
  {fg: 'text', bg: SCREEN, kind: 'text', where: 'All screens: titles, body, row titles'},
  {fg: 'text', bg: CARD, kind: 'text', where: 'Home: welcome card, request cards; Account card'},
  {fg: 'text', bg: ROW, kind: 'text', where: 'Home: activity rows; Money: action cards, coin list'},
  {fg: 'textOnAccent', bg: ['cameraBackdrop'], kind: 'text', where: 'Scan QR: text on the scanner screen before the camera starts'},
  {fg: 'textSecondary', bg: SCREEN, kind: 'text', where: 'Onboarding Scan QR: hint on its backing over the camera'},
  {fg: 'error', bg: SCREEN, kind: 'text', where: 'Onboarding Scan QR: error on the hint backing over the camera'},
  {fg: 'error', bg: CARD, kind: 'text', where: 'Home Scan QR: error in the top band'},
  {fg: 'textSecondary', bg: SCREEN, kind: 'text', where: 'All screens: subtitles, body under titles'},
  {fg: 'textSecondary', bg: CARD, kind: 'text', where: 'Home: request card meta; Account: card lines'},
  {fg: 'textSecondary', bg: ROW, kind: 'text', where: 'Home: activity row body and time'},
  {fg: {color: 'textSecondary', opacity: 'opacityQuiet'}, bg: SCREEN, kind: 'text', where: 'Onboarding: done and next step labels; Create password footnote'},
  {fg: {color: 'textSecondary', opacity: 0.8}, bg: ROW, kind: 'text', where: 'Money details, Coin detail: quiet captions'},
  {fg: 'trail', bg: CARD, kind: 'graphic', where: 'Home: chevron and close mark of the Valu ID row and the identity check row (textSecondary at 80 %)'},
  {fg: {color: 'textSecondary', opacity: 'opacityZero'}, bg: SCREEN, kind: 'text', where: 'Home: zero crypto amount caption'},
  {fg: {color: 'textSecondary', opacity: 'opacityQuiet'}, bg: ROW, kind: 'text', where: 'Import recovery phrase, Backup words: word number in a word field'},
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
  {fg: 'textOnAccent', bg: ['accentFill'], kind: 'text', where: 'Sheets: accent button label ("Create request", "Go to Home")'},
  {fg: 'primary', bg: SCREEN, kind: 'text', where: 'Text links (ValuButton TextLink) on screens and sheets'},
  {fg: 'textOnPrimary', bg: ['primary'], kind: 'text', where: 'All screens: primary button label; Money: "See details" pill'},
  {fg: 'textOnPrimaryQuiet', bg: ['primary'], kind: 'text', where: 'Import way sheet: big option body'},
  {fg: 'textOnDanger', bg: ['error'], kind: 'text', where: 'Account: danger button label'},
  {fg: 'error', bg: SCREEN, kind: 'text', where: 'All forms: error text under a field'},
  {fg: 'error', bg: ROW, kind: 'text', where: 'Account: "Remove" row; refusal box'},
  {fg: 'highlight', bg: SCREEN, kind: 'text', where: 'Welcome, Name profile: "Test network" label'},
  {fg: 'highlight', bg: ROW, kind: 'text', where: 'Coin detail: "Pending"; Account: "Not backed up"'},
  {fg: 'highlight', bg: CARD, kind: 'text', where: 'Home: credential offer tag'},
  {fg: 'androidActive', bg: CARD, kind: 'text', where: 'Home: share request tag'},
  {fg: 'successSoft', bg: ROW, kind: 'text', where: 'Coin detail: incoming amount'},
  {fg: 'androidActive', bg: ANDROID_BAR, kind: 'text', where: 'Android tab bar: selected label'},
  // Round 2 (merge of main 9b7cea61): the transaction sheet (Money > a coin > a transaction row).
  // Its fill is the solid sheet colour.
  {fg: {color: 'textSecondary', opacity: 0.8}, bg: SHEET, kind: 'text', where: 'Transaction sheet: date, amount label, fiat value, row labels'},
  {fg: 'successSoft', bg: SHEET, kind: 'text', where: 'Transaction sheet: incoming amount'},
  {fg: 'highlight', bg: [...SHEET, 'fillPending'], kind: 'text', where: 'Transaction sheet: "Pending" badge'},
  {fg: 'successSoft', bg: [...SHEET, 'fillConfirmed'], kind: 'text', where: 'Transaction sheet: "Confirmed" badge'},
  {fg: 'link', bg: SHEET, kind: 'text', where: 'Transaction sheet: "View in explorer"'},
  {fg: 'textSecondary', bg: ANDROID_BAR, kind: 'text', where: 'Android tab bar: label'},
  // Icons, borders, outlines, rule 2
  {fg: 'text', bg: ANDROID_BAR, kind: 'graphic', where: 'Android tab bar: icon'},
  {fg: 'androidActive', bg: ANDROID_PILL, kind: 'graphic', where: 'Android tab bar: selected icon on the pill'},
  {fg: 'accent', bg: FIELD, kind: 'graphic', where: 'All forms: focused field border'},
  {fg: 'error', bg: FIELD, kind: 'graphic', where: 'All forms: field border with an error'},
  {fg: 'borderFieldStrong', bg: FIELD_LIGHT, kind: 'graphic', where: 'Sign in, passwords, Receive amount: field border'},
  {fg: 'borderField', bg: CARD, kind: 'graphic', where: 'Import cloud, NFC password: field outline on surfaceCard'},
  {fg: 'borderField', bg: FIELD, kind: 'graphic', where: 'Name profile, Import key, Import cloud, NFC password, password pill, phrase words: field outline'},
  {fg: 'textOnAccent', bg: ['accent'], kind: 'graphic', where: 'Manage profiles: icon on the accent badge'},
  {fg: 'accent', bg: SCREEN, kind: 'graphic', where: 'Share request: selected choice outline; Account tile outline'},
  {fg: 'textMuted', bg: SCREEN, kind: 'graphic', where: 'Share request: empty choice circle'},
  {fg: 'error', bg: SCREEN, kind: 'graphic', where: 'Create password: weak strength segment'},
  {fg: 'highlight', bg: SCREEN, kind: 'graphic', where: 'Create password: fair strength segment'},
  {fg: 'success', bg: SCREEN, kind: 'graphic', where: 'Create password: strong strength segment'},
  {fg: 'primary', bg: ['surface', 'progressTrack'], kind: 'graphic', where: 'Onboarding, Backup: progress bar fill on its track'},
  {fg: 'sheetHandle', bg: SHEET, kind: 'graphic', where: 'Sheets: drag handle (the Close element for screen readers)'},
  {fg: 'text', bg: ['surface', 'fillGlass'], kind: 'graphic', where: 'Home: scan icon button; Coin detail: chart step buttons'},
  {fg: 'text', bg: [...SHEET, 'fillIconButton'], kind: 'graphic', where: 'Transaction sheet: copy button'},
  {fg: 'text', bg: [...ROW, 'fillIconButton'], kind: 'graphic', where: 'Coin detail: arrow in the disc of a transaction row'},
  {fg: 'successSoft', bg: [...ROW, 'fillIconButton'], kind: 'graphic', where: 'Coin detail: incoming arrow in the disc of a transaction row'},
  // Merge of main bf6de589: the Android back and close circle (fillBackButton, 40 dp) with its white icon.
  {fg: 'text', bg: ['surface', 'fillBackButton'], kind: 'graphic', where: 'Android: back circle on a page; close circle on a tall sheet'},
  {fg: 'text', bg: ['surfaceCard', 'fillBackButton'], kind: 'graphic', where: 'Android: close circle in the Home Scan QR band'},
  {fg: 'text', bg: ['cameraBackdrop', '#00000080', 'fillBackButton'], kind: 'graphic', where: 'Android: close circle on Onboarding Scan QR before the camera starts (over the 50 % scrim)'},
  {fg: 'text', bg: ['#FFFFFF', 'fillBackButton'], kind: 'graphic', where: 'Android: back or close circle on the brightest case (a white camera frame, the light end of the onboarding gradient)'},
  // Close button of a Home row (Valu ID ready, Verify your identity; home/IdentityRow.js).
  {fg: 'textSecondary', bg: ['surfaceCard'], kind: 'graphic', where: 'iOS Home row: close xmark (TipKit form, no fill)'},
  {fg: 'text', bg: ['surfaceCard'], kind: 'graphic', where: 'Android Home row: close icon button (no fill)'},
  // Light set (2026-12-25): pairs the dark design has under another name or did not list.
  {fg: 'text', bg: ['#000000', 'fillBackButton'], kind: 'graphic', where: 'Android: back or close circle on the darkest case (a black camera frame)'},
  {fg: 'text', bg: [...SCREEN, 'buttonSubtle'], kind: 'text', where: 'All screens: label of the second button'},
  {fg: 'text', bg: [...SCREEN, 'fillTile'], kind: 'text', where: 'Import way sheet: title of a row or a tile'},
  {fg: 'textSecondary', bg: [...SCREEN, 'fillTile'], kind: 'text', where: 'Import way sheet: body of a row'},
  {fg: 'error', bg: [...SCREEN, 'fillTile'], kind: 'text', where: 'Edit profile (Android): "Remove photo" in the photo sheet'},
  {fg: 'error', bg: ['surface', 'fillSubtle', 'fillError'], kind: 'graphic', where: 'Import recovery phrase, Backup words: edge of a wrong word'},
  {fg: 'text', bg: ['surface', 'fillError'], kind: 'text', where: 'Backup words: a wrong word'},
  {fg: 'text', bg: ['surface', 'fillChosen'], kind: 'text', where: 'Backup words: a chosen word'},
  {fg: 'text', bg: RAISED, kind: 'text', where: 'Profile letter; the "Add profile" plus'},
  {fg: 'warningIcon', bg: CARD, kind: 'graphic', where: 'Home: shield of the backup card'},
  {fg: 'warningIcon', bg: SCREEN, kind: 'graphic', where: 'Onboarding: step icon'},
  {fg: 'accentIcon', bg: SCREEN, kind: 'graphic', where: 'Use Face ID, Lock Valu Wallet: step icon'},
  {fg: 'accentIconSoft', bg: SCREEN, kind: 'graphic', where: 'Backup words: step icon'},
  {fg: 'success', bg: ['fillAvatarBackup'], kind: 'graphic', where: 'Home: shield of the "Backed up" activity row'},
  {fg: 'badgeInk', bg: ['primary'], kind: 'graphic', where: 'Home: arrow and clock of the identity check badge'},
  {fg: 'badgeInk', bg: ['warningIcon'], kind: 'graphic', where: 'Home: "!" of the identity check badge'},
  {fg: 'movingSegment', bg: [...SCREEN, 'movingTrack'], kind: 'graphic', where: 'Valu ID sheet: moving bar on its track'},
  // Light only: the dark design has these below 3:1, and the dark set does not change. The bars have
  // a second way (the amount and the range in words); the discs have a title under them.
  {fg: 'chartBar', bg: SCREEN, kind: 'graphic', set: 'light', where: 'Money: chart bar'},
  {fg: 'chartBarSelected', bg: SCREEN, kind: 'graphic', where: 'Money: selected chart bar'},
  ...['actionReceive', 'actionTransfer', 'actionBuy', 'actionSell'].map(disc => ({fg: 'textOnAccent', bg: [disc], kind: 'graphic', set: 'light', where: 'Money: icon in an action disc'})),
  ...['outlineStart', 'outlineMiddle', 'outlineEnd'].map(stop => ({fg: stop, bg: SCREEN, kind: 'graphic', where: 'Home: outline of the pass cards and the Valu ID hexagon'})),
  {fg: 'borderPill', bg: SCREEN, kind: 'graphic', where: 'Receive Credential: outline of the name pill'},
  // Found by the review of the light set (Codex, 2026-12-25). In the dark set Android paints the opaque
  // accent behind selected text, as before.
  {fg: 'text', bg: [...SHEET, 'selection'], kind: 'text', set: 'light', where: 'Android text fields: selected text on its highlight'},
  {fg: {color: 'text', opacity: 'opacityDot'}, bg: ['sheetTall'], kind: 'graphic', where: 'Valu ID sheet: dot of a page that is not shown'},
  {fg: {color: 'textSecondary', opacity: 'opacityQuiet'}, bg: SCREEN, kind: 'graphic', where: 'Backup: check of a done step'},
  ...['outlineStart', 'outlineMiddle', 'outlineEnd'].map(stop => ({fg: {color: stop, opacity: 'outlineBackOpacity'}, bg: RAISED, kind: 'graphic', where: 'Home: back cards of the identity check tile'})),
  // Android QA of the light set (2026-12-25). A disabled control is exempt (WCAG 1.4.3); the light
  // set holds its label at the text minimum anyway.
  {fg: 'textDisabled', bg: ['fillDisabled'], kind: 'text', set: 'light', where: 'All screens: label of a disabled main button'},
  {fg: 'text', bg: ['sheet', 'fillItemRow'], kind: 'text', set: 'light', where: 'Remove profile sheet: name on the account row'},
  {fg: 'textSecondary', bg: ['sheet', 'fillItemRow'], kind: 'text', set: 'light', where: 'Remove profile sheet: Valu ID on the account row'},
  // Profile tab ring (Option B): the selected label colour around the look.
  {fg: 'androidActive', bg: ['androidBar', 'androidActivePill'], kind: 'graphic', where: 'Android tab bar: ring of the selected Profile look'},
  // Send and Convert (transfer/), a full-height sheet with cards on it.
  {fg: 'text', bg: ['segmentOn'], kind: 'text', where: 'Transfer, iOS: the chosen part of the Send | Convert switch'},
  {fg: 'textSecondary', bg: ['sheetTall', 'fillTilePressed'], kind: 'text', where: 'Transfer, iOS: the other part of the switch'},
  {fg: 'text', bg: ['sheetTall', 'fillChosenAccent'], kind: 'text', where: 'Transfer: chosen row; Android segmented button, light'},
  {fg: 'textSecondary', bg: ['sheetTall', 'fillChosenAccent'], kind: 'text', where: 'Transfer: second line of a chosen row'},
  ...['text', 'textSecondary', 'link', 'highlight', 'error', 'successSoft'].map(fg => ({fg, bg: ['sheetTall', 'fillSubtle'], kind: 'text', where: `Transfer: a card (${fg})`})),
  ...['link', 'highlight', 'error', 'textPlaceholder'].map(fg => ({fg, bg: ['sheetTall'], kind: 'text', where: `Transfer: the page (${fg})`})),
  {fg: 'textPlaceholder', bg: ['sheetTall', 'fillSubtle'], kind: 'large', where: 'Transfer: an empty amount on a card'},
];
