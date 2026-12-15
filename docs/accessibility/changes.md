# Accessibility changes (step 3)

Corrections in `src/redesign/` that make `corepack pnpm a11y` pass (24 failures before, see
`baseline.md`; 0 after), and the corrections found by review (rules 3, 9, 10, 11, 12 and screen
reader names). Rule numbers: `.claude/skills/accessibility/SKILL.md`. Contrast values: WCAG 2.2,
computed by `src/redesign/theme/contrast.js`.

Colour changes keep the hue and move only as far as the AA minimum needs.

## Colour

| Screen and how to reach it | Component | Before | After | Rule | Why |
| --- | --- | --- | --- | --- | --- |
| Account tab > Manage accounts: "Add an account"; Money > a coin > chart range row (selected range); Home: "See all" under Activity; every focused text field outline; Share request: selected choice outline; iOS tab bar: selected tint | token `accent` (`theme/tokens.js`) | `#1F89FA`, 4.16:1 on `surface` | `#2E91FA`, 4.53:1 | 1 | Accent text was below 4.5:1 on the screen colour |
| Money > Receive > "Create request", "Share"; Onboarding > Creating > "Go to wallet"; Home > back-up sheet "Back up now"; Scan > camera sheet "Allow camera"; Welcome > test network sheet; Backup > wallet password "Continue" | accent button fill, new token `accentFill` (`components/ValuButton.js`) | `#1F89FA`, white label 3.49:1 | `#0573E9`, white label 4.53:1 | 1 | White text on the accent blue was below 4.5:1 |
| Onboarding > Create > Name your account (placeholder); Money > Receive > Request amount (placeholder "0"); Account > open an old-wallet account (password placeholder); Home of an empty wallet: balance "0.00" | token `textPlaceholder` | `#FFFFFF66` (40 %), 3.79:1 on the dark field fill, 3.6:1 on the light one (`#0000000F`) | `#FFFFFF79` (47.5 %), 4.79:1 and 4.54:1 | 1 | Placeholder text was below 4.5:1 |
| Home of a wallet with a zero coin: the coin amount caption under the coin name | `HomeScreen.js` asset row | `textSecondary` at opacity 0.4, 3.23:1 | opacity 0.53, 4.54:1 | 1 | Caption was below 4.5:1 |
| Onboarding > Create > Name your account; Onboarding > Import > Private key; Import > Cloud backup > password; Import > Chip > password; Backup > Chip backup > Lock (password pills); wallet password sheet; Import > Recovery phrase (word fields) | field outline, new token `borderField` (`NameProfile.js`, `ImportKey.js`, `ImportCloud.js`, `ImportNfcPassword.js`, `components/PasswordPill.js`, `components/PhraseGrid.js` word fields only) | none (`transparent`) or `border` `#FFFFFF1A`, 1.35:1 | `#FFFFFF55` (white 33 %), 3.04:1 on the field fill, 3.03:1 on `surfaceCard` | 2 | A text field with only a dark fill had no visible edge |
| Identity check (Credentials > Proof of Personhood > Verify identity, the native Sumsub screens): hints, captions, "Powered by"; country search field placeholder | `src/utils/sumsub/sumsubTheme.js` `contentWeak`, `fieldPlaceholder` | `#737373`, 3.07:1 on `#292929`; `#777777`, 3.8:1 on the field fill `#1C1C1C` | `#909090`, 4.557:1 (`#8F8F8F` gives 4.499:1, under 4.5); `#848484`, 4.56:1 | 1 | Small SDK text was below 4.5:1 (Max, 2026-12-14, q0133) |

## Size and layout

| Screen and how to reach it | Component | Before | After | Rule | Why |
| --- | --- | --- | --- | --- | --- |
| Account tab: account pill under the big letter tile | `AccountTab.js` pill | `height: 40`, no hitSlop | `minHeight: 40`, `hitSlop={4}` | 4, 6 | Touch area 40; the fixed height could cut text at 200 % |
| Password eye buttons: Create password, Change password, Unlock (sign in), Import cloud, Import chip, password pills | eye `Pressable` (`PasswordFields.js`, `PasswordPill.js`, `ReturningUser.js`, `ImportCloud.js`, `ImportNfcPassword.js`) | `hitSlop={12}` (44) | `hitSlop={14}` (48) | 4 | Below 48 dp on Android |
| Account > Manage accounts: "Add an account" row; Backup > Verify words: word chips; Import > Recovery phrase: "Scan QR" pill and "12 words / 24 words" switch; Money > a coin: "places" line (32 high); Money > a coin: chart ranges; Money > Receive: "Change address" | `ManageAccounts.js`, `VerifyPhrase.js`, `Layout.js` PillButton, `PhraseGrid.js` Segmented, `CoinDetailScreen.js`, `money/parts.js` RangeRow, `ReceiveSheet.js` | 44 (places line 32), no hitSlop | `hitSlop` 2 (places line 8; ranges top and bottom 2) | 4 | Below 48 dp on Android (places line below 44 on iOS); no visible change |
| none (token not used by a screen today) | `type.tab` token | 10 / 12 | 11 / 13 | 5 | 11 is the smallest text size |
| Account tab, Manage accounts, Select account: the letter in the account tile | `AccountUi.js` AccountTile | `allowFontScaling={false}` | `maxFontSizeMultiplier={1}` with an `a11y-reason:` comment | 6 | The letter is a picture in a fixed circle; the account name next to it scales. No visible change |

## Found by review

| Screen and how to reach it | Component | Before | After | Rule | Why |
| --- | --- | --- | --- | --- | --- |
| Android, bottom bar on any main tab | `AndroidTabIcon.js`, `AndroidTabBar.js` | selected tab: colour and a faint pill (pill 1.15:1 on the bar); all labels SemiBold | selected icon line 2.25 (others 1.5); selected label SemiBold, others Regular | 3 | A second sign for the selected tab |
| Backup > Chip backup > Lock; wallet password sheet | `components/PasswordPill.js` | placeholder was the only label (or none) | visible label above the pill ("Chip password", "Repeat password", "Wallet password", "Password") | 9 | Placeholder is not a label |
| Import > Cloud backup > password; Import > Chip > password; Import > Private key; Account > old-wallet account password; Money > Receive > Request amount | `ImportCloud.js`, `ImportNfcPassword.js`, `ImportKey.js`, `AccountsContext.js`, `ReceiveSheet.js` | no label, or placeholder only | visible label above the field ("Backup password", "Chip password", "Private key", "Password", "Amount") | 9 | Each field has a visible label that stays |
| Name your account (name taken) | `NameProfile.js` | "An account with this name already exists." | "... Choose a different name." | 10 | The error says how to correct it |
| Create password, Change password, Cloud password, Chip password (passwords differ) | `CreatePassword.js`, `ChangePassword.js`, `CloudPassword.js`, `ChipPassword.js` | "Passwords do not match." | "... Enter the same password in both fields." | 10 | The error says how to correct it |
| Onboarding > Connect account (or Import > Recovery phrase) > Scan QR | hint and error under the frame (`onboarding/screens/ScanQr.js`) | text straight on the camera image under a 50 % black scrim (white frame: hint 3.3:1, error 1.4:1) | the text on a rounded `surface` backing (radius 20, padding 8 / 12), 5.24:1 or more | 1 | Text over live video cannot keep 4.5:1 without a backing |
| Onboarding > Create password; Unlock (sign in); Money > Receive > Request amount; Account > old-wallet account password | text field (`PasswordFields.js`, `ReturningUser.js`, `ReceiveSheet.js`, `AccountsContext.js`) | input 18 (19) high inside a field padded 16 top and bottom; fixed height | the input fills the field: field `minHeight` 52 (53), input `minHeight` 50 (51), no fixed height; same look | 4, 6 | A tap on the padding did not focus the field; large text was cut |
| Money > a coin > chart range row | selected range (`money/parts.js`) | accent colour only | accent colour and underline | 3 | A second sign for the selected range |
| All forms with an error under a field (iOS) | `ErrorText` (`components/Layout.js`) | live region (Android only) and alert role | also announced once on iOS when it appears or changes | 10 | VoiceOver did not read a new error while the focus stayed in the field |
| Onboarding and Backup: moving between steps | `components/stackMotion.js` | 8 % slide with the fade, also with Reduce Motion | with Reduce Motion: fade only | 11 | Motion stops with Reduce Motion |

