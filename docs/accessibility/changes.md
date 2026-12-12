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
  capsule). A filled selected icon would need new PNG assets; check in greyscale on a device.
- `DESIGN.md` still lists the old values (`accent`, `textPlaceholder`, no `accentFill`,
  `borderField`); it was out of this task's scope.

- Rule 12, not met: Manage accounts reorders accounts by drag only; screen readers have "Move up" /
  "Move down", but a sighted user who cannot drag has no button. The Money chart shows a value only
  by touching the chart. Both need a visible control: a design decision.
- Reduce Motion in Onboarding and Backup is read when a step opens: a change of the setting while a
  flow is open applies from the next step.

## Hand checks still open (device)

- Rule 6 at 200 % system text: fixed heights of fields and pills (56) and the fixed-size cards
  (173 x 154) may cut text.
- Rule 4 on Android: `hitSlop` does not reach past the parent view; the small hitSlop values above
  sit inside parent padding or gaps, but a device check should confirm.
- Contrast on the onboarding gradient, on credential card colours and on iOS Liquid Glass sheets
  (not computable from tokens).