Screen reader only (no visible change): the "12 words / 24 words" switch, the chart ranges and the
Verify words chips report `checked` (role radio) instead of `selected`; photos in credential cards
and share requests and the Home hexagon background keep their colours under Smart Invert
(`accessibilityIgnoresInvertColors`); the hidden text-field warm-up on the start screen is not a
screen reader element.

Checked and already right: Reanimated motion (tab motion, sheets, reorder, spinners) follows Reduce
Motion by default, and the onboarding gradient and Welcome use `useReducedMotion`; the sheet drag
handle is a "Close" button for screen readers; Manage accounts has "Move up" / "Move down"
actions for the drag reorder; the Account tab long press has a "Select account" action; Scan QR
(onboarding and Home) has an instruction line and a Close button, and the Home scanner also has
"Paste a request" (the handoff point is outdated); Unlock, Create password and Name your account already had visible labels; the
error texts are announced on Android (`ErrorText` live region; iOS now announces them, see above). No user time limit found.
The Home scanner shows its hint and errors in an opaque top band (`surfaceCard`).

## Needs Max's eye

- Accent blue: text and outlines are now `#2E91FA` (a little lighter), the accent button fill is
  `#0573E9` (visibly darker than the design's `#1F89FA`). The design blue cannot pass both ways:
  white on it is 3.49:1 and it on `#292929` is 4.16:1. The icon SVGs that hold `#1F89FA` literally
  (`plusAccent`, the person step icon) and the Receive disc (`actionReceive`) are unchanged.
- Field outlines: the fields that had only a dark fill now have a 1 px white-33 % outline.
- Visible field labels where the Figma field has none (password pills, Import cloud, Import chip,
  Import key, Receive amount, old-wallet password).
- Placeholder and the zero balance "0.00" are 47.5 % white instead of 40 %.
- Onboarding Scan QR: the hint now sits on a dark rounded backing.
- Android tab bar: heavier selected icon and Regular unselected labels.
- iOS tab bar: the selected tab is the system tab bar (tint plus, on iOS 26, the system selection
  capsule). Done on 2026-12-14: on iOS 15 to 18 the selected tab has a filled icon (see "iOS tab bar,
  selected tab (rule 3)"); check in greyscale on a device.
- `DESIGN.md` still lists the old values (`accent`, `textPlaceholder`, no `accentFill`,
  `borderField`); it was out of this task's scope.

- Rule 12, not met: Manage accounts reorders accounts by drag only; screen readers have "Move up" /
  "Move down", but a sighted user who cannot drag has no button. The Money chart showed a value only
  by touching the chart (done on 2026-12-14: a tap pins a bar, two buttons step). The Manage accounts
  buttons are done too (see "A way without a gesture").
- Reduce Motion in Onboarding and Backup is read when a step opens: a change of the setting while a
  flow is open applies from the next step.

## Hand checks still open (device)

- Rule 6 at 200 % system text: fixed heights of fields and pills (56) and the fixed-size cards
  (173 x 154) may cut text.
- Rule 4 on Android: `hitSlop` does not reach past the parent view; the small hitSlop values above
  sit inside parent padding or gaps, but a device check should confirm.
- Contrast on the onboarding gradient, on credential card colours and on iOS Liquid Glass sheets
  (not computable from tokens).

## Round 2

Corrections after the merge of `main` at 9b7cea61 (findings: `baseline.md`, "Round 2").

### Size and colour (new screens)

| Screen and how to reach it | Component | Before | After | Rule | Why |
| --- | --- | --- | --- | --- | --- |
| Money > a coin > a transaction row > transaction sheet: copy buttons next to From, To, Message, Transaction ID | `components/CopyButton.js` | 44 x 44, no hitSlop | `hitSlop={2}` (48) | 4 | Below 48 dp on Android; no visible change |
| Money > a coin > a transaction row > transaction sheet | `money/TxSheet.js` colours | not in the contrast table | 5 pairs added to `theme/contrastPairs.js`; all pass AA (lowest 6.66:1) | 1 | No visible change |

### System text size (rule 6)

Before: every redesign text kept its size whatever the system setting (the app turns font scaling
off for all `Text` and `TextInput` in `patches/react-native+0.88.1.patch`). After: the redesign's
`Text` and `TextInput` come from `src/redesign/components/Text.js`, which turns scaling on; the old
wallet screens keep the app default (off). The gate fails on a `Text` or `TextInput` from
`react-native` in `src/redesign`. At a larger text size a line limit (`numberOfLines`) is lifted, so
names, addresses and titles wrap instead of ending in "...", and their rows grow; a text that shrinks
to fit (`adjustsFontSizeToFit`, the big balances) keeps its line.

| Screen and how to reach it | Component | Before | After | Rule | Why |
| --- | --- | --- | --- | --- | --- |
| Every redesigned screen | `components/Text.js` | fixed text size, one-line names cut with "..." | follows iOS Larger Text and Android font size; lines wrap when the text is larger | 6 | Text follows the system text size |
| Buttons on every screen (Continue, Create request, Back up now, ...) | `components/ValuButton.js` | `height: 50`, one line | `minHeight: 50`, label wraps, centred | 6 | A fixed height cut a large label |
| Home: credential offer and share request cards ("Accept", "Decline") | `credentials/HomeRequests.js` | `height: 40` | `minHeight: 40` | 6 | |
| Import > Private key; Import > Recovery phrase; Import > Chip; Backup > Chip password: link row under the form | `ImportKey.js`, `ImportPhrase.js`, `ImportNfcPassword.js`, `ChipPassword.js` | `height: 44` | `minHeight: 44` | 6 | |
| Import > Private key: key field | `ImportKey.js` | `height: 112` | `minHeight: 112` | 6 | |
| Import > Recovery phrase: word fields, word numbers, "12 words / 24 words" | `components/PhraseGrid.js` | heights 52, 50, 56, 44; number column 20 wide | minimum heights; number column `minWidth: 20` | 6 | "24" at 200 % did not fit 20 px |
| Backup > Verify words: word chips | `VerifyPhrase.js` | `height: 44` | `minHeight: 44` | 6 | |
| Welcome > Import: import way sheet (big option, two small options, row option) | `ImportWaySheet.js` | heights 124, 104, 72 | minimum heights | 6 | |
| Onboarding > Name your account: field | `NameProfile.js` | `height: 56` | `minHeight: 56` | 6 | |
| Backup > Choose a way: option rows | `ChooseWay.js` | `height: 58` | `minHeight: 58` | 6 | |
| Password pills (Backup > Chip backup > Lock, wallet password sheet) | `components/PasswordPill.js` | `height: 56` | `minHeight: 56` | 6 | |
| Import > Recovery phrase: "Scan QR" pill and other pill buttons | `components/Layout.js` PillButton | `height: 44` | `minHeight: 44` | 6 | |
| Money > a coin > a transaction row > transaction sheet: "Pending" / "Confirmed" badge | `money/TxSheet.js` | `height: 30` | `minHeight: 30`, padding 4 above and below | 6 | |
| Money > a coin, Money > details: chart ranges | `money/parts.js` RangeRow | 57 x 44 each, one row | minimum 57 x 44, the row wraps to a second line | 6 | Large range labels did not fit |
| Credentials tab: stacked cards (a card under another) | `credentials/CredentialCard.js` strip | bottom padding 12 | bottom padding 24, same height at default size | 6 | A wrapped title stays clear of the card in front (it covers 16) |
| Credential card: issuer logo letters | `CredentialCard.js` logo | `height: 32` | `minHeight: 32` | 6 | |
| Import > Recovery phrase, Backup words: word number in a word field | `theme/contrastPairs.js` | pair measured on the screen colour only | pair on the word field fill added: 5.92:1 | 1 | Found by the colour check review; passes |

Caps (each has its `a11y-reason:` next to it; `corepack pnpm a11y` lists them as rule 6 warnings):

| Where | Cap | Reason |
| --- | --- | --- |
| Account tile letter (Account tab, Manage accounts, Select account, Android tab bar) `accounts/AccountUi.js` | 100 % | The letter is a picture in a fixed circle; the account name next to it follows the system size (round 1) |
| Android tab bar labels `home/AndroidTabBar.js` | 150 %, then shrinks to fit its tab | The Material 3 bar is 80 dp high (room for 150 %) and five tabs share the width (72 dp each on a 360 dp phone): "Credentials" stays whole. TalkBack reads the full name |

Not capped: the iOS tab bar is the system tab bar (UIKit follows the system size and shows the
large content viewer on a long press).

Check at the largest text size (iOS Larger Text at the largest accessibility size, Android font
size and display size at maximum), most at risk first:

1. Account > Manage accounts: rows with the Move up / Move down buttons; long names wrap in a narrow
   column; the drag must still place rows on their own step.
2. Android tab bar: labels at 150 %, "Credentials" shrinks to fit; nothing cut at the bottom.
3. Money > a coin, Money > details: chart ranges wrap to two lines; balance shrinks to fit.
4. Import > Recovery phrase (24 words): word fields in two columns with numbers; the "12 words /
   24 words" switch.
5. Backup > Verify words: word chips three in a row.
6. Credentials tab: stacked cards with long titles (wrap above the card in front).
7. Money > a coin > a transaction: rows with an address and a copy button; the status badge.
8. Welcome > Import: import way sheet options (fixed design heights are now minimums).
9. Home: credential offer and share request cards (two buttons side by side).
10. Sheets with two buttons side by side (`Sheet.js` tight form): labels wrap inside the buttons.
11. Onboarding steps (`StepList`): step labels and the fixed artboard layout of Welcome.
12. Account tab: rows with a value at the right ("Security", "Backup") wrap under each other.

### A way without a gesture (rule 12)

| Screen and how to reach it | Component | Before | After | Rule | Why |
| --- | --- | --- | --- | --- | --- |
| Account > Manage accounts: each account row | `accounts/ManageAccounts.js` | order changes only by a drag on the handle (screen readers: actions on the handle) | a "Move up" and a "Move down" button on each row, left of the drag handle: chevron icon with no fill, 44 x 44 pt on iOS, 48 x 48 dp on Android, round ripple on Android, dimmed press on iOS; screen reader names "Move Alice up" / "Move Alice down"; off (dimmed, state "dimmed") at the top and bottom row. The drag stays | 12, 4, 8 | A visible way that needs no drag |
| Account > Manage accounts: each account row | `accounts/ManageAccounts.js`, `accounts/AccountUi.js` | rows on a fixed 60 high slot; the whole row was one screen reader element, so the handle inside it could not be reached on iOS | the step between rows is the highest measured row (at least 60 + 12, as before); the row's texts are one element and the buttons and handle are their own | 6, 8 | Rows grow with the system text size; each control is reachable |
| Money > a coin; Money > details: the chart | `money/parts.js` BarChart, `CoinDetailScreen.js`, `MoneyDetailsScreen.js` | the value shows only while a finger drags on the chart; screen readers heard "Value over time" | screen readers: one adjustable element; its value sums up the range ("From Today 1:00 AM, $10.00, to Now, $12.40. Low ..., High ..."); swipe up / down moves point by point and reads each point. No visible change | 12 | A way that needs no drag (screen readers) |
| Money > a coin; Money > details: the chart and the label row above it | `money/parts.js` BarChart, BalanceBlock, `useChartPoint`; `CoinDetailScreen.js`, `MoneyDetailsScreen.js` | the value shows only while a finger drags on the chart | a tap on the chart (no real movement) pins the bar: it keeps the selected colour, the label row shows its time and the amount its value. Two round buttons (30 circle, 48 touch area with `hitSlop`, fill `fillIconButton`, chevron icon, ripple on Android, dimmed press on iOS) go one bar back or forward: "Previous point" and "Next point"; "Previous" is dimmed and disabled on the first bar; "Next" on the newest bar clears the pin. A new range, a drag or leaving the screen also clears it. A pin does not lock the scroll. The time label has a minimum width; the row wraps at a large text size. Screen readers: the adjustable value reads the pinned bar | 12, 4, 8 | A way that needs no hold and no drag (sighted users) |

Done on 2026-12-14: a visible way to read one chart value without a drag (see the row above).

### iOS tab bar, selected tab (rule 3)

From the code (`home/HomeShell.js`, `home/tabs.js`): the iOS tab bar is the system tab bar. The
selected tab differs by its tint (`accent` `#2E91FA`, others `textSecondary` `#EBEBEB`: 2.69:1
between the two, so in greyscale the selected tab is darker, but below 3:1) and the system's "selected"
state for VoiceOver. On iOS 26 the system also draws its selection capsule behind the selected tab (a
shape). On iOS 15 to 18 (the app supports 15.1 and up) there is no second sign. The tab icons are the
same image in both states (`tabBarIcon` ignores `focused`). A second sign needs a filled variant of
each tab icon for the selected state: four new PNG assets (Home, Credentials, Money, Agents); the
Account tab could use the SF Symbol `a.circle` / `a.circle.fill` pair. Done on 2026-12-14 (see the row below).

| Screen and how to reach it | Component | Before | After | Rule | Why |
| --- | --- | --- | --- | --- | --- |
| iOS 15 to 18, tab bar on any main tab | `home/tabs.js` `iosTabIcon`, `home/HomeShell.js` `iosOptions`, `assets/tabs/*Filled*.png`, `components/Icon.js` `tab*Filled` | the same line icon in both states; only the colour showed the selected tab | the selected tab has a filled icon (Account: `<letter>.circle.fill`; the others: `<letter>.circle`); iOS 26 and later and Android unchanged | 3 | A second sign for the selected tab; device check still open |

### Needs Max's eye (round 2)

- Manage accounts: two chevron buttons (Move up, Move down) on each row, left of the drag handle.
  The name column is narrower (about 120 pt on a 393 pt phone); long names end in "..." at the
  default size. On Android the step between rows is 76 instead of 72 (the 48 dp buttons).
- Text size: the redesign now follows iOS Larger Text and Android font size (it did not before).
  At sizes above the default, names, addresses and titles wrap instead of ending in "...".
- Android tab bar labels: up to 150 %, then they shrink to fit their tab.
- Chart ranges wrap to a second line at a large text size.
- iOS tab bar on iOS 15 to 18: done on 2026-12-14, the selected tab has a filled icon (see above). The same day Max asked for the filled icon on iOS 26 also: `iosTabIcon` no longer tests the iOS version; the Account symbol has no fill when not selected on every version.
- Money chart: done on 2026-12-14, a tap pins a bar and two round buttons step one bar (see "A way without a gesture").

### Found by review (Codex, round 2)

| Screen and how to reach it | Component | Before | After | Rule | Why |
| --- | --- | --- | --- | --- | --- |
| Account tab: rows with a value at the right ("Remove account", "Only account") | `accounts/AccountTab.js` | title and value on one line; at 200 % they need about 440 pt on a 296 pt row | the row wraps: the value goes under the title at large text; same look at the default size | 6 | Text was cut at large text |
| Credential card (full and front): issue and expiry dates | `credentials/CredentialCard.js` | two dates side by side; at 200 % the expiry date was clipped by the card | the expiry date wraps under the issue date | 6 | Text was cut at large text |
| Home: credential offer and share request cards: "Dismiss", "See more" | `credentials/HomeRequests.js`, `components/ValuButton.js` (new `hitSlop` prop) | 40 high, no hitSlop | `hitSlop` 4 above and below (48); no visible change | 4 | Below 44 pt / 48 dp |
| Account tab, Manage accounts, Select account, Android tab bar: account letter tile | `accounts/AccountUi.js` AccountTile | VoiceOver could stop on the letter ("A") before the name | the letter is hidden from screen readers; the name next to it is read | 8 | A picture letter is not a name |
| Money chart (screen reader) | `money/parts.js` | a parent render (same values) put the screen reader back on the summary | the point stays until the values change | 12 | |
| Text links ("Forgot password", "Import instead", ...) | `theme/contrastPairs.js` | `primary` measured only as a graphic | text pair added (passes) | 1 | Found by the stricter colour check |

Gate (`scripts/a11y/staticCheck.js`): a text colour must be in the table as text (a graphic-only pair
no longer counts); a colour constant inside a component is read; the Android opacity counts; an
opacity pairs with the colour of its own style object (no false failure between two exclusive
styles); an `a11y-reason:` counts only in the comment right above (or on) the element or style; `<RN.Text>`
through a namespace or default import of `react-native` fails.

## Round 3

Corrections after the device test at the largest iOS text size (findings: the handoff
`large-text-ios/pairs.md`, "Broken at large text" D01 to D13 and "Seen, not good" items 2, 3, 4, 6).
The default text size looks as before, except D13 (an error now scrolls into view). WCAG 1.4.4 asks
for 200 % without loss of content or function; the iOS accessibility sizes go to about 310 %.

### Caps (rule 6)

| Where | Cap | Reason |
| --- | --- | --- |
| Every redesign text and text field (`components/Text.js`, set once) | 200 % | WCAG 1.4.4 asks for 200 %; past it a word no longer fits a phone column ("Credenti / als") |
| Display text: font size 24 and up (screen and sheet titles, balances) | 150 % | Already large text (WCAG: 24 px and up); at 150 % a 28 title is 42, three times the 14 body text. A 200 % title split single words |
| Account tile letter, Android tab bar labels | 100 %, 150 % | Unchanged (round 1 and 2) |

A caller's own lower cap wins. From a text scale of 130 % (`STACK_SCALE` in `components/Text.js`:
iOS "XXXL" is 135 %, Android's third step 130 %) shared rows stack their parts and two-column grids
take one column (`useStacked`); below it the layout is the design's.

### Fixes

| Defect | Screen and how to reach it | Component | At large text now | Rule |
| --- | --- | --- | --- | --- |
| D01, D02 and every sheet | Add an account > Recover a wallet (and Welcome > Recover); Account > Remove account; all `Sheet` and `SheetFrame` sheets | `components/Sheet.js` (`SheetScroll`, `limitFor`), `drawnSheet.js` | Every sheet is at most as high as the screen (with the keyboard open in the tight form, or at a larger text size: the room above the keyboard). The content scrolls when it is taller; scrolling is on only then, so a sheet that fits drags as before. A question sheet keeps its buttons under the scroll, always on the screen. The Android drawn sheet gets the same limit | 6 |
| D01 | Recover-way sheet, backup-way sheet: "Scan QR" / "From NFC chip" | `ImportWaySheet.js` `SmallTileRow` (also `BackupWaySheet.js`) | The two small tiles stack | 6 |
| D03 | Money > a coin > a transaction | `money/TxSheet.js` | Status badge under the title; the amount under its label; the rest scrolls | 6 |
| D04, item 2 | Welcome (first onboarding step) | `onboarding/screens/Welcome.js` `WelcomeLayout` | Logo and headline above the buttons in one scrolling column; the logo (7 taps: testnet switch) can be reached | 6 |
| D05 | Welcome > Recover > Import phrase (24 words) | `components/PhraseGrid.js` `Grid` | One word field per row, so a typed word shows whole | 6 |
| D05, D10, item 4 | Import phrase, Create password, Name your account, every form step (keyboard open) | `components/Layout.js` `DenseScreen` (iOS and Android) | With the keyboard open the bottom button is the end of the scrolling content, not a bar on the keyboard, so the fields keep the room and everything scrolls; "Paste" / "Use a private key" wrap to a line each (`ImportPhrase.js`) | 6 |
| D06 | Money tab | `money/parts.js` `ActionGrid` | Cards in one column; coin actions (`ActionRow`) in two | 6 |
| D07, D11 | Home ("Requests & Credentials"), Unlock ("Welcome back") | display cap 150 % | Whole words | 6 |
| D08 | Account > Manage accounts | `accounts/AccountUi.js` `AccountRow` (`trailingControls`), `ManageAccounts.js` | Move up / Move down / handle on a line of their own under the name; the scroll area starts under the status bar, so the large title no longer passes under the clock (same place at rest; the default size keeps its layout) | 6 |
| D09 | Money > a coin, transaction list | `money/CoinDetailScreen.js` `TxRow` | Amount under the title | 6 |
| D12 | Money > See details, coin list | `money/MoneyDetailsScreen.js` `AssetRow`; also `ReceiveSheet.js` choice rows and account name | The name no longer shrinks to fit at a larger text size (it wraps); the value goes under the name. At the default size it still shrinks as before | 6 |
| D13, item 6 | Add an account > Create a new wallet, a taken name, keyboard open (any text size) | `ErrorText reveal` in `components/Layout.js` (`RevealViewContext`) | A new or longer error right under the field scrolls into view in full above the button. Visible at the default size too (the only one). Opt-in (`reveal`): Name your account, Import key, Import chip password, Import cloud, and "Passwords do not match" in Create, Cloud and Change password. Not the phrase grid's error under word 24 (it would scroll away from the field being typed in) | 10, 6 |
| (review) | Money > Receive > Request amount, keyboard open | `money/ReceiveSheet.js` | At large text the buttons scroll with the content, so the amount field keeps room on a short phone | 6 |
| Item 3 | Name your account with the keyboard open | `DenseScreen` | More room (button in the content); the screen still scrolls the title to the top, and further only when the focused field would be hidden (the field wins) | 6 |

Not changed, with the reason:

- D06, D07 "under the tab bar": at the end of a scroll the content already ends above the bar (iOS
  keeps 118 + the home indicator under the last row, `home/tabBarMetrics.js`; the bar is about 70
  high and its labels do not grow). While scrolling, content passes under the floating Liquid Glass
  bar: that is the iOS 26 tab bar design and is the same at the default size (no change allowed
  there). Android: the bar is part of the layout; nothing passes under it.
- Long addresses and transaction ids (no spaces) still break inside the address at large text:
  they are one "word" longer than any phone line.

Open after review (Codex), check on a device:

- Android sheet drawn by the app (`holdsAction`: wallet password, Sign) whose content scrolls at
  large text: the sheet's drag-down sits over the whole card, so a vertical swipe on the content may
  move the sheet instead of scrolling it. Not changed without a device to try it on.
- A question sheet with a field that fits above the keyboard at large text and then gains an error
  line keeps its normal form (it scrolls) instead of switching to the tight form. Everything stays
  reachable; only the form differs.

### Gate (`scripts/a11y/staticCheck.js`)

- `adjustsFontSizeToFit` on a redesign text needs an `a11y-reason:` (it shrinks instead of growing);
  the gate lists each one. A value that is literally `false` passes.
- A `SheetFrame` with `fit` or `ownScroll` (its content brings its own scroll) fails when its file has
  no `ScrollView`, `SheetScroll` or list (comments do not count). A sheet without them gets the
  scroll of `SheetFrame`. The check is per file: a scroll that belongs to another sheet of the same
  file is not caught (a subtree check would need to follow local components; not built).
- Not checked: `numberOfLines` (`components/Text.js` lifts it at any larger text size; `fixedLines`,
  which keeps it, already needs a reason).

### Check again on a device at the largest size (and Android at 200 %, 360 x 640 dp)

1. Recover-way sheet (Welcome > Recover, Add an account > Recover): scroll to "Scan QR" and "From NFC
   chip" and open each.
2. Remove account sheet: body scrolls, "Keep account" and "Remove account" stay on the screen; also
   the Home back-up sheet and the wallet password sheet with the keyboard open (tight form).
3. Transaction sheet: title, badge, scroll to the copy buttons and "View in explorer".
4. Any sheet at the default size: it opens, drags down and closes as before (scrolling is off when it
   fits); Android: the drawn password sheet with the keyboard, then Back.
5. Welcome: logo, headline, both buttons; the 7-tap testnet switch.
6. Import phrase (24 words), Create password, Name your account with the keyboard open: the button
   at the end of the content, links reachable, the typed word whole.
7. Name your account, a taken name, keyboard open, default size and largest: the whole error shows.
   Import phrase: a wrong word 1 with the keyboard open does not scroll away from the field.
8. Money tab, coin detail, See details: cards, actions, transaction rows, coin names.
9. Manage accounts: buttons under each name; Move up / down; drag.
10. Unlock and Home titles: whole words.
11. Android drawn password sheet at 200 %: a swipe on the content scrolls it (see "Open after review").
12. Money > Receive > Request amount at the largest size with the keyboard: field and buttons reachable.

## Round 3b

Corrections after the Android device test (tested on 5f429e88, before round 3; phones 412 x 923 dp
and 360 x 640 dp, font size 200 %). At the default text size only findings 1 and 2 change what you
see.

| No. | Finding | Screen and how to reach it | Component | Now | Rule |
| --- | --- | --- | --- | --- | --- |
| 1 | Default size: row text at the top of the row | Account tab: every row (Recovery, Security, Lock wallet, Remove account) | `accounts/AccountTab.js` `Row` | Round 2 made the row wrap (`flexWrap`) inside its 56 minimum: a wrapping row puts its line at the top. `alignContent: 'center'` puts one line in the middle again; at large text the lines still wrap. The other rows that got a `minHeight` in rounds 2 and 3 were checked: none wraps inside a taller minimum (they centre with `alignItems` / `justifyContent`, or their content fills the minimum), so they look as before | 6 |
| 2 | 360 dp, default size: account names end in "..." next to the Move buttons | Account > Manage accounts | `accounts/ManageAccounts.js`, `components/Layout.js` `HeaderButton` (new) | A reorder state. At rest each row has its name and the drag handle, as before round 2, so the name has its old width. "Reorder" at the right of the top bar (shown with two or more accounts) shows "Move up" / "Move down" on each row; the same button, now "Done", hides them. The handle drags in both states; its screen reader actions (Move up, Move down) work in both states. Header button: iOS a capsule of interactive Liquid Glass with the word (the iOS 26 bar button with a title; below iOS 26 a plain capsule that dims); Android a Material 3 text button in the top bar, no fill, ripple, 48 dp. Its label stops at 150 % (fixed bar) | 12, 4, 8 |
| 3 | 200 %: words break inside ("pump / kin"); on 360 dp the Verify choices barely show above "Finish backup" | Backup > Write down your phrase; Backup > Verify your phrase | `components/PhraseGrid.js` `Grid` (round 3), `backup/screens/VerifyPhrase.js`, `components/Layout.js` `DenseScreen` | Write down: already fixed by round 3 (one word per row from 130 %). Verify: from 130 % one choice per row (four rows a word), so each chip holds its whole word. The screen already scrolled (`DenseScreen`) and still does; from 130 % its scroll bar shows, so it is plain that more is below. "Finish backup" stays at the bottom, as in the design | 6 |
| 4 | 200 %, 360 dp: remove-account sheet button on the bottom edge, gesture bar over its label | Account > Remove account | `components/Sheet.js` | Already fixed by round 3. The Android sheet content already has the bottom inset as padding (`Math.max(16, insets.bottom)`), but before round 3 a question sheet had no height limit: at 200 % it was taller than the room and the system sheet cut its bottom (the padding first, then the button). Since round 3 (`limitFor`, `SheetScroll`) the sheet is at most the screen under the status bar, the body scrolls, and the buttons and the inset stay on the screen | 6 |
| 5 | 200 %: names break inside words; rows very tall | Account > Manage accounts | `accounts/AccountUi.js` `AccountRow` | Already fixed by round 3: from 130 % the controls go on a line of their own under the name, so the name has the full row width and breaks between words; a single word longer than the row may still break. With finding 2 a row at rest holds only the handle there, so it is lower | 6 |
| 6 | 200 %: "Credentials" smaller than the other labels; "Account" near the right edge | Android tab bar (any tab) | `home/AndroidTabBar.js` | One label size for all five tabs at any text size: the labels are measured out of sight at the system text size (up to 150 %); when the widest is wider than its tab (less 4 dp each side), every label takes the size at which the widest fits. The labels no longer shrink one by one (`adjustsFontSizeToFit` is gone). At the default size every label fits, so they look as before | 6 |
| 7 | Import phrase: a long typed word shows only its last letters while typing | Welcome > Recover > Import phrase | `components/PhraseGrid.js` | Already fixed by round 3 at large text (from 130 % one word field per row). At the default size two fields per row hold every BIP-39 word (at most 8 letters); not changed |
| 8 | iOS, every text size: question sheets lose their left padding; the other sheets sit 10 to 14 pt higher (Remove account, Allow camera access, Your wallet is ready, the password sheet, Select account, Add account, Recover a wallet) | Every iOS sheet | `components/Sheet.js` `SheetFrame` (grabber space) | Found on a simulator (e83165b4 against main) and fixed on it. Cause: for a form sheet, react-native-screens (`RNSScreen.mm`, `applyFrameCorrectionForDescendantScrollView`) takes the first ScrollView on the first-subview path for the sheet's own scroll and sets its frame to the frame of the sheet. That drops the offset the ScrollView has in its parent: the 24 pt padding of a question (icon, title and text at the card edge), the 14 pt of the grabber space (content higher). The grabber space is now a real view (`collapsable={false}`), which ends that path before the ScrollView, so every sheet has its main padding and top space at every text size, and the body still scrolls when it is taller than its room. A `fit` sheet that brings its own ScrollView keeps its old tree. Android is unchanged. The first workaround (a plain View at the default size on iOS) is removed: one layout path. Measured at 100 % against main: padding and top space equal (Recover a wallet 1.7 pt taller, same as with the workaround, from round 3 layout, not from the scroll) | 6 |
| Round 3 open question 1 | Android drawn sheet whose content scrolls: a swipe may drag the sheet | Old wallet account password sheet (Account > Select account > an account with its own password); Share Request confirm and result | `components/drawnSheet.js`, `components/Sheet.js` `SheetScroll` | While the body scrolls (its content is taller than its room), a touch that starts below the handle row (36 dp) is left to the scroll and does not drag the sheet; the handle row still drags it down. A sheet that fits drags from anywhere, as before. Built from the code; a device must confirm the feel | 6, 12 |

Tests: `accounts/__tests__/manageAccountsMove.unit.test.js` (buttons only in the reorder state; the
handle action moves outside it), `components/__tests__/sheetLock.unit.test.js` (drag from the
content only while it fits).

### Needs Max's eye (round 3b)

- Manage accounts: the "Reorder" / "Done" header button is a new part (DESIGN.md has no top-bar text
  action yet; Platform: Android, "Full-screen page" allows an action on the right). Form chosen: iOS
  glass capsule, Android Material 3 text button.
- Android tab bar at large text: all labels take the size of the one that fits "Credentials".

### Check on a device (Android 412 and 360 dp, iOS)

1. Account tab at the default size: each row's text in the vertical middle. At 200 %: values wrap
   under the titles.
2. Manage accounts, default size, 360 dp: names as wide as before round 2. "Reorder": Move up / Move
   down show; move a row; "Done": they go. The drag on the handle in both states. TalkBack /
   VoiceOver: the handle's actions outside the reorder state.
3. Backup > Verify your phrase at 200 % on 360 dp: one chip per row, whole words, scroll to every
   choice and to "Finish backup". Write down your phrase: whole words.
4. Remove account sheet at 200 % on 360 dp: both buttons above the gesture bar.
5. Android tab bar at 100 %, 130 % and 200 %: five labels of one size, "Account" clear of the edge.
6. Old wallet password sheet at 200 %: a swipe on the body scrolls; a drag on the handle row moves
   and closes the sheet; at the default size a drag anywhere still closes it.

## Merge of main, 2026-12-14

Merge of `origin/main` bf6de589 into `accessibility` (merge commit 0c8d1ac7, fixes 33ee3184). Main
brings the Android back and close circle at one fixed place, tall sheets to the status bar, the
sheet title next to the X, the Android page motion (fade and grow) and the close circle
`#404040A8`.

### Conflicts and how they were resolved

| File | Main | Branch | Resolution |
| --- | --- | --- | --- |
| `components/stackMotion.js` | Android: `fadeSlide` grows the new screen from 90 %; `forFadeScaleAndroid`, `androidPageOptions` | Reduce Motion listener (`AccessibilityInfo`); `fadeSlide` gives no transform while it is on | Both kept. One import line with `AccessibilityInfo`, `Animated`, `Easing`, `Platform`. With Reduce Motion on, `fadeSlide` stops the slide (iOS) and the growth (Android); the content fade (`FadeView`) stays. The Home stack on Android keeps main's `androidPageOptions(true)` (duration 0) |
| `credentials/SheetScreen.js` | `Platform` import (title next to the X on Android) | `Text` from `components/Text.js` | Both kept: `Platform` from `react-native`, `Text` from `components/Text.js` |
| `onboarding/screens/ScanQr.js` | `Platform` import (close circle at `BACK_LEFT_ANDROID`) | `Text` from `components/Text.js` | Both kept, as `SheetScreen.js` |

### Gate failures from main's new code

`corepack pnpm a11y` on the merge with main's side of the two import lines gave 2 failures; the
resolution above corrects both. After the merge: `Failures: 0`.

| Rule | File | Failure | Fix |
| --- | --- | --- | --- |
| 6 | `credentials/SheetScreen.js:6` | `Text` from `react-native` (does not follow the system text size) | `Text` from `components/Text.js` |
| 6 | `onboarding/screens/ScanQr.js:4` | the same | the same |

### Hand checks of main's new parts (from the code)

- Android back and close button (`components/Layout.js` `BackButton`): one `Pressable` of 48 x 48 dp,
  `accessibilityRole="button"`, `accessibilityLabel` ("Back", "Close"). Rule 4 and rule 8: pass.
- White icon on the circle `fillBackButton` (`#404040A8`), new pairs in `theme/contrastPairs.js`:
  over `surface` 11.7:1, `surfaceCard` 12.3:1, `surfaceRaised` 10.5:1, over white (the worst case: a
  white camera frame, the light end of the onboarding gradient) 3.89:1. Minimum 3:1. Pass.
- Sheet title next to the X (Android, `type.titlePage` 22/28): `Text` from `components/Text.js`,
  cap 200 % (below 24 px). `numberOfLines={1}` is lifted above the default size, so the title wraps;
  the row has `minHeight`, not `height`. The same for the Home Scan QR band title
  (`credentials/ScanRequest.js`). Pass from the code; a device must confirm.
- Android page motion: the Home stack uses `androidPageOptions(true)` (duration 0) while "Remove
  animations" is on, also when it changes while the app runs (`HomeShell.js`
  `useAndroidReduceMotion`). The onboarding and backup stacks use `fadeSlide`, which stops its
  growth with Reduce Motion. Test: `components/__tests__/stackMotion.unit.test.js`.

### Found by review (Codex, merge of main)

| Finding | Fix |
| --- | --- |
| Reduce Motion switched on while an onboarding or backup step is open: the open card still slid (iOS) or shrank (Android) on Back, because React Navigation keeps a card's style until its interpolator changes | `stackMotion.js` `useGlassStackOptions`: the onboarding and backup stacks take `glassStackOptionsStill` (a new interpolator, `fadeStill`) while the setting is on, also when it changes while the app runs |
| Android "Remove animations" on: "Wallet backed up" still closed with the platform motion, because the Backup route sets its own transition (from before this merge, on main too) | `HomeShell.js` `BACKUP_OPTIONS_STILL`: Backup opens and closes at once while the setting is on |
| Minor: the pair for the close circle on Onboarding Scan QR left out the 50 % black scrim under it | Pair corrected (`surfaceRaised` + `#00000080` + `fillBackButton`) |

### To check on a device

1. Android, any pushed Home page (Activity, Coin detail) and the onboarding steps: the back circle
   at the same place; TalkBack reads "Back, button"; the focus box is the 48 dp area.
2. Android, onboarding Scan QR and Home Scan QR, camera on a white sheet of paper: the white X on
   the dark circle is clear.
3. Android, Receive Credential and Share Request (tall sheet): at 200 % font size the title next to
   the X wraps and is not cut; the content scrolls; the X, a drag down and Back close the sheet.
4. Android, "Remove animations" on (also switched while the app runs, with a step open): Home pages
   and Backup open and close at once; onboarding and backup steps change with a fade only, no
   growth, also on Back from a step that was open when the setting changed.
5. iOS, Reduce Motion on (also switched with a step open): onboarding and backup steps change with
   a fade only, no slide, also on Back and on the swipe back.
6. Android, onboarding at 200 %: the progress bar next to the back circle does not cover the circle.

## TalkBack round, 2026-12-14

TalkBack on an Android 16 emulator, commit 95d07a6b (accessibility rule 8: each element has a name,
a role and a state; the focus order follows the screen). Branch `claude/talkback-fixes`. Device QA
is still open: the fixes come from the code; the list below says what to check.

Cause common to findings 1, 2 and 4: on Android a `Pressable` is focusable by default.
`accessible={false}` alone does not take it out of the TalkBack order; it then is a stop with no
name ("Unlabelled"). Cause of finding 3: Android does not read the children of a view in tree order.
`ViewGroup.addChildrenForAccessibility` sorts them by place (a view fully above another first, then
the left edge, then the top edge, then the larger view first).

| No. | Finding | Cause | Fix | Files |
| --- | --- | --- | --- | --- |
| 1 | Tab bar: an extra "Unlabelled" stop per tab, and "Q" on Account | The ripple `Pressable` inside the pill is focusable (`accessible={false}` only) | Inner `Pressable`: `focusable={false}`, `importantForAccessibility="no-hide-descendants"`. The tab is the one stop. Position "1 of 5": not added. React Native sets the Android collection info (needed for "1 of 5") only on a scroll view; `accessibilityCollectionItem` is an internal prop and alone gives no position | `home/AndroidTabBar.js` |
| 2 | Home: first stop "Unlabelled" at the top | The hexagon picture (`Image`, `accessible={false}`) at the top, first in the tree | The picture is out of the tree (`importantForAccessibility="no"`, `accessibilityElementsHidden`). The same `focusable={false}` on the other `Pressable` parts with `accessible={false}`: `LogoTile`, the phrase word slot, the "Name your account" title tap | `home/HomeScreen.js`, `components/Layout.js`, `components/PhraseGrid.js`, `onboarding/screens/NameProfile.js` |
| 3 | Back (and "Reorder") is the last stop on Manage accounts, Add account steps, Money details, recovery phrase | The screens draw `TopBar` after their full-screen content (at 0, 0). Android sorts by place: the content (left 0) comes before the bar (left 20) | One fix in `TopBar`: the bar is in a frame that starts 1 dp left of the screen edge, at the top (`collapsable={false}`, `pointerEvents="box-none"`, draws nothing). It sorts before any sibling that starts at the edge. The bar is at the same place. No screen changed | `components/Layout.js` |
| 4 | Sheets: focus goes to a full-screen "Unlabelled" scrim; a double tap there closes the sheet | System sheet: the scrim of react-native-screens (`DimmingView`) has a click listener (tap outside), so it is a clickable full-screen node. Drawn sheet: the scrim `Pressable` was focusable | Patch `patches/react-native-screens+4.30.1.patch`: `DimmingView` is `IMPORTANT_FOR_ACCESSIBILITY_NO`; touch users still close by a tap outside. Drawn scrim: `focusable={false}`. On open (Android) the focus moves to the sheet title (the first header `Text` inside the sheet registers through `HeaderRegisterContext` in `components/Text.js`), else to the `title` header, else to the handle ("Close"), 600 ms after open (three tries, for a slow phone). The page behind stays hidden (`SheetHost`, no change) | `components/Sheet.js`, `components/Text.js`, `components/drawnSheet.js`, `patches/` |
| 5 | Backup "Choose a way" sheet has no heading | The sheet shows no title at all | New `SheetFrame` prop `title`: a header for screen readers only, 1 dp high, the first element (the handle row is 1 dp lower, so nothing moves by more than half a point). Given to Backup "Choose a way", Import "Choose a way", Welcome "Create or recover a wallet". Headers added: Manage accounts "Your accounts", Receive Credential refusal title, Share Request refusal title. The other sheet and screen titles had a header already | `components/Sheet.js`, `backup/BackupWaySheet.js`, `onboarding/import/ImportWaySheet.js`, `onboarding/import/ChooseSheet.js`, `accounts/ManageAccounts.js`, `credentials/ReceiveCredential.js`, `credentials/ShareRequest.js` |
| 6 | Unlock "Show password" has no state | Decision, no code change: a button whose name says the action and changes ("Show password", "Hide password"), with no checked state. Both platforms read a changed name of the focused element; a name and a state together would say the same thing twice | none | — |
| 7 | Add account: "Account name" read twice | A visible label next to a field that has the same `accessibilityLabel` | Partly. `FIELD_LABEL` in `components/Text.js` (spread on the visible label): the label is out of the tree, the field carries the name. Password fields, both platforms: `PasswordField`, `PasswordPill`, Backup password, Chip password. Plain text fields (Account name, Private key): `TEXT_FIELD_LABEL`, hidden on iOS only. Not on Android, because TalkBack speaks the value of a filled text field and not its name (`EditTextDescription`: text first, then the description); without the label stop a filled "Account name" has no name. Android keeps two stops there | `components/Text.js`, `components/PasswordFields.js`, `components/PasswordPill.js`, `onboarding/screens/*.js` |
| 8 | Manage accounts: nothing spoken after "Move <name> up / down" | The focus stays on the button; nothing in it changes | `AccessibilityInfo.announceForAccessibility("<name> moved to position N of M")` after each saved move (buttons, handle actions, drag); a failed save announces "The order was not saved. Try again." | `accounts/ManageAccounts.js`, `accounts/accountList.js` |
| 9 | Recovery phrase: "Verify it, next" | The step names are commands; the state came after the name | "Next step: Verify it", "Step done: Keep it secret" (`stepLabel`). The done row is now one element (`accessible`) on iOS too | `components/Layout.js` |

Tests: `components/__tests__/screenReaderOrder.unit.test.js` (the top bar frame, the step label),
`components/__tests__/sheetGrabber.unit.test.js` (the sheet title is a header before the handle and
gets the focus), `accounts/__tests__/manageAccountsMove.unit.test.js` (the announcement).

### To check on a device

1. TalkBack, tab bar: one stop per tab ("Home, tab, selected"); Account: one stop with the account
   name, no letter; the long press action still works.
2. TalkBack, Home: the first stop is "Scan QR code", no "Unlabelled".
3. TalkBack, Manage accounts, Add account steps, Money details, Coin detail, Settings, recovery
   phrase: Back is the first stop, then the bar actions ("Reorder"), then the content. Touch: Back,
   Reorder and the iOS shared back button work as before; nothing at the top left edge moved.
4. TalkBack, each sheet (system sheet: Select account, Receive, Choose a way; drawn sheet: a
   password sheet): when it opens, the focus is on the title (or "Close"); no "Unlabelled" stop;
   explore by touch on a button in the sheet selects that button and a double tap presses it; the
   page behind is not reachable. Touch: a tap outside still closes the sheet. Needs a new app build
   (native patch).
5. TalkBack and VoiceOver, Backup "Choose a way": the first element is "Choose a way, heading"; the
   handle and the tiles did not move.
6. TalkBack and VoiceOver, Unlock: "Show password" becomes "Hide password" after a double tap, and
   the new name is spoken.
7. VoiceOver, Add account: "Account name" is read once, as the field name. TalkBack and VoiceOver,
   the password fields: the name is read once. TalkBack, Account name filled: the label stop gives the
   name, the field gives the value.
8. TalkBack and VoiceOver, Manage accounts: after "Move Alice down" the reader says "Alice moved to
   position 2 of 3".
9. TalkBack and VoiceOver, recovery phrase steps: "Next step: Verify it".
10. VoiceOver, the same screens as 3: Back is the first element. VoiceOver order was not heard in
    this round; the frame change does not depend on it.

### Found by review (Codex, TalkBack round)

| Finding | Result |
| --- | --- |
| TalkBack does not speak the name of a filled text field; with its label hidden, a filled "Account name" had no name | Fixed: the label of a plain text field stays in the tree on Android (`TEXT_FIELD_LABEL`) |
| Select account, Add account and other sheets with a visible header got the focus on "Close" | Fixed: the first header `Text` inside a sheet registers itself (`HeaderRegisterContext`) |
| A failed save announced the new place, and the row went back with no word | Fixed: the place is announced after the save; a failure is announced |
| The focus move 600 ms after open can take the focus from a user who explores the sheet in that time | Not fixed: React Native gives no event for "the sheet is on the screen" on Android, and no way to read where the focus is. Check on a device |
| The top bar test renders the bar alone | Not changed: the order comes from Android's sort, which only a device shows (device check 3) |
| The handle moves down 0.5 dp in a sheet with `title` | Accepted: the header must end where the handle row starts, or Android sorts the handle first |

### Needs Max's eye (TalkBack round)

- Backup "Choose a way", Import "Choose a way" and "Create or recover a wallet" show no title. The
  screen reader header is a stopgap; a visible title is a design decision.

### Visible sheet titles, 2026-12-14

Max asked for a visible title on the three sheets that had a header for screen readers only. Backup: "Back up your wallet". Import: "Recover your wallet". First start: "Create or recover a wallet". The title is the first element and a header (`WaySheetTitle`). The `title` prop of `SheetFrame` (header for screen readers only) has no user now.

## Round 3c: four Android failures (tested on 83ddb2dd; approved by Max 2026-12-15)

| No. | Failure | File | Change |
| --- | --- | --- | --- |
| 1 | 200 % font, maximum display size, 360 dp: Receive > Request amount with the keyboard open hides the sheet (rule 6) | `money/ReceiveSheet.js`, `components/Sheet.js` `limitFor` | The amount step scrolls its title with the field and buttons from 130 %; the content floor above the keyboard is 72 (was 120). Cause not seen on a device: the room above the keyboard is below 120 there. A device must confirm |
| 2 | 412 dp, 200 %, maximum display size: "Credential.." (rule 6) | `home/AndroidTabBar.js` | The labels are measured at the size they are shown at, and the size steps down by 0.25 until the widest fits; before, one linear scaling of one measurement left it a pixel short |
| 3 | 360 dp, 200 %, maximum display size: Scan QR hint under the gesture bar (rule 6) | `onboarding/screens/ScanQr.js` | The hint moves up to end 16 above the bottom inset; at the default size it stays at its place |
| 4 | Creating: the spinner turns with Remove animations on (rule 11) | `onboarding/screens/Creating.js` | `useReduceMotion`: no repeat, no rotation, also when the setting changes |

Tests: `home/__tests__/androidTabBar.unit.test.js`, `onboarding/__tests__/creatingSpinner.unit.test.js`.
