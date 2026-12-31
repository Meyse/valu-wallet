# Valu Wallet design language

This file is the design contract for the Valu Wallet redesign. Every new or
redesigned screen, in design and in React Native code, uses this one visual
language.

## Authority and sources

- The design authority is the Paper file "Valu Wallet" (file id
  `01M89HJ2BND3D69WKW4EER5PC7`, page "Page 1"). Its 13 artboards come from the
  Figma file of the design team that Valu hired.
- This document records the values in that file. All values come from
  `get_jsx`, `get_computed_styles`, `get_fill_image`, `find_nodes`, and the
  asset files that the nodes reference. Screenshots were used only to
  understand layout.
- If this document and the Paper file disagree, the Paper file wins. Report the
  difference. Do not change either one without a decision from Max.
- If the source code and this document disagree, report it. The source shows
  what the app does now. This document shows what the redesign must look like.
- The Paper file has no design tokens. The token names in this document are a
  proposal.
- A value that the designs do not show is not in this document. It is in
  [Open points](#open-points). Do not invent it.
- Onboarding reference: Paper page "Onboarding - real flow" (`p-2-0`,
  artboards R01–R18) shows the real onboarding flow in the team's look. The
  flow note is `~/.claude/orchestrator/notes/valu-wallet-redesign-onboarding-flow.md`.
  Page `p-1-0` stays the source of the look; `p-2-0` is the source of the
  onboarding screens, steps and copy.
- Page `p-1-0` changed after the first version of this document (same day,
  2026-11-25). All 1 px `#000000` borders became `#FFFFFF1A` (surfaces) or
  `#0000001A` (white buttons), and a new artboard "Sheet - Send attributes"
  appeared. This document uses the current values. The author of the change
  is not recorded in Paper.

## Decisions

Decisions by Max. Each one replaces any earlier text or open point on the
same subject.

| Date | Decision |
| --- | --- |
| 2026-11-25 | Sheets and alerts: when a sheet or an alert is open, the screen behind it is completely blurred and darkened. The sheet card must stand apart from the background. The card has a thin gradient border, as in the design team's Figma file. Replaced on 2026-12-11 by the system sheet decision. See [Sheet and alert](#sheet-and-alert). |
| 2026-11-25 | Onboarding background: one shared gradient background behind the whole onboarding. Its colour changes slowly with time. It does not depend on the step. The first glow sits 67 px higher than in the Paper still of "Onboarding 02". See [Onboarding background](#onboarding-background). |
| 2026-11-25 | Tabs: the redesign keeps the design team's 4 tabs: Home, Credentials, Money, Agents. Which current app functions go to which tab is still open. |
| 2026-11-25 | Font: the app bundles Inter. Status on 2026-11-25: no Inter font file is in any local branch yet (checked `main`, `origin/main`, `claude/rn-upgrade`, `claude/redesign-onboarding-mockup`). |
| 2026-11-25 | Gradient drawing: a drawing library for the gradient is approved. The library is chosen at build time. |
| 2026-11-25 | Onboarding flow: the real flow is Paper page `p-2-0` "Onboarding - real flow" with its flow note. It adds one colour that the design team does not have: error red `#FF6B6B`. This colour is an addition by Max's side, not by the design team. |
| 2026-11-25 | Sheet source: the Figma CSS export of the design team's sheet ("Send selected attributes?"), pasted by Max, is the source for [Sheet and alert](#sheet-and-alert). File: `~/.claude/orchestrator/notes/valu-wallet-redesign-figma-sheet-css.md`. Where the Paper import differs, the Figma CSS wins. |
| 2026-11-25 | Import order (Max's leaning): on import, the recovery phrase comes before the password. A technical check runs in the Paper flow thread. Not final until that check is done. |
| 2026-11-25 | Platform look: the iOS designs use liquid glass for the tab bar and the back button. An Android version of those parts, in the newest Android visual style, is being designed on a new Paper page by another thread. Replaced on 2026-12-11 by the native Android decision. See [Platform: Android](#platform-android). |
| 2026-12-09 | Sheet backdrop: the real screen blurred 20, under #1C1C1F at 60 % (Max's choice; 94 % with blur 40 looked black). Replaced on 2026-12-11 by the system sheet decision. |
| 2026-12-09 | Sheet close: a sheet with a drag handle has no close button. It closes by a swipe down, a tap outside the sheet, and Back on Android. The handle is the "Close" element for screen readers (Max's decision; the Paper artboards of "Select account" still show the button). |
| 2026-12-11 | Full-height sheets on iOS: the credential sheets (Scan QR code, Receive Credential, Share Request) are system sheets and stay native. They keep the system grabber. The new Home runs in the dark system style, so iOS draws its dark dim behind the sheet and the sheet stands apart from the screen behind. No dim or blur of our own, and no change to the sheet colour. See [Full-height system sheet (iOS)](#full-height-system-sheet-ios). |
| 2026-12-11 | Android is native: each platform uses its own system patterns. On Android the tab bar is the Material 3 navigation bar, a full-screen page opens with the platform motion and has its title on the left, and a sheet is a Material 3 modal bottom sheet. This applies to every new screen. It replaces the Android Brand floating pill and the placeholder rule of 2026-11-25. See [Platform: Android](#platform-android). |
| 2026-12-11 | In-app sheets are system sheets (Max: everything is native). Every partial sheet (`Sheet`, `SheetFrame` in `src/redesign/components/Sheet.js`) is the system sheet of its platform and fits its content. iOS 26 and later: the system sheet with dark Liquid Glass (a clear background, the dark system style, no tint of our own). iOS 15.1 to 18: the same sheet with the Valu colour `#292929`. Android: the Material 3 system bottom sheet. No half or full height detents (they cut content). The blur, the tint and the gradient border of our own are gone. See [Sheet and alert](#sheet-and-alert). |
| 2026-12-11 | iOS glass buttons are interactive (Max): each round glass icon button (back, close, the Home scan button) uses the system press effect of Liquid Glass. See [Platform: iOS](#platform-ios). |
| 2026-12-12 | The credential view is a sheet, not a page from the right: the user looks at one card and goes back. A page from the right is for a step deeper. It opens from Home, from the Activity list and from the Credentials tab, in the same system sheet as Receive Credential and Share Request (iOS Liquid Glass with the grabber; Android Material 3 with the handle). It closes with the X, a swipe down, and Back on Android. The content scrolls inside the sheet. |
| 2026-12-12 | Copy button: one form in every place. Next to a value it is the round 44 px icon button with the copy icon; when the copy is the main action it is a full button with a label and the same icon. Both show a check mark and "Copied" for 1.4 s. See [Copy button](#copy-button). |
| 2026-12-12 | Transaction details: a row of the coin's transaction list opens a sheet in the "Ledger" layout (title "Transaction", date, status badge; the amount line with the coin; one row per fact with the label above the value; "View in explorer" as a link row with the external-link icon). No Figma frame exists for it; the options are on the Design canvas "Transaction details sheet explorations". |
| 2026-12-12 | iOS back button on a pushed screen (Max, option C): one round Liquid Glass back button for the whole stack, fixed in place, as in the iOS 26 navigation bar. The screens slide under it. It is glass in every frame in which it shows; it never moves with a screen and never shows as a plain circle. Replaces the rule "a plain circle while the card moves". See [Platform: iOS](#platform-ios). |
| 2026-12-14 | Android 17 top row (Max, "go, with the circle"): the back and close button is a soft round fill, 40 dp, white at 12 % (later the same day `#404040A8`, readable on the gradient and the camera; see [Back button and close mark](#back-button-and-close-mark-material-3-icon-button)), and its left edge is at 20 dp on every screen (Android 17 keeps the button fixed; the content keeps its own edge). The tall sheets go up to the status bar (detent 1.0, 28 dp corners and handle stay), and their title sits next to the X on the left in the type of a full-screen page title. Replaces the rule of 2026-12-11 "a plain white icon, no circle, no fill" and the 93 % height of the tall sheets. See [Platform: Android](#platform-android). |
| 2026-12-14 | Android predictive back (Max): on Android 16 and later a back swipe on a pushed page of the new Home stack previews the close (the page shrinks to 90 % with rounded corners and moves with the finger, the page before shows behind it), as Android 17 Settings. Release goes back with the page close from there; a cancelled swipe springs back. Android 15 and older, "Remove animations", sheets and the other places stay as before. See [Back gesture](#back-gesture). |
| 2026-12-14 | Predictive back strength (measured on an Android 17 emulator): the preview follows the finger's travel, scale `1 − 0.15 (1 − e^(−4x))` (85 % at the end), shift 23 dp from the left edge only, corners 28 dp (token kept; the system has about 40 dp) full from x = 0.1, dim 45 % by a scrim. Replaces the linear 90 % preview. See [Back gesture](#back-gesture). |
| 2026-12-14 | Sheets of choices have a visible title (Max, 2026-12-14): backup "Back up your wallet", import "Recover your wallet", first start "Create or recover a wallet" (`WaySheetTitle` in `onboarding/import/ImportWaySheet.js`). The Paper artboards show these sheets with no title. |
| 2026-12-14 | "Profile", not "Account" (Max, after the Figma "Screens V4" frames "Credentials/ID's"): one seed is one profile. All user-facing text in the redesign says profile: the tab "Profile", "Select profile", "Add profile", "Manage profiles", "Remove profile", "Name your profile". Code names, route names and test IDs keep "account". Not changed: "Google account" and "iCloud account" (other accounts), the Welcome button "Set up or recover a crypto account" (Paper V01-A copy). The "Select profile" sheet follows the Figma sheet: one card (fill `#00000052`, radius 24, 16 inside), rows 16 above and below and 8 at the sides, a 40 px tile, a 1 px `#FFFFFF14` line under each profile row, "Add profile" as the last row with a `#3D3D3D` disc. No outline per row and no gradient outline on the open profile; a check on the right marks it until the profile badges come (the Figma sheet has no mark). The Receive sheet drops its gradient outline too. The gradient pill on the Profile tab stays (the Figma Me screen has one). |
| 2026-12-14 | iOS, every version: the selected tab has a filled icon (Max, 2026-12-14), so colour is not the only sign. First built for iOS 15 to 18 only; Max asked for it on iOS 26 (Liquid Glass) also, the same day. Android is unchanged. See [Tab bar](#tab-bar). |
| 2026-12-14 | Money chart: a tap pins a bar; two round buttons step one bar (Max's idea round, accessibility rule 12). |
| 2026-12-15 | Button pairs (Max, "use the existing dark button everywhere, small sheets too"): in every pair of buttons only the confirm button has a fill of its own (blue in a sheet). The second button is the dark button with a thin outline (`ValuButton` `subtle`), on iOS and Android, in the small sheets and the full-height sheets. A button that stands alone in a sheet is blue too (decision below, same day). Replaces the white second button of the Figma sheet. Android, every sheet (Max, "one row A", then "one row on the Android small sheets too"): the two buttons of a pair share one row, the second action at the left and the confirm action at the right, and the button bar of a full-height sheet has a lighter fill and a thin line while content is under it. See [Sheet and alert](#sheet-and-alert) and [Platform: Android](#platform-android). |
| 2026-12-15 | In a sheet the filled button is blue, alone or in a pair; on a full screen the primary button is white; a view never shows a blue and a white button together (Max, 2026-12-15). A lone sheet button ("Done", "Close", "OK") is `ValuButton` `accent`, unless the caller gives its own variant (`danger`). See [Sheet and alert](#sheet-and-alert). |
| 2026-12-15 | "Your ID" header and profile rows with placeholders (Max): the Profile tab top follows the Figma "Your ID" frame (Screens V4): a 124 photo in a 140 ring with the 4 px blue-to-green gradient stroke, the 28 blue Valu badge at the lower right, then the profile icon (40, emoji on a colour circle), the name (20 semibold) and a chevron, which open "Select profile", then the Valu ID (14). It replaces the letter tile and the gradient pill. "Select profile" and "Manage profiles" rows show the photo (40), the Valu ID as the second line and the icon (32) on the right; "Select profile" keeps the check on the open profile. Until the onboarding gives real ones, the photo is a grey dithered figure of a woman (clearly a placeholder; `scripts/placeholder-face.py`), the Valu ID is made from the profile name ("Profile QA" → `profile_qa.valu@`; a real Valu ID wins), and the icon and colour are picked from five by the profile key. |
| 2026-12-15 | One filled button per view (Max): a view never shows a blue button and a white button together. Each screen and each sheet has at most one filled button: the white primary button (`#FAFAFA`, dark label). The other action is quiet: the text button (label with no underline since the later decision of the same day, 48 px touch area) or, where a sheet needs a second full-width control, the dark quiet button (`ValuButton` variant `subtle`: dark fill, thin light outline, white label). Blue `#1F89FA` stays for focus, selection, the active tab, links and the blue step. It is no longer a button fill. This replaces the sheet rule "put the positive action on top (blue `#1F89FA`) and the cancel action under it (white)". Reason: a Figma V4 audit found 24 blue and white pairs; with two filled buttons the user cannot see the main action. The Figma sheet still shows blue and white; the Figma differs and this rule wins. See [Sheet and alert](#sheet-and-alert) and [Primary button](#primary-button). |
| 2026-12-15 | Identity check, design A3 (approved by Max): on Home one row in the card slot (the Activity row form, the pass-card fan as its 40 px tile); one tap opens the system sheet with the fan, the title, the text and at most two buttons (one white, the other quiet; no blue). The pass-card graphic is "8 Gradient line art": three outline cards in a fan with the blue-to-green stroke of the "Your ID" ring, a dashed HumanPass before the pass exists, a decorative badge per state. The onboarding intro shows the fan large with the "Fan out" entry motion (`credentials/passFanMotion.js`, one place for its values). The app signs in to Valu for the check only after the user pressed Verify now for that profile. See [Identity check row and pass cards](#identity-check-row-and-pass-cards). |
| 2026-12-15 | Sheet exception to "one filled button per view" (Max, at the merge of Share Request into `main`): in a sheet (a small sheet or a full-height sheet), the confirm button is blue (`ValuButton` variant `accent`), when it is alone and when it is in a pair. The second button of a pair is the dark button (`subtle`). On a full screen the primary button stays white, as the rule of the same day says. A view never shows a blue button and a white filled button together. The rest of "one filled button per view" stays: blue is a button fill only for the confirm button of a sheet. Where this differs from the rows above, this row wins. See [Sheet and alert](#sheet-and-alert). |
| 2026-12-15 | Credentials tab, native (Max, "build it", from the prototype "Credentials tab plan"): "My Passes" comes first, "My Credentials" under it (the Figma order is the other way; this wins). The stacked cards stay. An expired pass leaves the passes stack: one collapsed "Expired" row with the count at the end of the Passes section expands in place and lists the expired passes; a tap opens one. An expired credential stays in its stack with the EXPIRED mark. A tap on a card opens that one card in the system sheet: no pager, no dots, no peek, no sideways swipe. An open pass shows a large QR first (dimmed under the EXPIRED mark when the pass has expired), then the pass facts, then Issuer, Issued, Expires and Type; the QR payload is provisional. An open credential shows the full card and the same rows. The iOS credential sheet has no title (grabber and the glass X; the title stays the sheet's screen reader name); Android keeps "Pass" or "Credential" next to the X. See [Credentials tab and credential view](#credentials-tab-and-credential-view). |
| 2026-12-15 | Credentials tab rows and empty state (Max, from his mockup and the empty-state option A): "My Credentials" is one list of rows, no stacked cards (the passes keep their stack and the Expired row). A row: the card colour chip, the name, "Expires Mar 2027" or "Expired Mar 2026", an EXPIRED or NOT VERIFIED pill, a chevron; a tap opens the card in its sheet. Empty (no pass, no credential): the Home hexagon pattern behind the top of the screen and the status bar with a soft fade at its lower edge, a small credential-card icon, "No credentials yet" and "Credentials and passes you accept appear here." No button and no Scan link: Scan is on Home. Home does not change. See [Credentials tab and credential view](#credentials-tab-and-credential-view). |
| 2026-12-15 | Native text buttons, no underline (Max, review of "I'm new to Valu"): the text button has no underline anywhere in the app. iOS: a plain borderless button (the label alone, dimmed to 30 % while pressed). Android: the Material 3 text button (the label in a full-radius pill with the ripple, no fill). One shared component (`TextLink` in `src/redesign/components/ValuButton.js`) for every use: "Wallet recovery", "Do it later", "Change photo", "Skip" and the second action of a sheet. Label 14 / 18 / 400 `#FAFAFA`; touch area 44 pt / 48 dp. This replaces "underline 1 px" from the Figma "Recover vault" text button; the Figma differs and this rule wins. See [Text button](#text-button). |
| 2026-12-16 | "I'm new to Valu" onboarding v2 (Max approved the mockup): one button shape in the whole flow, the [Primary button](#primary-button) (height 50; not Paper's 56 pill). The card screens ("What's your name?", "Create a Valu@ address") have a centred heading (20 / 14) and one card with the field's title and the field, in DESIGN.md tokens ([Glass panel](#glass-panel) fill and edge, no shadow; [Text field](#text-field)); the only Paper-only part is the gradient tag of the prepared address (`#21CBFF` to `#45FC7E`, dark text). A field that checks itself has a status line of fixed room under it, empty until there is a result (no hint before an error), so nothing moves while it checks; success `--color-success`, error `--color-error`. No "Registering" in onboarding: only Home's [Valu ID row](#valu-id-row) says the ID is being made. No badge on the onboarding photo before HumanPass. |
| 2026-12-16 | Forced dark until light mode (Max): the app is dark, so the keyboard and all system UI it shows are dark too, in the redesign and the old wallet UI. iOS: Info.plist `UIUserInterfaceStyle` `Dark` (with only the per-window override of `darkSystemStyle.js`, iOS 26.5 QA still showed a light keyboard). Android: forced night mode in `MainApplication.java`; the keyboard colour stays the keyboard app's choice. One place per platform to undo. See [Character](#character). |
| 2026-12-16 | Home: Activity at the bottom; Profile tab shows the icon (Max, on his phone, after the Figma "Screens V4" Home): the Home content fills the screen, so the Activity section sits at the bottom above the tab bar. The top rows and cards (Valu ID row, identity check row, backup card, open requests) stay at the top; the space between them and Activity stays empty. With no row or card, the "Requests & Credentials" empty state is centred in that space (at least 343 high). A long Home, a small phone or large text scrolls as before. The Profile tab shows the profile icon (emoji on its colour), also when the profile has a photo; the photo shows on the Profile screen. This replaces the photo-first tab of the morning ("Option B"). |
| 2026-12-16 | Native button labels and Home card marks (Max, after the report `native-buttons-1216` with Apple setup screens and Android 16 captures): the text button label is the size of the filled button label, per platform. iOS: both 17 / 22 / 600 (Apple's buttons; ours were 16 and 14). Android: both 16 / 19 / 600 (Material uses one label style for the filled and the text button; the app has no medium weight), text button touch area 48 dp, stacked under the primary button as on iOS (not the setup-wizard row). The primary button stays 50 high on both platforms. Home cards (Valu ID row, identity check row): the chevron, the spinner and the close mark share one trailing slot, centred in the card, its centre 28 from the card edge; chevron (24, glyph 6 × 12) and close mark (20, glyph 10 × 10) in the status line colour with a 2 stroke, on both platforms. Replaces the TipKit-style X on the title line. See [Text button](#text-button), [Primary button](#primary-button) and [Identity check row and pass cards](#identity-check-row-and-pass-cards). |
| 2026-12-16 | Profile = wallet in user text; the app lock is "ValuMe" (Max): a profile IS a wallet, and one password or one Face ID opens all profiles, so the lock belongs to the app. User text in the redesign says "profile" where it said "wallet" ("Profile created", "Back up your profile", "Recover your profile", "Profile backed up", "These words restore your profile", "You already have this profile"), and "ValuMe" for the lock and for the app that acts ("Lock ValuMe", "ValuMe is locked.", "ValuMe password", "Unlock ValuMe", "ValuMe could not reach Valu."). Kept: "Old wallet UI" (the name of the old interface) and "another wallet user" (a wallet of another person, Money Transfer). Code names, routes and test IDs keep "wallet". Replaces the sheet titles of 2026-12-14 ("Back up your wallet", "Recover your wallet") and the text button label "Wallet recovery" (now "Profile recovery"). |
| 2026-12-16 | No step list on onboarding steps (Max): an onboarding step screen shows only the current step (icon, title, body, fields) and its actions; no done steps with check marks and no next steps. The step block keeps its place above the actions. The backup steps keep their step list for now. Replaces the onboarding part of [Step screen and step marks](#step-screen-and-step-marks-stepper). |
| 2026-12-17 | HumanPass on Home (handoff of 2026-12-17, Max's flow decisions): at S7 (proof ready) Home fetches the HumanPass offer once and, after the full offer check, shows it as an open request card under "Requests & Credentials" (tag Pass, the issuer, "HumanPass"); "See more" opens the Receive sheet, which names the ID and has Accept. No extra "Add credential" screen. Until the card is there the identity row says "Identity verified" / "We are making your HumanPass."; with the card or the stored pass the row goes. An age leaf shows as one plain fact, "Age: 21+" ("Age: Under 21" for false); in Share Request the exact value sent stays on the second line. The name is "HumanPass" everywhere. |
| 2026-12-17 | Share Request follows the Figma "Share Request" frames (Max: "make the share request look more like how it is in Figma"); the sheet chrome stays native. First page: the requester pill (tile, name, "Signature valid", lock; a tap opens Requester), "Request: <what>" ("Proof of age" for an ask of only plain facts with an age, else the name of the credential that answers), "<Requester> asks for the details below to continue.", the ID that answers (profile photo, profile name, the ID, profile icon), the credential row, one row per field that leaves (round tile, label, the value, "Required" for an asked field; an age first), "All N fields" as before. One blue "Continue" at the bottom on both platforms (in a sheet the confirm button is blue); no "Decline" (the X leaves; the Home row has its own close mark). Confirm: the send mark, "Send selected attributes?", "Are you sure you want to send your selected data to:", the requester pill, where the answer goes, blue "Send" and the dark "Cancel". Result: "Attributes shared", "N attributes have been shared with:", the requester pill, "Done". Replaces the top-row "Continue", the headline "Asks for …", the To / From / What rows and "<credential> sent" of 2026-12-15. The Figma "Select Attributes" step is not built: the one match is picked by itself. See [Share Request](#share-request). |
| 2026-12-17 | No "Welcome to ValuMe" card on Home (Max: "get rid of that from the app"). The card, its "Dismiss" and its stored flag are gone; the Activity row "Profile created" stays. Onboarding does not change. Replaces [Card (welcome card)](#card-welcome-card) on Home. |
| 2026-12-17 | An open request on Home is a row, not a card with buttons (Max: "Dismiss" and "See more" "look pretty bad", "don't feel native"). The row has the form of the Home rows (decision 2026-12-16): the issuer tile (40), the name ("HumanPass"; a share request: the requester), one line with the issuer and the time ("ValuAttestation@ · 2 min ago"; a share request: what it asks), the tag ("Pass", "Credential", "Request") after the title, and the close mark in the trailing slot. A tap on the row opens the sheet; the close mark dismisses the request (as "Dismiss" did). Several open requests are rows of one card with the Activity line between them. Replaces the "See more" button of the HumanPass row above and the "one filled button on Home" rule for request cards. See [Identity check row and pass cards](#identity-check-row-and-pass-cards). |
| 2026-12-17 | Share Request: no "Sending also confirms" line for a search on the credential's own name (Max: "I don't want us to show that"); the credential row already shows the name. A search on a field that does not leave keeps its line ("Sending also confirms that the date of birth is …"), because it says what else the answer reveals. With no such line left, nothing stays in its place. |
| 2026-12-17 | Open requests and shared Activity survive an app restart (Max: "that should indeed survive"); until now they were memory only, for one session. Kept per profile in the encrypted credentials file (the profile's own entry, its password, removed with the profile); a locked app or another profile shows none. Kept: an open request as it came (to open it again) with its row words (name, issuer or ask, time), at most 20 and 30 days; a share as its Activity row only (requester, "You shared your <name>", time, Signed), the newest 50, never a shared value or the response; a mark of each answered share request. A request opened again is checked again as a new scan; one that expired or was answered (a share sent before, a request the requester answers with "already answered", a credential already in the wallet: "Already in your wallet") offers no Send or Accept, and its row goes when the sheet closes. A kept HumanPass offer is the profile's offer: no new one is fetched while it is open. A read or write that fails keeps the rows of the session. |
| 2026-12-17 | Edit profile (Max, spec "Edit profile, option A"): one page to change the photo, the profile name, the icon and its colour after sign-up (`accounts/EditProfile.js`). Opened from the Profile tab: a tap on the photo, and the "Edit profile" row (it replaces the "Profile name" row and its page; no Settings row). iOS: the full-height system sheet with Cancel and Done in the system navigation bar; Done is off until something changes. Android: a full-screen page with the back arrow in its 40 dp circle, the title next to it on the left, and Save (off until a change). Order: the photo with Add photo / Change photo, Name (iOS: the inset grouped row with a clear button; Android: the app's own field, label above, count under it; footer "Only you see this name."), the Icon and Color rows of Customize your profile, and the Valu ID, read only ("Your Valu ID name can't be changed. Others see it."; left out without an ID). Cancel or Back with changes asks "Discard changes?" (native alert). Photo: Take photo / Choose photo, then a round crop (react-native-image-crop-picker), then Set; Remove photo goes back to the placeholder. The placeholder photo is the first letter of the profile name, white, on a soft grey gradient (`#5E5E61` to `#363638`); it replaces the grey dithered figure. Profile name limit: 16 characters. |
| 2026-12-17 | Import with words or a private key (Max approved six picks of the report "Importing words or a private key"): the Recover sheet has two choices, "Recovery phrase · 24 words" and "Private key · One long code" (Paper had one "Import phrase" choice); the phrase screen opens on 24 words, the Verus standard, and a small link "My phrase has 12 words" replaces the 12/24 switch; Paste is a top bar action on the phrase and the key screen; word suggestions sit on the keyboard's top edge; a pasted private key on the phrase screen is caught and opens the key screen; the key screen has a hint, Scan QR and "Use words instead"; a pasted phrase or key that is taken leaves the clipboard. See [Import: recovery phrase and private key](#import-recovery-phrase-and-private-key). |
| 2026-12-18 | Bottom action area of a step (Max): a filled button with no text button under it sits at the Paper spot (`useBottomGap`), no longer one empty text button row higher, so the content has the room. A step with a text button keeps the group of 2026-12-17: the text button ends at `useLinkBottomGap` (above the iPhone home indicator zone), the filled button one row higher. The import screens (`pinFooter`) pin Continue with the keyboard closed only while the heading and the first field show above it; else it ends the content until the keyboard opens. See [Text button](#text-button) and [Import: recovery phrase and private key](#import-recovery-phrase-and-private-key). |
| 2026-12-18 | Manage profiles: a tap on a row switches (product owner): the row of another profile opens that profile through the same switch as "Select profile" (unlock prompt, "Opening" overlay, result, then Home); it replaces "a tap on a row does nothing" (the rows looked like the "Select profile" rows and felt dead). The open profile's row does nothing and has no press feedback; screen readers hear it as selected, not as a button ("Select profile" closes its sheet there, this page has none). Press feedback: the Material ripple on Android, the dimmed row (0.8) on iOS. The drag handle and the Move buttons keep their own touch targets outside the row's press; a drag does not switch. |
| 2026-12-18 | No second free Valu ID (product owner): a user who has a Valu ID, or one being made, never sees "Create your Valu ID". The search of a restored or recovered profile also asks the Valu server (the claim's status read) and Home follows one table (`src/redesign/state/valuIdSearch.js` `homeAnswer`): found on the chain wins; the server says the ID is being made: "Making your Valu ID" / "It usually takes about 5 minutes." (no name; a tap opens the tall [Valu ID sheet](#valu-id-sheet) with the making status, no name, no button); the server says it exists and the chain shows none, or does not answer: "Making your Valu ID" (as above) for the first 15 minutes after the profile was restored on this phone (the time of its welcome record; with none, from the first search of the app run; `MAKING_WINDOW_MS`), then "Your Valu ID is taking longer" / "No action needed." (no name; a tap opens the tall sheet with the taking-longer status); no other answer from the chain or the server: "Waiting for a connection." with "Try again"; "Create your Valu ID" only when the server says no ID and no request and the chain says none; its press searches once more first (the row shows "Looking for your Valu ID", busy) and opens the tall Valu ID sheet only when nothing was found. See [Valu ID row](#valu-id-row). |
| 2026-12-18 | Valu ID sheet with three slides (Max, spec of 2026-12-18): the Home Valu ID row opens one tall sheet (detent 1.0, the platform chrome of the credential view: iOS grabber and X, Android handle and X, no visible title) in the states "Create your Valu ID" (offer; row line "Free. No more passwords."), "Making your Valu ID" and "Taking longer". It is the one tall sheet with a pager and dots: three slides (gradient line art, title 28 / 36, one line 16 / 22), three page dots that follow the swipe, and a fixed bottom part that does not move with it (one filled white button "Create your free Valu ID", or the status with the moving bar, or "Your Valu ID is ready", the ID and a white "Done" when the ID is made while it is open). Ready, Not made and Name not available keep the small sheet. The ready moment on Home is one shine across the row (variation 3 of `celebrations-part.html`), once per ID, none with Reduce Motion. The identity check row of a profile that skipped both steps opens the small sheet "First, create your Valu ID" (one white button), which leads to Create a Valu@ address and then to the same intro screen as in onboarding before the Sumsub check ("Get your HumanPass", the pass fan, Verify now and Do it later; `VerifyIdentity` in its Home mode). On this path "Do it later", Continue and Back go to Home. (Later the same day: that intro is a tall sheet over Home, see [Valu ID sheet](#valu-id-sheet).) For this sheet only, this replaces "no full height detent for a new sheet", the "no pager, no dots, no sideways swipe" of the Credentials tab, and the blue lone sheet button (the buttons of these Valu ID sheets are white). See [Valu ID sheet](#valu-id-sheet). |
| 2026-12-18 | HumanPass stored by itself (Max): after the identity check is approved, the HumanPass that Home fetches from Valu goes into the profile by itself, with no Receive sheet and no Accept; only a pass that the Valu identity of the profile's network signed (VRSCTEST `ValuAttestation.VRSCTEST@`, VRSC `ValuLogin.VRSC@`; `VALU_HUMANPASS_ISSUER` in `credentials/humanPassOffer.js`), any other signer is refused. Home then shows one row in the slot of the identity row, "Your HumanPass is ready" / "It is in Credentials.", in the form of the Valu ID ready row (solid pass with the check badge, close mark, one shine, shown one time); a tap opens the pass. Activity says "Pass received" (an accepted pass keeps "Pass Accepted"). A HumanPass from a scan or a deeplink, and a HumanPass request row kept from an earlier version, keep the Receive sheet with Accept. Replaces the open request card of the HumanPass decision of 2026-12-17. See [Identity check row and pass cards](#identity-check-row-and-pass-cards). |
| 2026-12-19 | One free Valu ID and one identity check per app (Max): three hide-only rules, per network (a VRSCTEST and a VRSC profile do not count for each other), in `src/redesign/state/oneIdPerApp.js`. Rule 1: a profile with no Valu ID (none saved, none being made, none found by the restore search) has no entry that starts the identity check: no "Verify your identity", "Finish your identity check" or "Check your ID again" row on Home, no way into Identity check from the Profile tab (the row is left out, or dimmed with the status of a check it has), and no onboarding step (Skip of "Choose your Valu ID" goes on to Customize your profile; a recovered profile waits for its search, Verify now busy, then the step goes on by itself). An ID being made counts as one. The status of a check it has stays. So "First, create your Valu ID" is no longer reached from Home. Rule 2: when another profile on the phone has a check (a HumanPass, verified, in review, not finished: Verify now pressed and the check started or found on Valu, a state past "not started" seen in this app run, or the check state of the Valu server reply that the restore search already reads), this profile shows no "Verify your identity"; the profile that owns a check keeps its rows. Rule 3: "Create your Valu ID" (the Home row and the [Valu ID sheet](#valu-id-sheet)) only while no profile on the phone has a Valu ID or one being made (a saved ID, a claim, one found but not saved, one the server says exists or is being made); a profile made with Add profile now gets this row too. What only the restore search knew counts after an app restart too: two booleans per profile on the phone (`src/redesign/state/oneIdMarks.js`: has or is getting a Valu ID; has an identity check; no name, no address), removed by a real "none" answer and with the profile. "Choose another Valu ID" after a refused or failed claim follows Rule 3 as well (the failure status stays). "I'm new to Valu" from Restore from backup on the unlock screen: when a profile of the new profile's network (the testnet switch of that screen) has a Valu ID, the run has no "Choose your Valu ID" step and so no identity check step; the profile ends with no Valu ID, as one made with Add profile. A profile's own ID always shows. While the other profiles are not read yet, nothing new is offered. The rows of a claim show from the moment it starts: after Continue on "Choose your Valu ID", Home shows "Making your Valu ID" at once, never the old offer row. See [Valu ID row](#valu-id-row) and [Identity check row](#identity-check-row-and-pass-cards). |
| 2026-12-19 | Lock ValuMe: biometrics OR a password, never both (Max; replaces "password optional" of option B, 2026-12-16): a phone with biometrics enrolled where the phone lock works shows "Lock ValuMe" with only "Use Face ID" (Touch ID, fingerprint); no "Use a password instead" link, so no Create password and no second Use Face ID step. A phone without biometrics has no Lock step (no "Use passcode" / "Use screen lock"): it goes to Create password. A phone with biometrics where the phone lock cannot work (Android below 11, no passcode) keeps Create password, then Use Face ID, as it is the only way. Existing password profiles, Unlock, Settings / Security and "Add a password" are unchanged. Add profile and restore/import use the same rule where they reach the Lock step. "Has biometrics" is `deviceLock.biometric` of the probe (the fact `lockCopy` already uses), via `lockStepShown` in `logic/steps.js`. The probe is the authority for both steps once it answered that the phone lock works: no biometrics there means no Lock step and no Use Face ID step; the legacy biometry check decides the Use Face ID step only on a phone the probe calls unsupported (`faceIdStepShown`). Welcome and every import lane wait for the same probe (at most 3 s) before the first step. A phone lock confirmed not to work counts as no phone lock support for the rest of the onboarding: a native setup failure on Lock ValuMe (no lock now, not supported, the new key gone, or the same failure twice in a row) or, on restore, a secret that a wallet still uses and that cannot be replaced; the run then goes on to Create password (then Use Face ID with biometrics), with no message, and Back or a new start never shows Lock ValuMe again. A closed system prompt is not a failure: the step stays, the button tries again. A write never replaces a phone lock secret while a phone lock profile is on the phone, unless that secret is gone for good: so after a restore wrote a replacement secret and the prompt was closed, the retry goes on to Create password. |
| 2026-12-21 | One lock per phone (Max): Settings / Security of a phone lock profile shows no "Add a password" row when the phone has biometrics (`deviceLock.biometric` of the probe, `lockStepShown`, the same fact as the Lock step); the "Phone lock" status stays. It keeps "Add a password" only on a phone without biometrics (iPhone passcode only, a screen lock without a strong biometric). While the probe has not answered, the row is not shown (it never appears and goes). Password profiles keep "Change password" on any phone. `RedesignChangePassword` and its code stay for the no-biometrics case. |
| 2026-12-25 | The app is called "Valu Wallet" again (Max, after word from the owner): the icon name, the system permission texts and all app text say "Valu Wallet" where they said "ValuMe" ("Lock Valu Wallet", "Valu Wallet is locked", "Welcome to Valu Wallet"). Replaces the name "ValuMe" in the rows of 2026-12-16 to 2026-12-21; their other rules stay. "Profile" for a wallet stays. The route and file name `WelcomeValuMe` stay. The start screen title is "Own your identity" (was "Take control of your identity"). |
| 2026-12-25 | Light mode (Max: "Grouped grey, but with the blue buttons ... that will be the light mode - dark mode we keep as is"): the app follows the phone's appearance setting, with no switch in the app. Light: a pale grey page, white cards and sheets, no outline and no shadow; every main button is blue (`#0A5FC6`) with a white label, the second button is neutral grey. Dark does not change, value for value. Replaces "Forced dark until light mode" (2026-12-16) and, for the light set only, the button colours of 2026-12-15. See [Light set](#light-set). |
| 2026-12-25 | Valu blue in dark mode too (Max: "make dark mode blue too"): the start and lock screens, the onboarding, the backup flow and the HumanPass sheet have the blue background, and the logo is the real one on a white tile, as the app icon. All other dark values stay. See [Valu blue](#valu-blue). |
| 2026-12-29 | The Share Request form for every request type (Max: "use the share request form for every type"): sign in, pay, claim funds, change an ID, sign data, an address for encrypted data, connect an app, back up to a card, the older login link, and more than one request in one link. One page, one blue button that names the result, then the result sheet. A second confirm sheet only for payments and ID changes; Share a credential keeps the confirm it has. No slide to confirm, no "Decline". A refusal shows in the sheet in plain words, not in an alert. A request that arrives while the wallet is locked or in its first setup waits and opens after it; the lock screen says "Unlock to open the request.". See [Request sheets](#request-sheets). |
| 2026-12-30 | Small sheets are solid on iOS (Max): every partial sheet has the Valu sheet colour (`#292929`; light `#FFFFFF`), also on iOS 26 and later, because the heading and the blue button of the page behind showed through the glass. Replaces the glass part of the decision of 2026-12-11; the rest of it (the system sheet, its shape, grabber and dim) stays. The large sheets, the tab bar and the round glass buttons do not change. See [Sheet and alert](#sheet-and-alert). |
| 2026-12-30 | A private address is added in the new design, from the request that needs it or from Profile (Max, approved mock-ups 01 to 08 and 14 to 17). Only a profile whose recovery phrase has 24 words gets the step, and the address is made from those words, so a recovery brings it back. No new words, no import. An ID with another private address keeps it. The confirm sheet has no requester pill, because the change is the user's own. See [Private address](#private-address). |
| 2026-12-30 | Say each thing once on a request page (Max, after a test on the iPhone, "with all of them"): the pill says who asks, the heading says what; no expiry; the fee is on the confirm sheet when there is one; a valid signature is only the lock. A line under the heading only when it says something new. Where no confirm sheet follows (Connect App, Claim Funds, private address, disconnect), the fee stays on the page. "All details" of Connect App is the one place with the expiry. The check of the expiry does not change. Changes the form of 2026-12-17 and 2026-12-29. See [Request sheets](#request-sheets). |
| 2026-12-31 | Send and Convert, idea B (Max): the Transfer card of the Money tab opens one full-height sheet with a Send / Convert switch; the coin page has Receive, Send and Convert. The last button asks for Face ID or fingerprint, else the Valu password, never both; no slide. No result page: the sheet closes, a short message shows, then the transaction sheet. See [Send and Convert](#send-and-convert). |

### Artboards

| Artboard | Size | What it shows |
| --- | --- | --- |
| Onboarding 01 - Splash | 402 × 874 | Logo glyph on the screen background |
| Onboarding 02 - Take control | 402 × 874 | Gradient glow, app icon, title, primary button, text button |
| Onboarding 03 - Sign in | 402 × 874 | Glass panel with two text fields and a primary button, system keyboard |
| Onboarding 04 - Device key | 402 × 874 | Step screen: step icon, title, body, next steps, primary button |
| Onboarding 05 - Device key alert | 402 × 874 | Screen 04 under a dim overlay with an alert |
| Onboarding 06 - Connect account | 402 × 874 | Step screen with one done step |
| Onboarding 07 - Camera alert | 402 × 874 | Screen 06 under a dim overlay with an alert |
| Onboarding 08 - Scan QR | 402 × 874 | Camera scanner with scrim and corner marks |
| Onboarding 09 - Accept credentials | 402 × 874 | Step screen with two done steps and an identity name |
| Onboarding 10 - Key accepted | 402 × 874 | Bottom sheet over a blurred background |
| Onboarding 11 - Home | 393 × 852 | Icon buttons, welcome card, activity row, tab bar |
| Crypto - Empty balance | 393 × 852 | Balance display (zero), asset row, action grid, tab bar |
| Money - With balance | 393 × 852 | Balance display ($85.27), asset row, action grid, tab bar |
| Sheet - Send attributes | 393 × 852 | Sheet over a blurred background: icon, title, body, item row, two buttons (Figma: blue and white; the app draws one blue confirm button and the dark second button, the sheet exception of 2026-12-15) (added to `p-1-0` after the first import, see Authority; the Figma CSS wins over it) |

The status bar, the home indicator, the keyboard and the device corner radius
(62 px on 402-wide artboards, 55 px on 393-wide artboards) are iOS system
chrome. They are not part of this design language. Do not copy their values
into tokens.

## Character

- Dark and light, as the phone is set (decision 2026-12-25). Every artboard is
  dark (`#292929`); the light set is in [Light set](#light-set). The values in
  the rest of this document are those of the dark set.
- The system UI follows too: the keyboard, alerts, action sheets, pickers,
  sheets, Liquid Glass, bar icons, launch screens and the iOS app switcher
  cover, also in the old wallet UI (its own surfaces stay light in both
  settings). Nothing forces a style: no `UIUserInterfaceStyle` in
  `ios/verusMobile/Info.plist`, no `setDefaultNightMode` on Android (AppTheme
  and SplashTheme are DayNight; `values-night` has the dark launch colours).
  The Android keyboard colour stays the choice of the keyboard app.
- One colour moment per screen. The onboarding screens share one large, soft,
  slowly changing gradient background at the top. The tab screens use no
  glow; small coloured icon discs carry the colour.
- Flat neutral surfaces with a thin 1 px light outline (`#FFFFFF1A`; no
  outline in the light set). No
  shadows anywhere (`find_nodes` for `boxShadow` returns 0 nodes).
- Large rounded shapes: 24 px on buttons, cards, panels and sheets; full
  pills on the tab bar and icon buttons.
- One typeface (Inter), two weights (400 and 600), no letter spacing.
- Outline icons with round caps and round joins.

## Colour

All hex values are exact. An 8-digit hex value has alpha in the last two
digits (for example `#00000052` is black at 32 %).

### Neutral surfaces

| Proposed token | Value | Role | Where it appears |
| --- | --- | --- | --- |
| `--color-surface` | `#292929` | Screen background. Also sheet background. | All artboards except 08; "Modal" on 10 |
| `--color-surface-card` | `#1F1F1F` | Card background | "Welcome card" on 11 |
| `--color-surface-raised` | `#3D3D3D` | App icon tile. Scanner background. | "App icon" on 02–07, 09; artboard 08 |
| `--color-surface-glass` | `#292929B3` | Glass panel over the glow (with `backdrop-filter: blur(32px)`) | "Panel" on 03 |
| `--color-fill-subtle` | `#00000052` | List row and action card fill | "Activity row" on 11; action cards on Crypto and Money |
| `--color-fill-field` | `#0000000F` | Text field fill | Text fields on 03 |
| `--color-fill-icon-button` | `#FFFFFF1A` | Round icon button fill | "Scan button", "Settings button" on 11 |
| `--color-tabbar` | `#3C3C3CB3` | Tab bar background | "Tab bar" on 11, Crypto, Money |
| `--color-tab-active` | `#3F3F3F` | Active tab pill | Active tab on 11, Crypto, Money |
| `--color-backdrop` | `#26272A` | Base of the blurred background behind a sheet | "Blurred background" on 10 |

### Text and lines

| Proposed token | Value | Role | Where it appears |
| --- | --- | --- | --- |
| `--color-text` | `#FFFFFF` | Primary text, titles, icon strokes | All screens |
| `--color-text-secondary` | `#EBEBEB` | Secondary text: subtitles, meta, tab labels, step labels | 03, 04, 06, 09, 11, Crypto, Money |
| `--color-text-muted` | `#737373` | De-emphasised part of an identity name | ".valuid@" suffix on 09 |
| `--color-text-on-primary` | `#3D3D3D` | Label on the primary button | All primary buttons |
| `--color-border` | `#FFFFFF1A` | 1 px outline on dark surfaces (Paper; see Open points for the Figma sheet) | Glass panel, welcome card, action cards, sheets |
| `--color-border-on-light` | `#0000001A` | 1 px outline on the white primary button | All `#FAFAFA` buttons |
| `--color-border-subtle` | `#FFFFFF14` | 1 px outline on the tab bar | Tab bar |

Two opacity values make text quieter. The designs apply them as `opacity` on
the text node, not as a new colour.

| Proposed token | Value | Use |
| --- | --- | --- |
| `--opacity-step` | `60%` | Step labels (done and next) on `--color-text-secondary`. Done-step check icon (opacity 0.6 inside the SVG). |
| `--opacity-placeholder` | `40%` | Text field placeholder on `--color-text`. Zero amount "0 VRSC" on `--color-text-secondary`. |

The zero balance uses a colour with alpha, not node opacity: the digits
"0.00" are `#FFFFFF66` (white at 40 %). Propose `--color-text-placeholder:
#FFFFFF66` for that case.

### Light set

Decision of 2026-12-25 (Max: "Grouped grey, but with the blue buttons"; dark
mode "we keep as is"). The app follows the appearance setting of the phone; it
has no switch of its own. All values are in `src/redesign/theme/tokens.js`
(`palettes`), and the tables above stay the source of the dark set.

- The look: a pale grey page (`#F2F2F7`), white cards, lists and sheets, no
  card outline, no shadow, a `#E1E1E7` divider.
- Every main button is blue (`#0A5FC6`) with a white label, on a page, in a
  card and in a sheet, also the pill buttons. The second button is neutral grey
  with a `#111113` label and no outline. A destructive button is red.
- A sheet is white, so a card, a row or a field inside it is `#F2F2F7`. The
  components take these values by themselves inside a sheet (`SheetColors`).
- The page grey and the grey of the second button are close, so the second
  button on a page is one step darker (`#E4E4EA`) than in a sheet (`#EDEDF2`).
- The sheet handle is `#3C3C43` at 60 %, not the 30 % of the mockup: it is the
  "Close" element for screen readers and needs 3:1.
- A disabled filled button (primary, confirm, destructive) is `#E4E4EA` with a
  `#5C5C64` label (5.2:1), not dimmed: at 40 % the white label on pale blue
  could not be read. A loading button keeps its fill and spinner. The second
  button and the dark set stay at 40 %.
- Android: the round fill of the back and close button is `#EDEDF2` where it
  sits on white (a sheet, the Scan QR band); on the grey page it stays white at
  66 %. The account row of the "Remove profile" and "Already have" sheets is
  `#F2F2F7`, because it has no outline in the light set.
- Android system bars: the launch and app themes set the icon colour by
  resource (`values`, `values-v35`, `values-night`), so the icons are dark on
  the light page from the first frame. The navigation bar icons are dark from
  API 35 (edge to edge); below it the navigation bar stays black with light
  icons.

| Token | Dark | Light | Light, in a sheet | Role |
| --- | --- | --- | --- | --- |
| `surface` | `#292929` | `#F2F2F7` | `#FFFFFF` | Page |
| `surfaceCard` | `#1F1F1F` | `#FFFFFF` | `#F2F2F7` | Card |
| `fillSubtle` | `#00000052` | `#FFFFFF` | `#F2F2F7` | List, row, action card |
| `sheet` | `#292929` | `#FFFFFF` | same | Sheet |
| `surfaceRaised` | `#3D3D3D` | `#E4E4EA` | same | Tile in a row, letter tile |
| `fillIconButton` | `#FFFFFF1A` | `#EEEEF3` | `#EDEDF2` | Icon disc in a row, copy button |
| `fillGlass` | `#FFFFFF1A` | `#FFFFFFA8` | same | Round button where the system draws no glass |
| `fillBackButton` | `#404040A8` | `#FFFFFFA8` | `#EDEDF2` | Back and close circle (Android) |
| `fillDisabled` | none (40 %) | `#E4E4EA` | same | Disabled filled button |
| `textDisabled` | none (40 %) | `#5C5C64` | same | Label on it |
| `fillItemRow` | `#00000000` | `#F2F2F7` | same | Account row in a sheet |
| `borderSubtle` | `#FFFFFF14` | `#E1E1E7` | same | Divider |
| `text` | `#FFFFFF` | `#111113` | same | Text, icons |
| `textSecondary` | `#EBEBEB` | `#4A4A52` | same | Second text |
| `trail` | `#EBEBEBCC` | `#55555D` | same | Chevron and close mark of a Home row |
| `textPlaceholder` | `#FFFFFF79` | `#67676F` | same | Placeholder, zero amount |
| `accent` | `#2E91FA` | `#0A5FC6` | same | Links, focus, selection, the selected tab (iOS) |
| `androidActive` | `#6DB4FF` | `#0A5AB8` | same | Selected tab (Android) |
| `primary` | `#FAFAFA` | `#0A5FC6` | same | Main button, progress bar, text button label |
| `textOnPrimary` | `#3D3D3D` | `#FFFFFF` | same | Label on it |
| `accentFill` | `#0573E9` | `#0A5FC6` | same | Confirm button of a sheet |
| `buttonSubtle` | `#00000052` | `#E4E4EA` | `#EDEDF2` | Second button (no outline in light) |
| `error` | `#FF6B6B` | `#C4232D` | same | Error text, the fill of a destructive button |
| `textOnDanger` | `#292929` | `#FFFFFF` | same | Label on it |
| `success` | `#42DF5E` | `#1A7F37` | same | Success, incoming amount |
| `highlight` | `#FFD56F` | `#9A5A00` | same | Pending, "Not backed up" (text) |
| `warningIcon` | `#FFD56F` | `#B26A00` | same | Warning icon |
| `fillField` | `#00000052` | `#FFFFFF` | `#F2F2F7` | Text field |
| `borderField` | `#FFFFFF55` | `#84848D` | same | Edge of a text field |
| `actionReceive` | `#1F89FA` | `#1668D8` | same | Receive disc |
| `actionTransfer` | `#F153AB` | `#D0348D` | same | Transfer disc |
| `segmentOn` | `#5A5A5E` | `#FFFFFF` | same | Chosen part of the Send / Convert switch (iOS) |
| `actionBuy` | `#899BFF` | `#5563E0` | same | Buy and Convert disc |
| `actionSell` | `#5DB9BA` | `#1C7F86` | same | Sell disc |
| `chartBar` | `#3D3D3D` | `#878791` | same | Chart bar |
| `chartBarSelected` | `#FAFAFA` | `#1C1C1E` | same | Selected chart bar |
| `androidBar` | `#333333` | `#FFFFFF` | same | Android tab bar |
| `androidActivePill` | `#1F89FA42` | `#00000012` | same | Pill of the selected tab (Android) |
| `sheetHandle` | `#FFFFFF66` | `#3C3C4399` | same | Handle of a sheet |
| `drawnScrim` | `#0000004D` | `#0000004D` | same | Dim behind a sheet the app draws |

How to use it in code:

- `const useStyles = themedStyles(colors => ({...}))` in place of
  `StyleSheet.create`, and `const styles = useStyles()` in the component.
  `useColors()` gives a colour for JSX. Both follow a change of the setting
  while the screen is open, with no remount (`theme/theme.js`).
- A component that draws a sheet itself asks for `useStyles('sheet')`.
- Ripples: `useRipples()` (`components/press.js`). Icons: `Icon` maps the design
  colours of its markup; `onFill` keeps the white parts on a coloured fill.
- Never write a colour in a screen (`theme/__tests__/theme.test.js`). Never
  change a dark value (`theme/__tests__/darkUnchanged.test.js`).

Fixed in both sets on purpose: credential card colours and the edge of a card,
the ready HumanPass picture, issuer tiles, the profile colours the user picks,
the letter picture of a profile with no photo, the Valu gradient,
coin logos, a QR code on white, the camera with its dark scrim,
white corner marks and light status bar icons.

### Brand and accent

| Proposed token | Value | Role | Where it appears |
| --- | --- | --- | --- |
| `--color-primary` | `#FAFAFA` | Primary button fill. Text button label. | All primary buttons; "Recover vault" on 02 |
| `--color-accent` | `#1F89FA` | Focus, selection, the active tab, links and the blue step. Not a button fill (decision 2026-12-15), except the confirm button of a sheet (sheet exception, Max, 2026-12-15) | Focused text field border (03), active tab icon and label, "Device key" step icon (04, 05), Receive icon disc. The Figma sheet shows a blue "Send" button; the Figma differs and the rule wins ([Sheet and alert](#sheet-and-alert)) |
| `--color-success` | `#42DF5E` | Completed or confirmed state | Key icon on 10, check-badge icon on welcome card (11), smile icon on 09 |
| `--color-success-soft` | `#90F993` | Small link icon next to the balance label | "Balance link icon" on Money |
| `--color-highlight` | `#FFD56F` | The yellow step | "Connect account" step icon on 06, 07 |
| `--color-error` | `#FF6B6B` | Error text and error state. Addition by Max's side, not by the design team (decision 2026-11-25). | Error states on `p-2-0` (R05, R06, R13, R18) |

### Category colours (icon discs)

| Proposed token | Value | Where it appears |
| --- | --- | --- |
| `--color-action-receive` | `#1F89FA` | Receive card icon disc |
| `--color-action-transfer` | `#F153AB` | Transfer card icon disc |
| `--color-action-buy` | `#899BFF` | Buy card icon disc |
| `--color-action-sell` | `#5DB9BA` | Sell card icon disc |
| `--color-asset-vrsc` | `#3165D4` | Verus asset disc (also the fill inside the VRSC logo SVG) |

### Alert and overlay colours

The light alert on 05 and 07 follows the iOS system alert. Its colours are
light on purpose. Keep these values for reference only: in-app questions use
[Sheet and alert](#sheet-and-alert), and the OS draws permission prompts.

| Proposed token | Value | Role |
| --- | --- | --- |
| `--color-scrim` | `#28283066` | Dim overlay behind an alert ("Dim overlay" on 05, 07) |
| `--color-alert-surface` | `#CDCDD0EB` | Alert background |
| `--color-alert-text` | `#000000` | Alert title, message and secondary button label |
| `--color-alert-button` | `#78788052` | Alert secondary button ("No") |
| `--color-alert-confirm` | `#0A72EA` | Alert confirm button ("Yes"), label `#FFFFFF` |
| `--color-scanner-scrim` | `#000000` at 50 % | Scanner scrim with a square cutout (SVG path with `opacity="0.5"`) |

### Brand gradient stops

The app avatar on "Activity row" (11) uses a conic gradient. The glow images
use the same hues (see [Onboarding background](#onboarding-background)).

```
conic-gradient(in oklab from 90deg at 50% 50%,
  #B1FFCA 0%, #7BFEA4 14.29%, #45FC7E 28.57%, #33E4BF 42.86%,
  #21CBFF 57.14%, #51A4FD 71.43%, #81D2E4 85.71%, #B1FFCA 100%)
```

| Proposed token | Value |
| --- | --- |
| `--color-brand-mint` | `#B1FFCA` |
| `--color-brand-green-light` | `#7BFEA4` |
| `--color-brand-green` | `#45FC7E` |
| `--color-brand-teal` | `#33E4BF` |
| `--color-brand-cyan` | `#21CBFF` |
| `--color-brand-blue` | `#51A4FD` |
| `--color-brand-sky` | `#81D2E4` |

The Figma sheet names a second conic gradient "Verification". It fills the
app icon in the sheet's item row (40 × 40, radius 12):

```
conic-gradient(from 0deg at 50% 50%,
  rgba(177,255,202,0.9) 0deg, rgba(69,252,126,0.9) 93.6deg,
  rgba(33,203,255,0.9) 270deg, #51A4FD 324deg, rgba(177,255,202,0.9) 360deg)
```

Proposed token: `--gradient-verification` (Tailwind v4 has no gradient
namespace; keep it as a named constant in code). Its stops are the brand
colours `#B1FFCA`, `#45FC7E`, `#21CBFF` at 90 % alpha and `#51A4FD`. The
Activity avatar on Home uses the 7-stop conic gradient above.

## Onboarding background

Decision of 2026-11-25. This section replaces the earlier rule "the glow
colour follows the step".

### Model

- One background sits behind all onboarding screens. It is mounted once and
  does not restart when the user moves between screens.
- Its state is a function of time only, not of the route or the step.
- Four colour sets, taken from the four Paper glow images (see
  [Source images](#source-images)). Order and cycle:
  02 Take control → 06 Connect account → 09 Accept credentials → 04 Device key
  → back to 02.
- Cycle length: 180 s. Each set has 45 s, with a 15 % dwell on each set.
  The cycle wraps with no jump.
- Colours mix in OKLCH (in React Native, LAB is the closest available), so
  blue to yellow passes through cyan and green, never grey.
- Colour, glow position and field motion use one clock.
- Reduced motion: a still image with the 02 colours.
- No glow on the camera screen (08) and on a sheet over Home (10): fade the
  background out with an opacity change.
- Accepted by Max: the first glow (the 02 set) sits 67 px higher than in the
  Paper still of "Onboarding 02". Its centre is at y 79, the same as the 04 and
  09 sets. Reason: at Paper's 02 position the step labels on 06 and 09 drop to
  contrast 1.6 when the 02 colours pass behind them.

### Valu blue

Decision of 2026-12-25 (Max: "F" for the start screen, "A colours for the
onboarding things", then "make dark mode blue too"). Both sets.

- Colours: the same 11 fields, places, cycle and drift, in the blues of the
  Valu icon (`components/gradientData.js`): `LIGHT_SETS`, and deeper blues in
  dark (`DARK_SETS`), so a white title on the glow can be read. They replace the green,
  yellow and blue of the Paper artboards; the colours in the tables below are
  the record of those artboards.
- Start screen and lock screen ("Light behind the icon",
  `components/iconHalo.js`): in place of the glow, a blue light behind the logo
  tile, with one soft ring leaving it every 3.5 s. It follows the measured place
  of the tile and ends above the title. Reduce Motion: a still picture.
- The light has its own colours per set: pale sky to azure with white rings in
  light (`HALO_LIGHT`); deep blue to cyan with sky blue rings in dark
  (`HALO_DARK`), because white rings turn grey on the dark page.
- On the way to the next step the light cross-fades to the blue glow. All other
  steps, the backup flow and the "Get your HumanPass" sheet have the blue glow.
- iOS app switcher picture: the blue glow, one picture per set
  (`AppSwitcherCover.imageset`).

### Colour sets

The glow is rebuilt from 11 soft radial fields with one shared layout. Only
their colours change. Base colour and glow centre (screen coordinates on a
402 × 874 frame) for each set:

| Set | From artboard | Hues | Base colour | Glow centre (x, y) | Hex overlay (left, top) |
| --- | --- | --- | --- | --- | --- |
| 1 | 02 Take control | teal, blue, green | `rgb(77,240,168)` `#4DF0A8` | 153, 79 | 117, 162 |
| 2 | 06 Connect account | yellow, green | `rgb(123,246,125)` `#7BF67D` | 226, 60 | 134, 45 |
| 3 | 09 Accept credentials | light green | `rgb(102,245,136)` `#66F588` | 139, 79 | 13, 56 |
| 4 | 04 Device key | green, cyan, blue | `rgb(53,209,238)` `#35D1EE` | 139, 79 | 176, 160 |

The 11 field positions and the 11 field colours per set are in the `DATA`
object of the accepted mockup:
`docs/redesign/mockups/onboarding-first-screen.html` on branch
`claude/redesign-onboarding-mockup` (commit `aadd02bf`), with the note
`docs/redesign/mockups/onboarding-gradient-motion.md`. Copy the values from
there. Do not retype them by eye.

Motion: the mockup offers four styles on the same clock (Slow drift,
Breathing, Flowing, Colour only). Its default is Slow drift. The final style
is not decided (see Open points).

### Source images

The Paper artboards hold the glow as stills. These stills are the source of
the four colour sets.

#### What a still is

- A raster PNG, 1228 × 1398 px (2× of the 614 × 699 node). It is not a CSS
  gradient.
- Shape: a soft, egg-shaped ellipse with grain (noise), on a transparent
  background. The corners have alpha 0. The centre has alpha about 230–240.
- The screen background (`#292929`) shows through the transparent area.

#### Placement of the stills

- Outer frame "Gradient glow": 630 × 678, `position: absolute`, content
  centred.
- Inner frame: 461 × 547, `rotate: -21.57deg`, `transform-origin: 50% 50%`.
- Image node: 614 × 699 at `left: -76px; top: -76px` inside the inner frame,
  `background-size: 100% 100%`.
- The frame position changes per screen:

| Screens | Frame `left`, `top` | Image (by content) | Sampled colours (centre of the ellipse) |
| --- | --- | --- | --- |
| 02 Take control, 03 Sign in | −162, −193 | Glow A: blue left, green right | `#2EC0FE` (left), `#48FB85` (right), `#A0F4CD` (top), `#4CE1C5` (centre) |
| 04 Device key, 05 Device key alert | −176, −260 | Glow B: mirror of A, green left, blue right | `#59FC8D` (left), `#24CBF9` (right), `#A0F3CD` (top) |
| 06 Connect account, 07 Camera alert | −89, −279 | Glow C: yellow left, green right | `#F0E153` (left), `#4EFC80` (right), `#B5FABC` (top), `#A6F076` (centre) |
| 09 Accept credentials | −176, −260 | Glow D: green | `#5AFC8C` (left), `#86F790` (right), `#96F7BA` (top), `#67F48D` (centre) |

The sampled colours are 25 × 25 px averages read from the PNG files. Use them
to describe the glow. Do not build the glow from them as stops.

#### Hex overlay

Screens 02, 04, 06 and 09 add a "Hex overlay" over the glow: a 186 × 206 frame
with `mix-blend-mode: overlay`. It holds an SVG hexagon outline (values read
from the file on 02: 386 × 406,
opacity 0.5, Gaussian blur `stdDeviation="50"`, fill `#FAFAFA`, stroke
0.66 px with white and black gradients at 8 %). Position (`left`, `top`):
02 at (117, 162), 04 at (176, 160), 06 at (134, 45), 09 at (13, 56). Screens
03, 05 and 07 do not have it.

### Rules

- Do: use the onboarding background only on onboarding screens.
- Do: mount it once behind the onboarding navigator, so its clock never
  resets on navigation.
- Do: drive colour from time only. Do not tie a colour set to a screen or a
  step.
- Do: draw it with the approved drawing library (chosen at build time). The
  mockup note describes a build with Reanimated and `react-native-svg` only;
  use it as a reference, not as a choice.
- Do not: put the glow on tab screens (Home, Crypto, Money have none).
- Do not: put text directly on the brightest part of the glow. In the designs,
  only the app icon tile sits on the glow; text starts below it.
- Do not: replace the glow with a linear gradient bar.
- Do not: ship the four Paper PNG stills as the moving background. They are
  sources for the colour sets only. One still may serve as the
  reduced-motion image.

## Typography

The two Inter files of the app come without the contextual feature (`calt`): it drew
the x of "n4x1" as a multiplication sign and "->" as an arrow. A name, an address,
a key and an amount show as they are (`src/redesign/__tests__/fonts.unit.test.js`).

Family: Inter, with `system-ui, sans-serif` as fallback. The status bar uses
`system-ui` (system chrome). No serif face appears anywhere.

Weights: 400 (Regular) and 600 (SemiBold) only. `find_nodes` finds no weight
500 or 700.

Letter spacing: none. No node sets `letterSpacing` (`find_nodes` returns 0).
Use `0`.

Text transform: none. No uppercase labels.

| Role | Proposed tokens | Size / line height | Weight | Colour | Where it appears |
| --- | --- | --- | --- | --- | --- |
| Display (balance) | `--text-display`, `--leading-display` | 48 / 58 | 600 | `--color-text` | "Balance" on Crypto, Money |
| Title | `--text-title`, `--leading-title` | 28 / 36 | 600 | `--color-text` | Screen titles 02, 04, 06; sheet title 10; identity name 09 |
| Title (card) | — | 28 / 34 | 600 | `--color-text` | "Welcome message" on 11 (see Open points) |
| Alert title | `--text-alert`, `--leading-alert` | 17 / 22 | 600 | `--color-alert-text` | Alerts on 05, 07; alert button labels |
| Alert message | `--text-alert`, `--leading-alert` | 17 / 22 | 400 | `--color-alert-text` | Alerts on 05, 07 |
| Label large | `--text-label`, `--leading-label` | 16 / 19 | 600 | `--color-text` | Button labels, panel title, section header "Activity", row title, card title, asset name, step labels |
| Body large | `--text-body-lg`, `--leading-body-lg` | 16 / 19 | 400 | `--color-text` or `--color-text-secondary` | Subtitles under titles on 02, 04, 06, 09 |
| Body | `--text-body`, `--leading-body` | 14 / 18 | 400 | `--color-text` or `--color-text-secondary` | Panel subtitle, field text, text button, card and sheet body |
| Label small | `--text-label-sm`, `--leading-label-sm` | 13 / 16 | 600 | `--color-text` | "Total Balance" |
| Caption | `--text-caption`, `--leading-caption` | 12 / 15 | 400 | `--color-text` or `--color-text-secondary` | Row meta, action card description, asset amount |
| Tab label | `--text-tab`, `--leading-tab` | 10 / 12 | 600 | `--color-text-secondary`, active `--color-accent` | Tab bar |

Mixed sizes inside one line:

- Identity name (09): "firstname_lastname" at 28 / 36 / 600 `#FFFFFF`, then
  "." at 28 px `#737373`, then "valuid@" at 16 px `#737373`. Same baseline.
- Zero balance (Crypto): "$" at `#FFFFFF`, then "0.00" at `#FFFFFF66`.

Text button: the size of the filled button label (`type.button`): iOS
17 / 22 / 600, Android 16 / 19 / 600, `#FAFAFA`, no underline (decisions
2026-12-15 and 2026-12-16, Max; the Figma "Recover vault" on 02 is 14 and
underlined, the rule wins).

Rules:

- Do: use only the roles above.
- Do: use 600 for every label and title, 400 for every sentence.
- Do not: add a third weight, letter spacing, italics or uppercase.
- Do not: set text smaller than 12 px, except the tab label (10 px).

## Spacing

Values read from gaps, paddings and positions. Px values are in points (iOS)
and dp (Android).

| Proposed token | Value | Where it appears |
| --- | --- | --- |
| `--spacing-1` | 4 px | Tab bar inline padding; alert text inline padding; keyboard row gap (system) |
| `--spacing-2` | 8 px | Title-to-body gap; icon-to-label gap in step and section header; alert text gap; alert button gap |
| `--spacing-3` | 12 px | Row icon-to-text gap; asset row gap |
| `--spacing-4` | 16 px | Text field padding; icon-to-text block gap; alert padding and gap; action card padding and grid gap; row top padding; tab screen gutter |
| `--spacing-5` | 20 px | Page gutter on 02 and 03 |
| `--spacing-6` | 24 px | Card, sheet and panel content padding; gap between next steps (04); gap inside glass panel |
| `--spacing-8` | 32 px | Glass panel padding |
| `--spacing-9` | 36 px | Page gutter on step screens 04–09 |
| `--spacing-10` | 40 px | Gap between app icon and text on 02 |
| `--spacing-12` | 48 px | Gap between card content and its button (welcome card, sheet) |

Off-scale values in the designs: 1 px and 3 px (icon-to-label gap in tabs),
6 px (keyboard, system). Do not add them to the scale.

Page gutters (left edge to content):

| Screen group | Gutter | Content width |
| --- | --- | --- |
| Tab screens (11, Crypto, Money) | 16 px (cards at 16, balance digits at 14) | 361 px on a 393 frame |
| Onboarding 02, 03 | 20 px | 362 px on a 402 frame |
| Step screens 04–09 | 36 px | Button 330 px; text block 342 px (04, 06) or 330 px (09) |
| Sheet on 10 | 30 px | 343 px |

These differ. See [Open points](#open-points).

## Radii

| Proposed token | Value | Use |
| --- | --- | --- |
| `--radius-xs` | 4 px | Scanner corner marks |
| `--radius-sm` | 12 px | Avatar tile (40 × 40) |
| `--radius-md` | 20 px | Item row in a sheet (58 high, Figma) |
| `--radius-lg` | 24 px | Primary button, glass panel, card, action card, list row, sheet, alert button |
| `--radius-field` | 30 px | Text field (renders as a pill) |
| `--radius-icon-tile` | 32 px | App icon tile (96 × 96) |
| `--radius-alert` | 34 px | Alert |
| `--radius-full` | 9999 px | Elements whose radius is half their height: icon button (22 on 44), tab bar (31 on 62), active tab (27 on 54), icon disc (16 on 32) |

The primary button is 50 px high with a 24 px radius. That is 1 px less than
a full pill. Keep 24 so that the button matches the cards.

## Borders

- 1 px solid `#FFFFFF1A` (`--color-border`) on: glass panel, welcome card,
  action cards and sheets (Paper values). The Figma sheet CSS has no border on
  its card and buttons, and `rgba(255,255,255,0.08)` on the item row. The light
  outline separates a same-tone surface from the `#292929` background.
- 1 px solid `#0000001A` (`--color-border-on-light`) on every white
  (`#FAFAFA`) button.
- 1 px solid `#FFFFFF14` on the tab bar.
- Sheet: no border of our own since 2026-12-11; the system sheet draws its
  edge. See [Sheet and alert](#sheet-and-alert).
- Text field: 1 px solid. Focused: `#1F89FA`. Not focused: `#FFFFFF`.
- Scanner corner marks: 3 px solid `#FFFFFF` on two sides, 18 × 18, radius
  4 px on the outer corner.
- List rows ("Activity row") and the light alerts on 05 and 07 have no border.

## Shadows, blur and depth

- No shadows. Do not add `shadow*` or `elevation`.
- Depth comes from fills and the thin outline.
- Blur appears in four places:
  - Glass panel (03): `backdrop-filter: blur(32px)` on `#292929B3`.
  - Behind the sheet on 10: four soft blobs with `filter: blur(28px–30px)` on
    `#26272A`. Blobs: `#6B5848` 130 × 150 at 80 %, `#3A3F44` 280 × 60 at 70 %,
    `#25415A` 90 × 100 at 70 %, `#4A2C3A` 90 × 90 at 70 %.
  - Behind the sheet on "Sheet - Send attributes": three soft blobs on
    `#1C1C1F`: `#232A3D` 200 × 220, blur 40 px, 80 %; `#1F2A22` 120 × 120,
    blur 40 px, 70 %; `#2B2B30` 200 × 90, blur 36 px, 80 %.
  - Hex overlay: SVG Gaussian blur (see [Onboarding background](#onboarding-background)).
- The blobs are drawn stand-ins for "the real screen behind, blurred and
  darkened" (decision of 2026-11-25). Since 2026-12-11 the system sheet
  draws the dim. Do not draw blobs.
- The tab bar has an alpha fill but no backdrop blur in the designs.

## Icons

- Style: outline (stroke) icons, `fill="none"`, `stroke-linecap="round"`,
  `stroke-linejoin="round"`. The Valu logo and the VRSC logo are filled.
- Stroke colour: `#FFFFFF` (tab icons, action icons, section icon),
  `#EBEBEB` (scan, settings, done-step check), or a step/semantic colour for
  the large step icon.

| Size (box) | Stroke | Colour | Use |
| --- | --- | --- | --- |
| 48 × 48 | 2 px (1.6 px on the welcome card icon) | `#1F89FA`, `#FFD56F` or `#42DF5E` | Step icon and hero icon above a title |
| 32 × 32 inside a 44 × 44 button | 1.33 px | `#EBEBEB` | Scan button (Home) |
| 27 × 27 inside a 44 × 44 button | 1.33 px | `#FFFFFF` | Settings button (Home) |
| 24 × 24 | 1.5 px | `#FFFFFF` | Tab icons (inactive, and the active Money tab) |
| 22 × 22 (viewBox 24) | 2 px | `#1F89FA` | Active Home tab icon on 11 (inline SVG) |
| 24 × 24 | 1 px | `#FFFFFF` | Section header icon ("Activity") |
| 20 × 20 inside a 32 × 32 disc | 1 px | `#FFFFFF` | Action card icons |
| 16 × 16 | 1.5 px, opacity 0.6 | `#EBEBEB` | Done-step check |
| 16 × 16 | 1 px | `#90F993` | Balance link icon |

- Logo: the real logo in its brand colours, the artwork of the app icon,
  52 × 46 (`ValuLogo`; Max, 2026-12-25), in both sets.
  On the splash it sits on the background. On other onboarding screens it sits
  in the app icon tile: 96 × 96, white (`fillLogoTile`), radius 32, centred in a
  112 × 112 frame.
- Avatar: 40 × 40, radius 12, brand conic gradient, white logo glyph
  26 × 22 inside.
- Icon disc: 32 × 32 circle, category colour, white icon 20 × 20 inside. The
  VRSC disc holds a 26 × 26 logo.

Rules:

- Do: use one stroke family. Keep round caps and joins.
- Do: put a coloured icon only in a disc, or as the 48 px step icon.
- Do not: mix filled and outline icons in one row or bar.
- Do not: use the app's current Feather/vector-icon glyphs on redesigned
  screens without checking stroke weight and caps against this table.

## Components

Sizes are in px (pt/dp). Tokens refer to the tables above.

### Primary button

- Anatomy: a filled container with one centred label.
- Size: height 50. Width fills the content column (362, 330, 313, 298 or 295
  in the designs).
- Tokens: fill `--color-primary` (`#FAFAFA`), border 1 px
  `--color-border-on-light` (`#0000001A`), radius `--radius-lg` (24), label
  `type.button` in `--color-text-on-primary` (`#3D3D3D`): iOS 17 / 22 / 600
  (Apple's button label), Android 16 / 19 / 600 (decision 2026-12-16).
- Position: at the bottom of the screen above the home indicator, or at the
  bottom of a card, panel or sheet.
- States in the designs: default only. On 05 the button shows through the
  dim overlay; that is not a disabled style.
- Do: use one primary button per screen. It is the only filled button in the
  view (decision 2026-12-15). A second action is a text button.
- Do: write a short verb label ("Enable", "Accept", "Close", "Dismiss").
- Light set (Max, 2026-12-25): the primary button is blue (`#0A5FC6`) with a
  white label, everywhere. The rule below and its exception are for the dark
  set.
- Do not: colour any button blue, on a screen or in a sheet. Blue is for
  focus, selection, the active tab, links and the blue step. Never show a blue
  button and a white button in the same view (decision 2026-12-15; see
  [Sheet and alert](#sheet-and-alert)).
- Exception (Max, 2026-12-15): the confirm button of a sheet is blue, alone
  or in a pair; the second button of the pair is the dark button. A full
  screen keeps the white primary button. See
  [Sheet and alert](#sheet-and-alert).
- Do not: invent pressed, disabled or loading states. See Open points.

### Text button

- Anatomy: a label with no underline, no fill and no border, in a 44 pt
  (iOS) / 48 dp (Android) touch area. Native per platform (decision
  2026-12-15, Max): iOS draws a plain borderless button (the label dims to
  30 % while pressed); Android draws the Material 3 text button (a
  full-radius pill around the label, padding 12 at the sides, with the
  ripple, no fill).
- Size: minimum height 44 (iOS) / 48 (Android) plus a 4 px hit slop; the
  width hugs the label (the pill of the ripple on Android), centred in the
  column.
- Tokens: `type.button`, the label of the filled button (iOS 17 / 22 / 600,
  Android 16 / 19 / 600; decision 2026-12-16), colour `--color-primary`
  (`#FAFAFA`). No underline (the Figma "Recover vault" on 02 is 14 and
  underlined; the rule wins).
- Use: a secondary path under the primary button ("Wallet recovery", "Skip",
  "Change photo", "Do it later"). It is the quiet second action in a view
  that already has a filled button (decision 2026-12-15).
- Component: `TextLink` in `src/redesign/components/ValuButton.js`, one for
  every use (a sheet's `variant: 'text'` button too). Do not draw another.
- Do: place it directly under the primary button, 6 px below it (735 + 50 to
  791 on 02).
- Do: when it ends a group of buttons at the bottom of a screen, keep its
  touch area above the home indicator zone of the iPhone: bottom inset + 4
  under it (`useLinkBottomGap` in `src/redesign/components/Layout.js`; Max,
  2026-12-17). On Android the group ends bottom inset + 8 above the screen
  edge.
- Do: give every step one bottom action area (Max, 2026-12-17; rule of
  2026-12-18). The step screens (`StepScreen`) and the dense screens
  (`DenseScreen` footer) share it (`useBottomActions` in
  `src/redesign/components/Layout.js`). A filled button alone sits at the
  Paper spot (`useBottomGap`: 32 above the screen edge on an iPhone with a
  home indicator, 16 with a home button, bottom inset + 16 on Android), so
  the content has the room. With a text button under it the group ends at
  the text button's gap above (iPhone with a home indicator 38, home button
  8, Android inset + 8) and the filled button sits one row (6 and the text
  button) higher: 88, 58, inset + 62. The area finds its text button by
  itself (a `TextLink` inside it counts itself). With the keyboard open the
  group still sits 12 above the keyboard, unless it ends the scrolling
  content (large text; on the import screens a cramped field on Android).
- Do not: use it for a destructive action.

### Icon button

- Anatomy: a round fill with one outline icon.
- Size: 44 × 44, radius `--radius-full`.
- Tokens: fill `--color-fill-icon-button` (`#FFFFFF1A`), icon 32 or 27 px,
  stroke 1.33 px.
- Use: top-left Scan and top-right Settings on Home, 16 px from the side
  edges, top 67.
- Do not: give it a border.

### Copy button

Decision of 2026-12-12 (Max: the copy button is the same in every place).

- Next to a value (an address, a transaction ID, a message): the round icon
  button above, 44 × 44, fill `--color-fill-icon-button`, with the copy icon
  (two overlapping rounded squares, 20 px, stroke 1.5). Component:
  `CopyButton` in `src/redesign/components/CopyButton.js`. It sits at the
  right end of the row of its value.
- When the copy is the main action of a sheet or screen (Receive: "Copy
  address"; Backup: "Copy"): a full button with a label and the same icon.
- Feedback, the same in both forms: after a press the icon is a check mark
  (and the label of a full button is "Copied") for 1.4 s, and screen readers
  hear "Copied". Hook: `useCopy` in `src/redesign/components/useCopy.js`.
- A copy of a secret (the recovery phrase) also clears the clipboard after
  60 s; that screen keeps its own code for this and shows "Copied" for 2 s.
- Do not: copy on a press of the value text alone, with no visible button.
- Do not: put a copy button next to a name that is not an address (the own
  place "Transparent").

### System alert buttons (05, 07)

- Anatomy: two equal buttons side by side.
- Size: height 48, equal width (`flex: 1`), gap 8.
- Tokens: radius 24; secondary fill `#78788052` with label `#000000`;
  confirm fill `#0A72EA` with label `#FFFFFF`; label 17 / 22 / 600.
- Order: negative left ("No"), positive right ("Yes").
- These buttons belong to the light, iOS-style alert on 05 and 07. In-app
  sheets use the buttons in [Sheet and alert](#sheet-and-alert).

### Text field

- Anatomy: a pill container with one line of text. No label and no helper
  text in the designs; the placeholder names the field.
- Size: padding 16, line height 18, border 1 → height 52. Width 298 (panel
  content width).
- Tokens: fill `--color-fill-field` (`#0000000F`), radius `--radius-field`
  (30), border 1 px, text `--text-body` 14 / 18 / 400 `--color-text`,
  placeholder at `--opacity-placeholder` (40 %).
- States in the designs: focused (border `#1F89FA`), not focused (border
  `#FFFFFF`). Both fields show placeholders.
- Do: stack fields with a 16 px gap.
- Do not: invent error, disabled or filled-value styles. See Open points.

### Glass panel

- Anatomy: a centred panel over the glow with a title, a subtitle, fields
  and a primary button.
- Size: width 362 (20 px gutters), padding 32, gap 24 between the field group
  and the button. Inside the field group: gap 16; title and subtitle gap 8.
- Tokens: fill `--color-surface-glass` (`#292929B3`), `backdrop-filter:
  blur(32px)`, border 1 px `--color-border` (`#FFFFFF1A`), radius
  `--radius-lg`.
- Title: `--text-label` 16 / 19 / 600 white, centred. Subtitle: `--text-body`
  14 / 18 / 400 `#EBEBEB`, centred.
- Seen on: 03 Sign in.

### Step screen and step marks (stepper)

Since 2026-12-16 (Max) the onboarding steps show no step list: only the
current step block and the actions. The done and next steps below are kept for
the backup steps, which still use them.

The backup flow shows progress as a vertical text list, not as dots or a
bar.

- Anatomy, top to bottom:
  1. Glow and app icon tile at the top.
  2. Done steps: a list of rows. Each row is a 16 × 16 check icon
     (`#EBEBEB`, stroke 1.5, opacity 0.6), gap 8, then the step name at
     16 / 19 / 600 `#EBEBEB`, opacity 0.6. Rows have a 16 px gap (09).
  3. Current step block: 48 × 48 step icon, gap 16, then title 28 / 36 / 600
     white, gap 8, then body 16 / 19 / 400 `#EBEBEB`.
  4. Next steps: step names only, 16 / 19 / 600 `#EBEBEB`, opacity 0.6, no
     icon. Gap 24 between them (04).
  5. Primary button at the bottom.
- Positions on 04, 06, 09: current block at top 464, left 36. Next steps at
  top 650. Done steps at top 405 (06) or 370 (09). Button at top 791 or 792.
- Done and next steps use the same colour and opacity. Only the check icon
  tells them apart.
- On 09 the block is different: the step name is a small heading
  (16 / 19 / 600 white) above a 28 px identity name, then the body. There is
  no separate next-steps list because this is the last step.
- Do: take the real step order and copy from Paper page `p-2-0` "Onboarding -
  real flow". The step names on `p-1-0` (Device key, Connect account, Accept
  credentials) are the team's sample flow.
- Do: colour only the 48 px icon of the current step.
- Do not: use a coloured bar, a filled number badge, or a left edge marker for
  the current step.

### Sheet and alert

One component for every in-app sheet and in-app question:
`src/redesign/components/Sheet.js` (`Sheet` for a question with buttons,
`SheetFrame` for any other content). A new partial sheet must use it. Do not
build a sheet of your own, and do not open a sheet in an RN `Modal`.

Decision of 2026-12-11 (Max: everything is native): the sheet is the system
sheet of the platform, and it fits its content
(`src/redesign/components/systemSheet.js`, react-native-screens `formSheet`
with `fitToContents`).
Android 14 and older: both Android sheet paths set `sheetShouldOverflowTopInset`, only below API 35; without it react-native-screens never starts the enter transition there.
Android 14 and older, keyboard: the window is not edge to edge, so no IME inset reaches a system sheet and it would stay under the keyboard. Below API 35 every in-app sheet is therefore the drawn sheet (`drawnSheet.js`, chosen by `sheetKind.js`), which rises by the Keyboard events; it has the same 28 dp corners, dim and Back. The tall credential sheets (detent 1.0) keep the system sheet and add the status bar height to their top padding below API 35.

- iOS, every version: `UISheetPresentationController` with the system grabber
  and the solid Valu sheet colour (`sheet`: `#292929`, light `#FFFFFF`;
  decision of 2026-12-30). No Liquid Glass: the page behind showed through.
  The dim and the keyboard are dark or light as the phone is set (see
  [Character](#character)).
- Android: the Material 3 system bottom sheet, see
  [Platform: Android](#platform-android).
- No half or full height detents: Max rejected them (content was cut). A
  sheet with a long list (`fit`) is at most as high as the screen and its
  list scrolls (on Android with `nestedScrollEnabled`).
- The system draws the dim, the slide, the drag down and the tap outside
  that close the sheet. Android Back closes it, or steps back inside it
  (`onBack`). The drag handle is the one "Close" element for screen readers
  (decision of 2026-12-09); on iOS that is the system grabber.
- A sheet in the middle of an action (`swipe={false}`) shows no handle and
  does not close by a drag, a tap outside or Back.
- A sheet that holds an action that must finish (Sign, Send, a password
  check), and the sheet that shows its result, passes `holdsAction`. On
  Android that sheet is drawn by the app from open to close, because the
  system sheet cannot refuse a drag. It looks the same as the system sheet.
  iOS: no change (the system sheet refuses the drag). See
  [Platform: Android](#platform-android).
- One sheet at a time: the next sheet opens once the one before is gone
  (`onDismiss`, `src/redesign/components/useAfterDismiss.js`).
- A sheet can open over a full-height system sheet (Share Request, then the
  confirm step).
- Keyboard: the sheet rises above the keyboard (the system sheet by itself,
  the drawn Android sheet by its own code). On a short phone (iPhone SE,
  360 × 640) the sheet and the keyboard can be higher than the screen. Then
  the content takes its tight form (`SheetTightContext`): a question sheet
  shows no icon and no body text, the gaps are 16, and its two buttons share
  one row with the confirm button (blue, the sheet exception) on the right. The title, the field and
  both buttons stay above the keyboard, also with an error line. The body
  comes back when the keyboard closes. The sheet never goes under the
  status bar.
- Short screen (under 680 high) and a question about money or about who
  controls an ID (`facts` of `Sheet`): the dense form. The mark is 32 and
  beside the title, the title is 22 / 28, the gaps are 12 and 24. So the
  amount, the total and the warning show without a scroll at the normal text
  size on 360 × 640.
- More to read under the edge (large text): a line above the buttons and, on
  Android, a scroll bar that stays. The line goes at the end of the content.
- Android Back with the keyboard open closes the keyboard only. The next
  Back closes the sheet.

The decisions of 2026-11-25 and 2026-12-09 (blurred screen behind, tint
`#1C1C1F99`, floating card with a gradient border) are replaced. The content
rules below (icon, title, body, item row, buttons, gaps) stay and apply on
both platforms; the card values for the backdrop and the border no longer
apply.

Source: the design team's Figma CSS export of the "Send selected
attributes?" sheet (`~/.claude/orchestrator/notes/valu-wallet-redesign-figma-sheet-css.md`)
and the Figma screenshot of the same sheet. The Figma CSS wins over the
Paper import. Paper sources, read twice on 2026-11-25: "Sheet - Send
attributes", "Onboarding 10 - Key accepted", and the overlays on 05 and 07.
Each difference is listed under [Open points](#open-points) as "Paper import
differs from Figma".

Anatomy, back to front:

1. Dim: drawn by the system.
2. The system sheet, attached to the bottom edge (iOS 26 insets it from the
   edges by itself), with its handle.
3. Top group, column, gap 16: icon, then a text group (title, gap 16, body),
   then an optional item row.
4. Button group, column, gap 8: the white primary button, optional quiet
   second action (decision 2026-12-15: text button, or the dark quiet button
   where the sheet needs a second full-width control). Gap 48 between the top
   group and the button group. Sheet exception (Max, 2026-12-15): the
   confirm button is blue and the second button of a pair is the dark
   button (see the table and the rules below).
5. Bottom (2026-12-15): the last text ends the same distance above the end
   of the content in every question: the 24 padding plus 16 (where the label
   of a filled button sits inside its box). A sheet with no button adds 16
   under its text. A sheet whose only button is a [Text button](#text-button)
   puts the label's top where a filled button's top would be (48 under the
   top group) and ends 16 under the label.

| Part | Values (Figma CSS unless marked) | Token |
| --- | --- | --- |
| Backdrop tint | Replaced on 2026-12-11: the system draws the dim. Was: decision 2026-12-09: `#1C1C1F` at 60 % (`#1C1C1F99`) | `colors.sheetBackdrop` |
| Backdrop blur | Replaced on 2026-12-11: none of our own. Was: Gaussian blur 20 on the real screen (decision 2026-12-09). | — |
| Card | Width 343, height 464 for this content, left 29 and bottom 24 on a 402-wide screen; flex column, `align-items: flex-start`; padding 24; gap 48; fill `#292929`; radius 24 | `--color-surface`, `--radius-lg`, `--spacing-6`, `--spacing-12` |
| Card border | Replaced on 2026-12-11: none of our own. Was: not in the CSS export (a Figma gradient stroke does not export). Decision: thin gradient border. Exact stops, angle and width unknown. The screenshot shows a thin light edge. | — (Open point) |
| Content width | 293 (top group and button group) | — |
| Icon | 48 × 48 frame, 40 × 40 vector centred, outline, stroke 2 px `#FFFFFF` | `--color-text` |
| Title | Inter 600, 28 / 34, `#FFFFFF` | `--text-title`, line height 34 (see Open points) |
| Body | Inter 400, 14 / 18, `#FFFFFF`. Figma style `font/size/body/400`. | `--text-body` |
| Item row | Height 58; row, `justify-content: space-between`, centred; padding 8 12 8 8 (top, right, bottom, left); gap 12; border 1 px `rgba(255,255,255,0.08)` (= `#FFFFFF14`); radius 20; no fill | `--radius-md`, `--color-border-subtle` |
| Item row: app icon | 40 × 40, radius 12, "Verification" conic gradient (see [Brand gradient stops](#brand-gradient-stops)); white logo 28 × 28 at (6, 6) | `--radius-sm` |
| Item row: label | Inter 600, 16 / 19, `#FFFFFF`, 12 px after the icon. Figma style `font/size/title/600`. | `--text-label` |
| Item row: trailing icon | 24 × 24 frame, outline, stroke 1 px `#EBEBEB` (a lock in the screenshot) | `--color-text-secondary` |
| Button (both) | Height 50 (min height 48); padding 12; gap 6; radius 24; content centred; label wrapper padding-right 4; width 293. No border in the CSS. | `--radius-lg` |
| Primary button (Figma) | Fill `#1F89FA`; label Inter 600 16 / 19 `#FFFFFF` ("Send"). **The Figma differs; the rule of 2026-12-15 wins.** The app draws the positive action as the white primary button (below). | — |
| Primary button (app) | Fill `#FAFAFA`; label Inter 600 16 / 19 `#3D3D3D`. The only filled button in the sheet. | `--color-primary`, `--color-text-on-primary` |
| Second action | Figma: white "Cancel" (`#FAFAFA`). **The Figma differs; the rule wins.** The app draws a text button (no underline, 48 px touch area). Where the sheet needs a second full-width control: the dark quiet button (`ValuButton` variant `subtle`: fill `--color-fill-subtle`, 1 px light outline, label `#FFFFFF`). | `--color-fill-subtle`, `--color-text` |
| Sheet exception (app) | Decision of 2026-12-15 (Max), next to the rule "one filled button per view": in a sheet the confirm button is blue, alone or in a pair: fill `#0573E9`, label `#FFFFFF` (`ValuButton` variant `accent`). The second button of a pair is the dark button (`subtle`), never the white one. So, in a sheet, "Primary button (app)" is blue and "Second action" is the dark button (next row). A lone quiet action with no confirm meaning ("Hide") stays a text button. | `colors.accentFill`, `colors.text` |
| Second button of a pair | Decision of 2026-12-15 (Max): the dark button that Welcome already has. Fill `#00000052`, border 1 px `#FFFFFF1A`, label Inter 600 16 / 19 `#FFFFFF` ("Cancel", "Decline", "Not now"). Code: `ValuButton` variant `subtle`. Was (Figma CSS): fill `#FAFAFA`, label `#3D3D3D`. Why: the white button was the brightest part of the sheet (13.9 : 1 on `#292929`, the blue confirm button 4.2 : 1), so the second action looked more important than the confirm action. Apple and Google give a pair one filled button. | `colors.fillSubtle`, `colors.border` |
| Button sub-label | Figma style `font/size/title/100` = Inter 500, 10 / 12. Hidden in this sheet. | — (only use of weight 500) |
| Single button | Decision of 2026-12-15 (Max): a sheet with one action uses one blue button ("Done", "Close", "OK"), the same as the confirm button of a pair: fill `#0573E9`, label `#FFFFFF`. Code: `ValuButton` variant `accent`, the default of a lone button in `Sheet` and of `SheetButton` `alone`; a variant of the caller wins (`danger`). Was: one white button ("Close" on 10 in Paper), `secondary`. On a full screen the primary button stays white. | `colors.accentFill`, `colors.text` |

Figma type style names seen in the export:

| Figma style | Value | Role in this document |
| --- | --- | --- |
| `font/size/title/600` | Inter 600, 16 / 19 | Label large |
| `font/size/body/400` | Inter 400, 14 / 18 | Body |
| `font/size/title/100` | Inter 500, 10 / 12 | Hidden button sub-label |

The 28 px sheet title has no style name in the export.

Rules:

- Do: let the system draw the dim behind the sheet. Do not add a blur or a
  border of our own, and do not make the sheet see-through.
- Do: put the positive action on top as the white primary button and the
  cancel action under it as a quiet second action: the text button, or the
  dark quiet button where the sheet needs a second full-width control
  (decision 2026-12-15).
- Do not: put a blue button in a sheet, or a blue button next to a white one.
  A sheet has at most one filled button.
- Exception for sheets (Max, 2026-12-15): the confirm button of a sheet is
  blue (`accent`), alone or in a pair, and the second button of a pair is
  the dark button (`subtle`). On a full screen the primary button stays
  white. A view never shows a blue button and a white filled button
  together.
- Do: use the item row to name the party or item that the action concerns.
- Do: use this component for in-app yes/no questions instead of the light
  alert on 05 and 07.
- Do not: draw the blobs from the Paper stand-ins.
- Do not: put more than two buttons in a sheet.
- Do not: show the hidden button sub-label until a design uses it.
- Do not: build OS permission prompts (camera, Face ID). The OS draws them.
  The light alert on 05 and 07 copies the iOS look; its values are in
  [Alert and overlay colours](#alert-and-overlay-colours) for reference only.

### Full-height system sheet (iOS)

Decision of 2026-12-11. The credential sheets (Scan QR code, Receive
Credential, Share Request) and the credential view (`RedesignCredentialDetail`)
are iOS system sheets at full height. Every new
full-height sheet on iOS uses the same setup (`NATIVE_SHEET_OPTIONS` in
`src/redesign/home/HomeShell.js`).

- Do: keep the sheet native. iOS draws the rounded top, the grabber, the dim
  behind and the swipe down that closes.
- Do: keep the system grabber. Apple's own sheets on iOS 26 show it.
- Do: let the system style follow the phone. With dark colours under the light
  system style, the screen behind (`#292929`) stayed as bright as the sheet
  (`#1F1F1F`) and the two did not read as layers; colours and system style now
  always change together.
- Do: keep the sheet colour of the design (`#1F1F1F`; light: `#FFFFFF`).
- The credential view has no title on iOS (decision of 2026-12-15): the
  grabber, the glass X and the card. The card names itself; the title stays
  the screen reader header of the sheet. iOS 26 and later: the system bar
  shows the xmark and no title text; its title view is an empty header
  element named by the title (`iosTitle` in `SheetScreen.js`). Receive
  Credential, Share Request and Scan QR keep their centred title.
- Do not: add a dim, a blur or a scale of our own behind a system sheet.
- Do not: expect the screen behind to move back. iOS 26 only dims it (seen
  on 2026-12-11, also in Apple Contacts). iOS 18 and earlier moved it back.
- The old wallet UI follows the phone's system style too (see
  [Character](#character)).
- Do: put the confirm action of a full-height sheet ("Accept", "Accept Pass")
  in the top row, at the right (Share Request: one "Continue" at the bottom
  instead, decision 2026-12-17, `confirmAtBottom` in `SheetScreen.js`), as a capsule of Liquid Glass with
  the accent tint (`SheetConfirmButton`; Max, 2026-12-15, as the confirm
  button of an iOS 26 sheet such as New Contact). The second action
  ("Decline") is the dark button at the end of the content and scrolls with
  it, so no button covers the content. A send error stays pinned at the
  bottom. A refusal keeps its buttons at the bottom ("Try again", "Close").
- Do: on iOS 26 and later, use the system navigation bar of the sheet as the
  top row of Receive Credential, Share Request and the credential view (Max,
  2026-12-15, "the most native way"; `SYSTEM_BAR` in
  `src/redesign/components/nativeSheet.js`, set up in `HomeShell.js` and
  `SheetScreen.js`). The system draws the close button and the confirm
  button as Liquid Glass bar buttons (the confirm button is the prominent
  style with the accent tint, as the confirm button of New Contact), centres
  the title, and blurs the content that scrolls behind the bar (its scroll
  edge effect, as Health and Settings). Do not draw a row, a fade or a blur
  of our own there. The system sets the label colour of the prominent button.
  While the sheet saves, the confirm button is inactive (a bar button has no
  spinner). iOS 15.1 to 18: the screen draws the row above the scroll view,
  with a straight cut.

This section is about the full-height sheets. The partial sheets (in-app
questions and choices) are system sheets too since 2026-12-11; see
[Sheet and alert](#sheet-and-alert).

#### Share Request

The proposal of 2026-12-15 (Max: "build it"), in the Figma "Share Request"
form since 2026-12-17. Code: `src/redesign/credentials/ShareRequest.js` and
`shareFields.js`.

First page, top to bottom: the requester pill (the [Sheet](#sheet-and-alert)
item row: 40 tile with the initial, the name, the lock and
a chevron; 58 high, 1 px `#FFFFFF14` line, radius 20, no fill; the whole pill
opens Requester), the heading "Request: <what>" ("Request: Proof of age" for
an ask of only plain facts with an age among them, such as the HumanPass
over-21 ask; else the name of the credential that answers, "Request: UK
passport"), with no line under it, the ID that answers (profile photo 40, the profile name, the ID that signs the
answer under it, the profile icon 32; with more than one ID, the "Share as"
choice rows), the credential as a small row (tile, name, "Issued by …"; one
match is picked by itself, several are choice rows), and one card of rows:
each field that leaves, in the Figma row form (a 32 round tile in `#899BFF`
with the lock, the label 16 / 19 / 600, the value under it, "Required" at
the right for a field the request names; an age first), then "All N fields"
for a whole credential. The personal fields of a whole credential are the
fields of the card front and the plain personal attributes (names, date of
birth, document number, nationality), at most five (`firstPageFields`). A
request for some fields lists all of them on the first page and has no "All
N fields" row. Values are plain ("Yes", "21+"); a friendly word (an ID's
name, the type's word) shows the exact value sent on a line under it. One
blue "Continue" at the bottom, on iOS too (Figma; not in the top row). No
"Decline": the X, a swipe down and Back leave, and the request stays on Home
while it can be answered (its row has a close mark).

- Do: open "All fields" and "Requester" inside the same sheet, as a page one
  level down. iOS 26 and later: a page of a native stack inside the sheet,
  with the system bar, the system back button, the slide and the edge swipe.
  Android and iOS 15.1 to 18: the content of the sheet changes in place, the
  close button becomes a back button, and Android Back returns to the first
  page before it closes the sheet. Why: Apple: close the first sheet before
  another shows; Back replaces Cancel on later steps.
- Do not: open a sheet on a sheet, or open a long list in place.
- Do: keep every value that leaves the phone one tap away before Send, on
  the first page or on "All fields". "All fields" groups the fields:
  Personal data, Document, Technical data (the long IDs and the type at the
  end).
- Do not: put "Continue" on a page one level down. The person decides on the
  first page.
- Do: show on "Requester" only what the wallet knows from the request: the
  name, the ID address, the signature check, the sign time, the network, and
  where the answer goes. Leave out a row with no data. Invent nothing.
- Do: write the heading in the wallet's words. The request data has no
  title or reason from the requester (checked on 2026-12-15).
- Do: confirm in a sheet (Figma "Send selected attributes?"): the send mark,
  the title "Send selected attributes?" ("Sign response?" when the request
  gives no response address), "Are you sure you want to send your selected
  data to:" (a whole credential: "Are you sure you want to send all N fields
  of your <credential> to:"; sign only: "… sign your selected data for:"), the
  requester pill (plain, no
  tap), and one line for what happens next that follows the response mode:
  "Valu Wallet sends it to <host>." (POST), "Then Valu Wallet opens <host> to finish."
  (redirect), "Valu Wallet only signs. Nothing is sent." (none). Blue "Send"
  ("Sign") and the dark "Cancel".
- Do: close with the result sheet (Figma "Attributes shared"): the person
  with the check badge, "Attributes shared", "N attributes have been shared
  with:", the requester pill, and "Done". A redirect: "<credential> opened in
  the browser"; no response address: "Response signed".
- Do not: add a Face ID step (not built, 2026-12-15).
- Not built: the Figma "Select Attributes" step (the pass with a check per
  field). The wallet sends what the request asks, and the first page shows
  each of those fields with its value.

Android: Receive Credential, Share Request and the credential view are
Material 3 modal bottom sheets, and Scan QR code is a full-screen page. See
[Platform: Android](#platform-android).

#### Request sheets

Decision of 2026-12-29. Every request uses the form of [Share
Request](#share-request). Code: `src/redesign/requests/`. `RequestSheet.js`
draws the sheet, `parts.js` has the parts, `registry.js` has the contract of a
type, and each type is one file in `types/`. `types/signIn.js` is the example.

The page, top to bottom:

1. The requester pill (`RequesterPill`). A valid signature (every check
   passed) is the lock alone, with no words; a screen reader says "signature
   valid". "Not signed" for a link or an invoice with no signature (no lock). A
   tap opens Requester, one level down. The name shows in full, on more lines
   when it is long, with a break at a dot: who asks is safety information.
2. "Request: <what>" (`Heading`). A line under it only when it says something
   new ("Read it before you sign.", "A password protects this link. ...").
3. The ID that answers (`IdRow`). More than one ID fits: a chevron, and a tap
   opens "Choose an ID" one level down. No row when no ID signs.
4. An amount when there is one (`Amount`), then cards. A card of rows
   (`RowsCard`, `InfoRow`) says what happens or what leaves the phone. A card
   of facts (`FactsCard`) says cost and total, where no confirm sheet follows.
   A card with no rows does not draw.
5. A sentence to read before the tap, when there is one (`Notice`).
6. One blue button at the bottom. It names the result: "Sign in", "Pay 12.50
   VRSC". It says "Continue" when a confirm sheet or another page follows.

- Do: say every fact that a person needs before the tap: who asks, which ID,
  what leaves, where it goes, the cost.
- Do: say each thing once. The pill says who asks, the heading says what. The
  network fee is on the confirm sheet when there is one, else on the page.
- Do: write short plain sentences. No category label above a heading.
- Do not: show the expiry. Only "All details" of Connect App has it. An ended
  request still stops with "Request expired".
- Do: let a sentence wrap, and the name of an ID (at its dots). Only a value
  that is one long word (an address, a hash) is one line, shortened in the
  middle; a tap shows it in full. The payee of an invoice always shows in full.
- Do: say that the ID goes along when a sign-in stands next to signed data, a
  shared credential or an address: "Your ID goes with it" in the row that says
  where the answer goes. A share shows the ID in its row ("Share as"), and no
  line on the page says it: the confirm sheet does, "… and your ID to:" (not
  when the answer is only signed).
- Do: show one request sheet at a time (`oneSheet.js`). A new link takes the
  place of the open sheet, which stays as a row on Home. A sheet that is checked,
  has a confirm sheet open, sends, shows its result, or can have no row (a link
  with a key) keeps its place; new links wait in order until it lets go. No
  request sheet opens while a small sheet of the app is on the screen: iOS would
  take both away together.
- Do: keep the end of the page above the button area, whatever its height
  (`SheetScreen.js`). iOS 26 and later: the area lies over the scroll view and is
  filled with the sheet colour; the page has its measured height as inset.
  An error line gets at most 30 % of the screen height and scrolls in it.
- Do: use the row discs by meaning. Blue `actionReceive`: a thing that happens
  or leaves (`action`). Teal `actionSell`: a key or a lock (`key`). Amber
  `discWarning` `#B56A12`: a risk (`warning`), always with a word. Grey
  `discQuiet` `#6D6B76`: a quiet fact (`quiet`). The icon in
  a disc is white and 20. Share Request keeps its `actionBuy` disc.
- Do: use the second confirm sheet (`confirm` of a type) only for payments and
  ID changes (a shared credential keeps its own): the send mark (the yellow
  shield for a risk), a question, the requester pill, the facts, one sentence,
  the blue button, the dark "Cancel".
- Do (Max, 2026-12-31): the blue button of a payment asks for Face ID or
  fingerprint, else the Valu password, never both, as the last button of [Send
  and Convert](#send-and-convert), with the same fingerprint mark. The password
  sheet takes the place of the confirm sheet; Cancel brings that one back. Other
  requests, also an ID change, do not ask.
- Do: close with the result sheet: the person with the check, what happened,
  the requester pill, "Done".
- Do: put a text field, its label and its status line in a `FieldGroup`
  (`credentials/sheetKeyboard.js`). While the keyboard is open the page ends at
  the keyboard (`fields` of `SheetScreen`): the title bar stays, the field and
  its status line show, and the button is above the keyboard. At a large text
  size the button ends the content then.
- Large text (130 % and up): the lock of the requester pill goes above the
  chevron, so the name keeps the width (with "Not signed", the chevron goes
  beside those words), and the names of the ID row go under its pictures. A
  name breaks at its dots; inside a part only when that part alone is wider
  than the line.
- Do: show the transaction of a payment, a claim or an ID change (`TxList`,
  `money/TxRows.js`, the rows of the transaction sheet): "Transaction ID" with
  the copy button, and "View in explorer". On the result sheet, and on every
  page that says that a step went through or that its result is not known.
- Do: give a long value (an address, an ID, a hash, a transaction ID) on a page
  one level down the copy button (`copy` of `FactsCard` and `InfoRow`).
- Do not: add a new part, colour or state in a type file. Add it to `parts.js`,
  so every type has it.

States. Each has one look for all types (`ProblemState`: the yellow shield 48,
a title 28, one or two sentences; the words are in `problems.js`):

| State | Title | Buttons |
| --- | --- | --- |
| Loading | spinner under the pill | none |
| Signature not valid, or missing | "Do not trust this request", the pill says "Unknown requester", "Signature not valid" in the error colour | Close |
| Expired | "Request expired" | Close |
| Not supported | "Request not supported" | Close |
| Other network | "Other network" | Close |
| Offline | "No connection" | Try again, Close |
| The check did not hold together | "Could not check this request": a new block, or a server with an error, during the check | Try again, Close |
| No fitting ID | "No ID for this request", and a card with the ID it needs | Close |
| No fitting ID, and the requester can make one | the page [New ID](#new-id-and-older-login) in the place of the problem | Request this ID |
| Sending | the spinner in the blue button; nothing closes the sheet | |
| Answer not delivered | "Answer not delivered"; it says so when a payment or an ID change went through | Try again, Close |
| Result not known | "Result not known" after a transaction with no reply from the network | Close |
| Not finished | "Payment not confirmed", "Claim not finished": the same, but the signed transaction is kept. Try again looks for it and sends that same one, never a second | Try again, Close |
| Nothing can pay | "Balance too low", "No funds for this invoice", "No funds for the network fee": what the invoice asks and what you have | Try again, Close |
| Nothing to claim | "Nothing on this link", "Not ready yet", "Too little to claim", "Claim not confirmed yet" (Try again); "Already claimed": by somebody, or by this profile, with its transaction | Close |
| Answered before | "Already answered", with the transactions that went out for it | Close |
| The answer of an earlier sheet is still on its way | "Still sending" | Try again, Close |

Pay an invoice (`types/pay.js`, `pay/`). The page: the amount (`Amount`), "Paid
to" and "Pay with VRSC" in one card. No fee on the page: the confirm sheet has
it. A card of facts shows only for a conversion ("You pay", "They get") and for
a payment tag. "Pay with" has a chevron only when more than one thing can pay; the page
one level down lists only what can pay, the asked currency first.

- Do: prepare the payment while the page shows, so the fee on the confirm sheet
  is the real one.
  "Continue" waits for it with a spinner.
- Do: with another currency, say on the page what leaves ("You pay") and what
  they get ("About 12.50 VRSC"). The confirm sheet says what they get, through
  what, the conversion fee, how much less the invoice accepts, the network fee
  and "Most it can cost". A payment to another network says there where it is
  paid from and sent on to.
- Do: an open amount or an open recipient is a text field (`fields.js`) in the
  place of the amount, with its label above it.
- Do: say that everybody can see the tag of a tagged payment.
- Do: go back to this page when the fee or the price changed after the review,
  with "The price changed. Check the payment again." above the button.
- Do: say "You paid this request before" for an invoice that can be paid again
  (no end and no number of its own).
- A burn says "Burn", never "Pay", and "Nobody receives it". Its confirm sheet
  has the yellow shield.

Claim funds (`types/claimFunds.js`, `claim/`). The page: "You receive" with the
amount after the fee, "To your profile", then the balance on the link and the
fee. More currencies and a VerusID are rows of the same card. Funds that land on
the claimed VerusID say so ("On gift@, which becomes yours"). Another person who
can take the VerusID back is an amber row with "Not you" and a sentence. One tap,
no confirm sheet: the money only moves to the user. A key with a password asks
for it on the same page ("Open the link"), typed or scanned.

More than one step in a request: the title "Request", "Request: 2 steps",
one numbered row
per step, and "Sign in and continue". A step that its row says in full
(`inline`) has no page of its own. The others follow, one page each, in the
order of the request. The reply goes out once, after the last step, signed by the
ID of the first answer. The result says what each step did, in the words of its
type ("You signed in as alice@. You paid 5 VRSC to shop@. It arrives in 1 to 5
minutes."; `doneLine`), with the transactions. A step that was left out comes first
and gives the title: "Done, without a backup" (`leftOut`). Never only "done".

Change an ID (`types/changeId.js`, `requests/changeId/`; mock-ups `update`,
`update-confirm`):

- The page has one row per change: a label, "Now: ..." and "New: ...". A change
  that can cost the user the ID or the money has the amber disc and the word
  "High risk". Every row opens a page with the full values. Content rows say
  what the request asks: "1 entry added", "remove all, add 1 entry", "remove
  entries that match". A request with a readable credential or private upload
  is never kept: no Home row.
- A change the app has no words for is "Other change", always high risk, with
  its raw value on its page. Nothing that changes is left out.
- Under the changes: only when more than one address can pay, the row "Pay the
  fee from" with a chevron and the name; then Keys "Not changed" and where the
  answer goes. The confirm sheet says the network fee and "Paid from <name>".
- The confirm sheet. One high-risk change: its question, one or two sentences
  that say what can happen, now and new. Two or more: "Make 2 high-risk
  changes?", and a row for each with the new value, the old value and what can
  happen. None: "Change your ID?" with the list and the fee, and the send mark.
- States of its own, in the shared look: "Balance too low", "Not controlled by
  this profile", "More signatures needed", "Another ID must approve", "ID
  locked", "ID revoked", "A change is on its way" (an earlier change waits for
  its block), "The fee could not be paid", "Your ID changed" and "Look at this again" (Try again shows the
  changes as they are now), "Change not accepted". Each says that nothing was
  sent when that is so.
- The result says "Change sent", not "changed": the network confirms it later.

#### Connect App and Connected apps

Decision of 2026-12-29 (mock-ups `connect`, `apps`). Code:
`requests/types/connectApp.js`, `requests/connectAppPages.js`, `requests/connectAppFlow.js` (the
state), `requests/connectRows.js` (Home), `accounts/ConnectedApps.js`. The engine
is `src/utils/appAuthorization/`.

- One page, one button, no second confirm. The fee is on the page before the
  tap. A higher fee at the tap sends nothing: the row shows the new fee, a line
  above the button says so, and the person taps again.
- The rows, in this order: who sends requests and for which app, "Stays
  connected", the encrypted channel, shared storage, recovery, the gift, the
  network fee, "All details" ("Phone, network and keys"; that page also has the
  expiry). A row shows only when it applies. A spending key
  for the app has the amber disc and "High risk".
- The names are the ID names on the chain, never a name from the request.
- An ID that cannot connect (revoked, another private address, or this profile does not hold all its keys)
  is in the list with the reason, and cannot be picked (`Choice`, `disabled`). An ID that only lacks
  the private address can be picked: see [Private address](#private-address).
- What stops the connection (the fee, the storage, the gift) is a notice under the
  ID, above the rows, with Try again.
- More detail is one level down: the IDs to choose, shared storage and its
  roles, the channel, the gift, all details.

| State | What shows |
| --- | --- |
| Fee looked up | "Checking the fee" in the fee row, the button is off |
| Fee not affordable | "Balance too low" in the fee row, a notice that says how much and where to send it, Try again |
| Another ID or keys needed | the shared problem page: "Another ID needed", "No ID to connect", "Needs a profile with 24 words"; the row stays on Home |
| No private address | the page with a notice that says so, "Add private address" ([Private address](#private-address)) |
| Connected phone | "Request: Sign in", the fee row says "None", "Sign in" |
| On its way | the result sheet "Connection sent" (send mark): Done, Check now |
| Approved, app not told | the result sheet "Connected": Send answer (Copy answer without an address), Later |
| App told | the result sheet "App connected": Done, Send answer again |
| Cancelled | the shared problem page "Request cancelled" |

Home: an open connect request is a row like every request. Its close mark cancels
it for good, so it asks first: "Cancel this connection request?", "Cancel
request". A connection that is there already stays, and the sheet says so.
While it waits for a block it has no close mark. When the app was not told yet, it
asks "Close this request?" and says that the app stays connected. A request that expired before a payment leaves by
itself.

A sign-in from a phone of a connected app names both: the app in a row
"Connected app", the phone in the pill.

Connected apps is a page from Profile, under Security. One card of apps (tile 40,
name, "2 phones"; "No connected apps" only after every read worked, else "Your apps
could not be read"), then the page of one app: a card of facts per phone with
"Disconnect" under it, then its shared storage. Each action opens one sheet: the
question, the fee (a spinner until it is known), the blue button; then the result
with the transaction ID and "View in explorer" (`TxList`), also in the list while it is on its way. A phone that is on its way out stays in the list with
"Disconnect sent" until the chain shows it gone.

Home and Activity: the open requests stand by their time, the newest first,
whatever their type. An open request is a row with the tag "Request" until it is
answered, dismissed or expired. An answered one is an Activity row ("You signed
in as alice@"). A link that holds a key that spends has no row and is never
stored.

Words, the same in every type: the user's "ID" ("VerusID" the first time on a
page), the "requester" by name, the "answer" that goes out. "Sent to <host>".
"The content is encrypted. Your ID is not." "Finish on <host>".
"This request gives no address for the answer, so nothing was sent."
"Valu Wallet", not "the wallet". A private address is "a private address".

Which steps go together: the rule of the Verus library decides what a request
may hold. A combination that no sheet does as a whole is "Request not
supported". A credential to receive next to another step goes to the old
screens, never with a key that spends in the same link.

Share a credential next to other steps (`types/shareCredential.js`, `share/`):
the page of [Share Request](#share-request) with its credential, its fields, "All
fields" and its confirm sheet, drawn from the same parts
(`credentials/shareParts.js`). The sheet offers only the IDs that hold a
credential for the request. Before the last step the confirm sheet says "It goes
out after the last step of this request." and its button "Continue". A request
that asks only for a credential keeps the built sheet.

A sign-in from a connected app (with `APP_AUTHORIZATION_ENABLED`): the row
"Connected app", and "The answer also names the storage IDs that you share with
<app>" when the app asks for them. That answer is encrypted.

Sign data (`types/signData.js`, title "Sign"): one row per item ("Statement",
"Message", "Text", "JSON data", "File", "Unreadable data") with the start of
its text. A tap opens the whole item (`ExactText`), its other signed parts, the
size, the SHA-256 and the bytes. An item that can mislead is amber with "Check
first": data the wallet cannot show, hidden characters, large empty places, more
than 1,500 characters, an empty text. The blue button opens these one by one
("Check unreadable data"), then each item that its row does not say in full
("Read JSON data"). "I checked this item" or "I read this item" is at the end of
the page. After the last one the button says "Sign 4 items". Another ID starts
the approvals again. A hidden character (a direction mark, a zero-width space, a
control character) shows as a mark in the warning colour, "[U+202E]", and is
never drawn. The joiner, the style mark and the tag letters of a well-formed
emoji are part of the picture: "I agree ❤️" is a plain text.

Read data (`types/readData.js`, title "Read"): data for the user that asks for
no signature and is no credential offer. The rows and the page of an item are
those of sign data (`itemPage.js`), with no "Check first". A second card says
"Only to read" / "This data asks for no signature and no answer", and who
signed the data itself. "Done" closes the sheet: no result sheet, no Home row
any more. Next to steps with an answer the card also says where that answer
goes, and as the last step the button is "Send answer".

Encryption address (`types/encryptionAddress.js`, title "Share Address"): what
the app gets, one row each: "Address for this app only", "Viewing key" (amber),
"Spending key" (amber, "High risk"), then where it goes. The spending key opens
first: "Check the spending key", "Allow the spending key", then "Share address
and spending key". "Details" has the app, the key numbers and who can open the
answer. A profile with no private seed gets the page "No private address" with
"Add private address" ([Private address](#private-address)); one whose private key is not loaded yet
"Private key not ready".

Card backup (`types/backup.js`, title "Backup"): the profile, "Locked with your
password", "Card data is replaced", "Stays with you", and "Write to card". The
tap opens one small sheet at a time (`CardBackupSheets.js`): "Lock the backup"
(the wallet password, or one of its own), on Android "Hold the card" (iOS has
the system sheet), then "Backup written" with "Check the card" and "Skip the
check". A write that stopped half way goes to that check too, as "Card not
checked"; it counts as a backup only when the card holds it. A card that cannot
be written leaves its reason in words above the blue button. A profile with a second, private seed gets the page "The card cannot
hold this profile". The result says "Backup written and checked" or "Backup
written, not checked".

##### Private address

Decision of 2026-12-30. Code: `src/redesign/privateAddress/` (`step.js` the work, `keys.js` the seed,
`store.js` the update on its way, `usePrivateStep.js` the state and the confirm sheet,
`PrivateAddressScreen.js` the page).

One step for two gaps: the profile has no private address (free, at once), and the ID has none on
the network (one ID update with the network fee, about one minute). Connect App, Change ID with
credentials, Share Address and Claim Funds offer it where they would stop; after it the same
request goes on by itself.

| State | What shows |
| --- | --- |
| Missing | a notice that names the ID and says why it needs one; the blue button "Add private address" |
| Confirm | the sheet "Add a private address?" (send mark, no requester pill): "Made from: Your recovery phrase" only when the profile gets one, "Network fee" only when the ID does; "Add private address", "Cancel" |
| On its way | "This takes about 1 minute. You can close this: the request waits on Home.", the transaction ID with "View in explorer", the button spins |
| Added | the notice "Private address added." over the normal page |
| Balance too low | the cost, "Try again", a card "Your address" with the copy button; the blue button is off |
| 12 words, or a private key | "Needs a profile with 24 words"; no button that fails later |
| Another private address on the ID | said in words, never replaced |

On a narrow screen with large text (320 dp at 200 %) both buttons say "Add address", because the long label is cut off.

- A request that holds a secret has no Home row. Its waiting text says "Keep this open" and not
  "the request waits on Home".
- Profile, "Private address" (after Connected apps): "Added", "Not added", "On its way", "Another on an
  ID", and no value while it is not known. The page lists the IDs with their state. Only an ID that a
  tap can help has a chevron. A revoked ID without an address says "Revoked".
- Words: "private address" and "recovery phrase". Never "Z seed" or "zs1" in user text.

##### New ID and older login

Decision of 2026-12-29 (mock-up `newid`). Code: `requests/newId/`,
`requests/olderLogin/`, `types/newId.js`, `types/olderLogin.js`.

- New ID: the page of the sign-in ("Request: Sign in", "This profile has no
  VerusID. <Requester> can make one for you."), then "Choose a name" with the
  name field (`NameField`), one card (the clock "Ready in about 5 minutes" /
  "Home shows when you can sign in"; the pencil "The name, an address and a
  signature" / "Sent to <host>") and the blue "Request this ID".
- `NameField`: a text field on the sheet (56 high, radius 20, the 3:1 edge,
  blue when focused, red with an error). The rest of the ID (".club@") stands
  behind the name in `textSecondary`; a long one, or large text, goes on its
  own line. Under the field one line: "Everyone can see this name. You cannot
  change it later.", "Checking…", "This name is free." in `success` with the
  check mark, "This name is taken. Try another one." in `error` with the
  warning mark. Never colour alone.
- A fixed name of the request is a fact ("Your new ID"), not a field.
- With an ID that fits, the sign-in page stays first. "Choose an ID" has the
  extra choice "Request a new ID".
- Do not: say who pays. The request format has no word on it.
- After the order: the result sheet "Your ID is on its way", then a Home row in
  the form of the [Valu ID row](#valu-id-row), under the card of the slot and
  above the requests: "Making your ID", "Your ID is taking longer" (after 10
  minutes), "Your ID is ready" / "Sign in to <requester> as <ID>" (a tap opens
  the sign-in), "Your ID was not made" ("Try again" while the request is open).
  With no clear answer after an hour: "Your ID is not there" (no second order). An ID
  that somebody else can sign with too: "Your ID is not only yours" (not linked).
  A ready or failed row has a close mark; one on its way gets it after a day.
- Do not: use the words "Valu ID" for these. That is Valu's own free ID, with
  its own row and its own record.
- Older login (LoginConsentRequest): the sign-in page. Extra
  parts, each only when the request has it: the credential it brings (a row
  with "Saved in this profile" and the issuer; a tap shows its fields), a text to
  agree to ("By signing in you agree to this: …"), the new ID page. A request
  that only brings a credential is "Request: New credential" with "Save
  credential" and no ID row.
### Send and Convert

Decision of 2026-12-31 (Max, idea B). Code: `src/redesign/transfer/`; the
money rules are in its `engine/`, and the pages never repeat them.

- Frame (`TransferPage.js`): iOS a full-height system sheet with a native
  stack inside it (iOS 26: the system bar, its Liquid Glass buttons and the
  switch in the place of the title). Android a full-screen page: the title
  "Transfer" at the left, Material 3 segmented buttons under it.
- Send: Recipient, Amount, Review. Convert: one page (You pay, You receive,
  To), then Review. Continue is the primary button of a screen (white; blue
  in the light set). Only the last button is blue in the dark set, with the
  fingerprint mark when the profile uses biometrics. Burn is red.
- Keypad (`Keypad.js`): the app's own keys, 48 high, 6 apart, radius 10, with a
  decimal key, on a tray of radius 24. The system keyboard stays closed; a
  paste works. An amount is one line and its size follows its length.
- Short Android phone (under 680, 360 x 640): the keys stay pinned, 40 high and 4 apart; the amount is 48 (Convert
  28), the paddings are smaller and an error has its short text. The order stays. You pay and You receive show
  together.
- Large text (130 % and up) or a very short window (Android under 580, iPhone under 640): the keys are in the
  content, right under the amount and its short error, and the button stays pinned. With the keyboard open Recipient
  leaves out the switch, and Continue follows the field.
- A sheet with fields stays above the keyboard. Without room for its title and buttons they scroll with the fields.
- MAX and the checks count only what can be spent now. Coins that an unconfirmed transaction holds do not count, and a
  line says why.
- Review (`Review.js`): one card with what leaves and what arrives, joined by an
  arrow, then one row for each fact. It shows only the frozen review that is
  signed. When a value changes, the new one shows with a line that says so, and
  the button must be pressed again.
- An estimate has "≈" (screen readers hear "about") and is never called a
  minimum. Slippage: yellow from 1 %, red from 5 %, always with its number.
- While a send runs: no X, no Back, no drag; after 20 s a line says that it still
  runs. "Status unknown" has no second try, only "Open history". It also shows when
  a lock takes a payment away from its page on the way to the network.
- The same payment after an unknown result asks "Send again?" first (the same pair of coins: "Convert again?"), also after the app was closed or killed, until the
  history shows the first one in a block (`engine/unclear.js`).
- History of a coin (`money/conversionRows.js`): the title is "Conversion", the line under it "To DAI", or
  "To DAI for Bob" when somebody else gets it; a transfer is "Sent", "To Ethereum for Bob". The line has the style of
  the time, wraps and is never cut; a screen reader says both as one sentence. Never "Sent to" the user's own address.
  On the page of a coin that paid only the network fee: "Network fee", "Conversion of DAI to VRSC". Its sheet is the
  one that shows after Confirm; there "Conversion fee, part of the amount" is no extra cost. Status: "Pending" until the chain has paid the coins, then "Confirmed". "In a block" (as Pending
  in colour) when nobody can say whether they arrived, always so on another network. Without the details: "Conversion or
  transfer".
- "Nothing was sent" only when that is true. An approval of a token that went out
  without the coins has its own text: it cost a fee, the coins were not sent.
- A switch to money keeps the exact coin amount until the user edits the field. When the price is gone the
  money stays and Continue waits; the button under it goes back to the coin.
- What a change keeps and clears is one rule, at the top of `form.js`. A page never changes the coin that it
  shows by itself.
- To another network the total is pinned above the last button, 20 / 24 (short screen or large text: the last
  row). Messages of the last press are in the page, above the button, and scroll.
- A fee that can become higher shows both: "about X", "at most Y". The higher one is signed.
- Choices are small sheets (`PartSheet.js`): a title, a card of rows, the chosen
  row with the soft accent fill, the full outline and a check. A second step has a Back button before its title.
- Do: say each thing once. Do not: put a label above a heading.
- Do not: put an address or an amount in a route parameter or a log
  (`openTransfer.js`).

### Card (welcome card)

Not on Home since 2026-12-17 (Max: no "Welcome to Valu Wallet" card). The values
below stay as the reference of the Paper artboard; the backup card on Home
("Your funds have no backup") keeps this form.

- Anatomy: 48 px icon, title, body, primary button.
- Size: width 361, padding 24, gap 48 between content and button, gap 16
  between icon and text and between title and body.
- Tokens: fill `--color-surface-card` (`#1F1F1F`), border 1 px
  `--color-border`, radius `--radius-lg`; title 28 / 34 / 600; body
  14 / 18 / 400 white; button width 313.
- Seen on: 11 Home, top 144.
- Do: use a card only for a message that the user can dismiss.

### Action card

- Anatomy: icon disc at the top, title and description at the bottom
  (`justify-content: space-between`).
- Size: 173 × 154, padding 16, title-to-description gap 8. Grid: two columns,
  gap 16, width 362.
- Tokens: fill `--color-fill-subtle` (`#00000052`), border 1 px
  `--color-border`, radius `--radius-lg`; disc 32 × 32 in the category colour;
  title `--text-label` 16 / 19 / 600 white; description `--text-caption`
  12 / 15 / 400 white.
- Seen on: Crypto and Money (Receive, Transfer, Buy, Sell).
- Do: give each action its own category colour.
- Do not: let the description run past three lines. The Receive description
  is cut with an ellipsis ("use…") in the design.

### List row (activity row)

- Anatomy: 40 × 40 avatar, gap 12, a text block: title on line 1, meta text
  and time on line 2 (`justify-content: space-between`).
- Size: width 361, height 72. Padding: top 16, left 16, right 24; the bottom
  16 comes from the avatar margin and the text block padding.
- Tokens: fill `--color-fill-subtle` (`#00000052`), radius `--radius-lg`, no
  border; title 16 / 19 / 600 white; meta and time 12 / 15 / 400 `#EBEBEB`.
- Section header above the list: 24 px icon, gap 8, label 16 / 19 / 600 white
  ("Activity" at top 510, row at top 542, so 8 px below the header).
- Seen on: 11 Home. Only one row exists. Row-to-row spacing is not defined.

### Identity check row and pass cards

- One identity check per app, none without a Valu ID (Max, 2026-12-19,
  Rules 1 and 2 of `src/redesign/state/oneIdPerApp.js`, per network): a
  profile with no Valu ID shows no row that starts or goes on with a check;
  a profile shows no "Verify your identity" while another profile on the
  phone has a check. Status rows of a check it has stay. The Identity check
  screen (opened from the Profile tab for such a status) follows the same
  rules: when the server then says "not finished" or "check again", it shows
  that status with "Done", no "Try again". "Verify now pressed" is stored
  only when the check starts or Valu has one (an offline press stores
  nothing).

- Home row: the [List row](#list-row-activity-row) form in its own card (fill
  `--color-fill-subtle`, radius 24) in the Home card slot, one thing at a
  time (the backup card first). 40 px tile (`#3D3D3D`, radius 12) with the
  pass-card fan, title 16 / 19 / 600, one status line 13 / 16, chevron. The
  chevron, the spinner and the close mark share one trailing slot, centred
  in the card (decision 2026-12-16). The
  title and the status line wrap; they are never cut off (a 360 dp phone,
  larger text). One
  screen reader element: title and status line, hint "Opens details".
  (`src/redesign/home/IdentityRow.js`, texts in
  `src/redesign/credentials/identityRow.js`.)
- Open requests (decision 2026-12-17; `src/redesign/credentials/HomeRequests.js`):
  the rows of one card in the same form, under the Valu ID and identity
  rows (12 under a row above, else 33 under the header). A row: the issuer
  tile (40), the name (an offer: "HumanPass"; a share request: the
  requester), one line with the issuer and the time ("ValuAttestation@ · 2
  min ago"; a share request: what it asks), the tag after the title ("Pass",
  "Credential" in `--color-highlight`, "Request" in the Android active blue;
  under the title at large text), and the close mark in the trailing slot.
  No buttons. A tap on the row opens the sheet (hint "Opens details"); the
  close mark ("Dismiss, <name>", 48 touch area, Android round ripple)
  dismisses the request. One screen reader element per row: the name, the
  kind with the issuer, and the time. Several requests: one card, the 1 px
  Activity line (`--color-border-subtle`) between the rows, under the text.
- HumanPass ready row (decision 2026-12-18): once Home has stored the
  HumanPass by itself, the slot of the identity row (the backup card first)
  shows "Your HumanPass is ready" / "It is in Credentials." in the form of
  the [Valu ID ready row](#valu-id-row): the fan tile with the solid
  HumanPass and the check badge, the close mark, the shine one time. Shown
  one time (stored as seen per profile when Home first shows it; it stays
  for the rest of that Home visit; the close mark removes it at once). A
  tap opens the pass in the credential view (as its Activity row), hint
  "Opens your HumanPass", and counts as shown. Not for a pass accepted in
  the Receive sheet. Until the pass is stored the row "Identity verified" /
  "We are making your HumanPass." stays.
- Sheet: not started, not finished and try again open the tall
  ["Get your HumanPass" sheet](#valu-id-sheet) (2026-12-18); the small
  sheet below stays for the other states and for the debug preview.
  The [Sheet](#sheet-and-alert) with the fan (150 wide) in place of
  the 48 icon, title, text, then Verify now / Continue (blue, the sheet
  exception) with "Not now" (the dark button), or one blue "Try again", or no button (the app reads the
  status by itself). S5 (rejected for good) has one quiet "Hide"
  [Text button](#text-button) and no filled button: it hides the row for
  that profile for good (stored per profile; it goes with the profile's
  identity memory when the profile is removed or its name is used again).
- While the check starts (Verify now pressed, until the Sumsub screens
  close) the row does not open its sheet: the small system spinner takes
  the place of the chevron, and screen readers hear the row as busy (it
  stays focusable). The Sumsub screens open only once the sheet is gone, on
  both platforms, and no other Home sheet opens meanwhile.
- Verify now on S0 reads the status from Valu first: a check started in the
  old UI or before this build shows its state, and the Sumsub screens do
  not open.
- Pass-card fan (`src/redesign/credentials/PassFan.js`): three outline
  cards (viewBox 150 × 112, each 118.4 × 74, radius 5.4; back cards at
  −9° and 8°), stroke `#51A4FD` → `#21CBFF` → `#45FC7E` (1.8 px, the
  HumanPass 2.4 px). Until the pass is ready the HumanPass is dashed (S0 to
  S6 and S9); it is solid from S7 on. The same rule in every size: the row
  tile and the sheet of a state show the same pass. Badge:
  S1 arrow, S2/S3/S6 clock, S4/S5/S9 "!", S7 check; decorative only.
  Sizes: row tile 36, sheet 150, onboarding intro 300 (less on a narrow
  phone).
- S9 (the status read failed): row title "Status not available", status
  line "We could not read the status.", sheet text "Check your connection
  and try again." with one blue "Try again".
- Offline: one sheet for every way the check finds the phone offline (the
  Valu read before Verify now, the Sumsub launch): "No internet
  connection", "Check your connection and try again.", one "Try again".
- Intro motion ("Fan out", `credentials/passFanMotion.js`): the three cards
  start as one stack on the HumanPass (back cards at its place, not turned)
  and open into the fan with a spring (damping 15, stiffness 190, mass 1;
  delays 0 / 80 / 120 ms), once, after the screen's transition in has ended
  (before that the screen is still fading in). The stack shows from the
  first frame; the screen's content fade is its fade in. Reduce Motion /
  Remove animations: the fan from the first frame, no motion.

### Credentials tab and credential view

Decision of 2026-12-15. Screen `src/redesign/credentials/CredentialsTab.js`,
sections in `credentials/credentialSections.js`, sheet
`credentials/CredentialDetail.js`.

- Order: "My Passes" first, then "My Credentials" (titles 20 / 24 / 600).
- My Passes is a stack of the cards (`CredentialCard`): every card but the
  front one shows only its header strip, 16 under the card before it; the
  newest card is the open front card.
- My Credentials is one list of rows (Max's mockup, 2026-12-15), in the
  [List row](#list-row-activity-row) form of the Expired row (one card, fill
  `--color-fill-subtle`, radius 24, a line between rows), oldest first as
  the stack stood. A row: the card colour chip (the card's own gradient,
  46 × 30, radius 7, 1 px `#FFFFFF24` edge; decorative), the name (16 / 19
  / 600, one line, wraps at large text), "Expires Mar 2027" or "Expired Mar
  2026" (13 / 16 `#EBEBEB`; "Expired" alone when the date does not read; no
  line without an expiry date), a pill when the card has a mark, a chevron.
  The pill says the card's own word: NOT VERIFIED before EXPIRED (13 / 16 /
  600 white, 1 px `--color-border-field` outline, full radius); from 130 %
  system text it goes under the name. Screen readers hear one button: the
  name, the expiry line, "not verified" when so; hint "Opens the card".
- Empty (no pass, no credential): the Home hexagon pattern
  (`HEX_BACKGROUND`) behind the top of the screen and the status bar, faded
  into the surface over its lower half; in the middle of the upper half a
  48 credential-card outline icon (decorative), "No credentials yet" (20 /
  24 / 600, a header) and "Credentials and passes you accept appear here."
  (14 / 18 `#EBEBEB`), centred. No button and no Scan link (Scan is on
  Home). Loading and the read error stay as they were.
- Expired passes: not in the stack. One row at the end of the Passes
  section in the [List row](#list-row-activity-row) form (one card, fill
  `--color-fill-subtle`, radius 24): a decorative clock, "Expired", the
  count, a chevron that points down when the row is open. A tap expands it
  in place (no motion) and lists the expired passes, newest expiry first:
  in the credential row form (the chip, the name, "Expired Mar 2026"; no
  EXPIRED pill, the group says it; NOT VERIFIED stays); a tap opens that pass.
  Screen readers hear "Expired passes, N" as a button with its expanded
  state. When every pass has expired the section shows only this row.
- Expired credentials keep their row, with the EXPIRED pill (NOT VERIFIED
  when the card is also not verified; the line still says "Expired").
- Press: the pass cards keep their own press look (see
  [Press feedback](#press-feedback-material-ripple)); the rows (credentials,
  Expired) have the ripple on Android and a darker fill while pressed on iOS.
- A tap on a card or a row opens that one card in the credential sheet
  ([Full-height system sheet (iOS)](#full-height-system-sheet-ios); Android
  [Sheet](#sheet-material-3-modal-bottom-sheet)). One card per sheet: no
  pager, no dots, no peek, no sideways swipe.
- Open pass (`CredentialCard` variant `pass`): the card header, the QR on a
  white tile (75 % of the card width, at most 320, radius 14; 4 modules of
  white around the symbol, the QR quiet zone), the pass number under it
  when the pass has one, then every other field in two columns (one column
  from 130 % system text, `useStacked`). Expired: the QR tile at 28 %,
  "Expired" under it, and the EXPIRED mark on the card. A pass that expires
  while the tab or its sheet is open changes at its expiry time
  (`credentials/useExpiryClock.js`). Not verified: no QR, a line says so. A
  value too long for a QR code: a line says the code cannot be shown. The
  QR payload is PROVISIONAL (Monkins has not chosen between a fixed number
  and a fresh signed code): `passQrPayload` in
  `credentials/credentialFormat.js`, the one place to change it. Today: the
  membership, railcard or student number leaf, else the attestation id;
  never any other field with "number" in its label (a passport or bank
  number). No screen brightness change yet.
- Open credential: the full card (every field), as before.
- Under the card: Issuer, Issued, Expires (Expired), Type.
- Sheet top: iOS the system grabber and the glass X only, no title; the
  title ("Pass" or "Credential") stays as the screen reader header in its
  place. Android: the handle, the X at 20 dp and the title next to it.
  One close control per sheet.

### Valu ID row

- Home (direction A of `valuid-status.html`, Max 2026-12-15): while the
  free Valu ID is made, the Valu ID row sits above the identity check row,
  in the same form (the [Identity check row](#identity-check-row-and-pass-cards):
  own card, 40 tile, title, one status line, chevron, one screen reader
  element, hint "Opens details"); the identity row then sits 12 under it.
  The tile is the hexagon of Welcome to Valu Wallet with the blue-to-green
  outline, dashed until the ID is ready, with a small decorative mark
  (`src/redesign/credentials/ValuIdHex.js`; texts in
  `src/redesign/credentials/valuIdRow.js`).
- States: Registering ("Making your Valu ID" / "Usually about 5
  minutes."), Taking longer after 10 minutes or when Valu has no job for
  it ("Your Valu ID is taking longer" / "No action needed."), Ready ("Your
  Valu ID is ready" / the ID; the row goes once its sheet was opened; one
  white "Done"), Not made ("Your Valu ID was not made" / "Something went
  wrong."; one white "Choose another Valu ID", which opens Create your
  Valu ID in retry mode; also for a claim refused for another reason than
  the name), Name not available ("Choose a new Valu ID name" / "Your
  first choice is not available."; the same button). Registering and
  Taking longer have no button. While the identity check starts, the row
  is busy as the identity row.
- Sheet: the [Sheet](#sheet-and-alert) with the hexagon (96 wide) as its
  picture, the title, the text with the start time, and the ID.
- Skipped (onboarding v2, 2026-12-16; line and tap of 2026-12-18): after
  Skip on Create a Valu@ address, the row "Create your Valu ID" / "Free.
  No more passwords." (dashed hexagon, no mark) opens the
  [Valu ID sheet](#valu-id-sheet) until the profile has an ID.
- Registering and Taking longer open the [Valu ID sheet](#valu-id-sheet)
  too (2026-12-18); Ready, Not made and Name not available keep the small
  sheet above.
- Ready moment (2026-12-18): the first time Home shows a ready row (the
  moment it is stored as seen), one band of light crosses the card from
  left to right (about 900 ms), a thin blue-to-green edge shows around the
  card for a moment, and the hexagon changes to its ready look (solid,
  check). Never twice for one ID; no shine and no change motion with
  Reduce Motion. No confetti, no size change, no sound
  (`src/redesign/home/IdentityRow.js` `shine`, `ValuIdHex` `reveal`).
- Restored or recovered profile (Max, 2026-12-18, direction B of the
  handoff "Getting the Valu ID back after a restore"): the app looks for the
  profile's free Valu IDs on the chain (`src/redesign/state/valuIdSearch.js`)
  and the same row slot answers: "Looking for your Valu ID" / "This takes a
  few seconds." (busy, magnifier mark, no tap); "Looking for your Valu ID" /
  "Waiting for a connection." (sheet "No connection", "We look for your Valu
  ID again when you are online.", "Try again"); "Valu ID found" / the ID
  (the Ready row and sheet with this title, Activity "Valu ID found");
  "Choose your Valu ID" / "We found N. A profile uses one." (solid hexagon;
  the pick list sheet: "We found N for this profile. A profile uses one. The
  others stay yours.", one row per ID newest first with "Newest" on the
  first, the selected row with the soft fill, the full blue outline and a
  filled radio mark, never a bar on the left edge; blue "Use this ID" and
  "Not now"); none found: the Skip row, only when the Valu server also says
  the wallet has no ID and no request. "Your profile is ready" shows "Your
  Valu ID" and the ID when the search already found exactly one.
- The server's answer (product owner, 2026-12-18: no second free Valu ID).
  The same search asks the Valu server for the wallet's account (the
  claim's status read: being made, has one, none, no answer). The chain
  decides "found"; else: being made: the Registering row without the name
  ("Making your Valu ID" / "It usually takes about 5 minutes."); has one
  but the chain shows none or does not answer: the same Registering row for
  the first 15 minutes after the profile was restored on this phone
  (welcome record time; without one, the first search of the app run), then
  the Taking longer row without the name ("Your Valu ID is taking longer" /
  "No action needed."); any other answer with no answer from the chain or
  the server: "Waiting for a connection." with "Try again". A tap on either
  server row opens the tall [Valu ID sheet](#valu-id-sheet) like the rows of
  a claim made on this phone: its bottom part is the status of that answer
  ("Making your Valu ID" / "Usually about 5 minutes. You can close the
  app.", or "Taking longer than usual" / "We keep trying. You can close the
  app.") with the moving bar, no name and no button. No Create row in any of
  these; the quiet search goes on, and the row stays while it runs. Once the
  chain has the ID: "Valu ID found".
- "Create your Valu ID" of a restored or recovered profile (search "none"):
  the press searches once more first (`searchBeforeOffer`; the row shows
  "Looking for your Valu ID", busy, no tap, at most about 8 seconds). An ID
  found then shows (its row or the pick list) and nothing opens; else the
  tall Valu ID sheet opens. A new user's offer row has no search and opens
  the sheet at once. Continue on the Valu ID step (also from this sheet and
  from "First, create your Valu ID") starts no claim when the search found
  an ID meanwhile (`idFoundBeforeClaim`): back to Home, no "Making your Valu
  ID" page.
- One free Valu ID per app (Max, 2026-12-19, Rule 3 of
  `src/redesign/state/oneIdPerApp.js`): the offer row "Create your Valu ID"
  and the offer of the Valu ID sheet show only while no profile on this
  phone, on the same network, has a Valu ID or one being made. A profile
  made with Add profile gets the offer row too. Rows of the profile's own
  ID are never hidden. From Continue on "Choose your Valu ID" the row is
  "Making your Valu ID" with the chosen ID at once (the claim's start, before
  its record is stored). The small sheet of a refused or failed claim (and
  the tall sheet when it turns so) has no "Choose another Valu ID" while
  another profile on the same network has a Valu ID; its status stays. An
  open tall sheet with the offer closes when a new answer replaces it (a
  slow re-check that ends with several IDs or no answer, or Rule 3): Home
  then shows that answer's row.
- Not built yet: the slow dash motion of the mockup; the count inside the
  hexagon of "Choose your Valu ID".

### Valu ID sheet

Decision of 2026-12-18 (Max). Screen `src/redesign/home/ValuIdSheet.js`,
art `src/redesign/home/ValuIdSlideArt.js`, texts in
`src/redesign/credentials/valuIdRow.js`. The one tall sheet with a pager
and dots; no other sheet gets them.

- Form: the full-height system sheet of the credential view
  (`RedesignValuIdSheet` in `HomeShell.js`, `SheetScreen` with `fill`): iOS
  the system grabber and the X (iOS 26: in the system bar), Android the
  handle and the X. No visible title on either platform; "Valu ID" is the
  screen reader header.
- Slides (sideways swipe, paging): art (box 354 × 400, the hexagon of
  "Gradient line art" with "18+" and a green check, an open padlock, or a
  coin with an arrow), title Inter 600 28 / 36 centred, one line Inter 400
  16 / 22 secondary, centred, 300 wide at most. Each slide is one screen
  reader element ("title, line"); the art is hidden.
- Dots: 8, gap 10, active `#FFFFFF`, others `#FFFFFF57` (3:1 for graphics); they follow the
  swipe. One control (48 dp / 44 pt high): a tap on a dot opens its page
  (the button for the swipe); screen readers hear "Page, N of 3",
  adjustable.
- Bottom part (does not move with the swipe): offer: one filled white
  button "Create your free Valu ID"; being made: "Making your Valu ID"
  (600 14 / 18) and "Usually about 5 minutes. You can close the app."
  (400 13 / 16, secondary), then the moving bar; taking longer: "Taking
  longer than usual" / "We keep trying. You can close the app." and the bar;
  made while open: "Your Valu ID is ready", the ID and a white "Done".
  Not made while open: the title, text and button of the row's small sheet.
- Moving bar: track 4 high, radius 2, `#FFFFFF1F`, full width; a white
  segment 30 % wide goes left to right and back without end (1.6 s per
  pass, ease in-out). Not a progress value. Reduce Motion: the segment
  stays still in the middle.
- Fit: the art scales down (never up) so the slides, dots and bottom part
  fit the sheet, also on a 360 × 640 dp phone; only at a very large text
  size, with the art at its smallest, does the content scroll.
- Do not: add a pager or dots to any other sheet.
- "Get your HumanPass" sheet (2026-12-18, Max): on Home the identity check
  intro is a tall sheet in this form (`SheetScreen` with `fill`, detent
  1.0, the same platform chrome and closing; no visible title, "Identity
  check" is the screen reader header), route `RedesignVerifyIdentitySheet`
  (`IDENTITY_INTRO_SHEET`). Content: the onboarding step itself
  (`VerifyIdentity`, mode `sheet`): the pass fan, "Get your HumanPass", the
  text, then the step's button group pinned at the bottom above the bottom
  inset (white "Verify now", "Do it later" text button; the content scrolls
  above it at a large text size). No logo tile. Behind the whole sheet, up
  to its top corners: the onboarding glow (`OnboardingBackground`, the scene
  of this step), cut by the sheet's corners; Reduce Motion as in
  onboarding; the hexagon of the glow is drawn inside the glow, so it fades
  into the sheet colour with no grey cloud. Fit (default text size): a phone
  that cannot hold the full fan (300) with the normal spacing (24 above the
  content, 24 above the block) cuts that spacing first (8 and 0), then the
  fan gets smaller (360 × 640: 263), so the content fits with no scroll and
  the button bar has no panel and no line; at a very large text size the
  content scrolls above the pinned buttons, and Android's bar over scrolled
  content has the sheet colour with the line (`sheetFanLayout`). The identity check row opens it in a state that starts a
  check (not started, not finished, try again) when the profile has a Valu
  ID (also while it is made); this replaces the small "Verify now" / "Not
  now" sheet (`identityRowOpens`). With no Valu ID, "First, create your
  Valu ID" leads to the name screen, whose Continue opens the "Making your
  Valu ID" page (below), which leads to Home and raises this sheet. "Do it later", the X, a drag down and Back close it
  (Home). The other row states keep their small sheet; the debug preview of
  a state too. Onboarding keeps its full-screen step.
- "Making your Valu ID" page (2026-12-18, Max, idea A): after Continue on
  the name screen of the identity check path, a full-screen page in the form
  of the name screen (`DenseScreen`, Home stack route `RedesignMakingValuId`,
  `onboarding/screens/MakingValuId.js`; the name screen is replaced, so Back
  cannot return to it: the claim has started). Centred: the Valu ID hexagon
  in its "being made" look (`ValuIdHex`, sheet size), the title "Making your
  Valu ID" (20 / 24, the words of the Home row and the sheet), the full ID
  (13 / 16, secondary, as in the sheet), the moving bar of this sheet
  (`components/MovingBar.js`, still with Reduce Motion) and "Usually about 5
  minutes. You can close the app." (13 / 16, secondary). Bottom action area:
  the white "Next: identity check" (Home, then the tall "Get your HumanPass"
  sheet) and the text button "Back to Home". The top-bar Back and the system
  Back go to Home with no sheet. The page follows the ID: made, it says "Your
  Valu ID is ready" with the ready hexagon and no bar; not made, the words of
  the row's sheet; the buttons stay. Onboarding and the Valu ID row's own
  flow are unchanged.

### Asset row

- Anatomy: 32 × 32 asset disc, gap 12, asset name on the left, amount on the
  right.
- Size: width 321, height 32.
- Tokens: name 16 / 19 / 600 white; amount 12 / 15 / 400 `#EBEBEB`. Zero
  amount: opacity 0.4.
- Seen on: Crypto and Money, top 265.

### Balance display

- Anatomy: label "Total Balance" (13 / 16 / 600 white) with an optional 16 px
  link icon at its right; below it the amount at 48 / 58 / 600 white.
- Position: label at top 155, left 16; amount at top 180, left 14.
- Zero state: currency sign white, digits `#FFFFFF66`.
- With a balance: all digits white; the link icon (`#90F993`) appears next to
  the label (left 109, top 156).
- Do: keep the amount on one line (`white-space: pre`).
- Do not: add a currency code or a change percentage; the designs have none.

### Money chart (bar chart and label row)

- 24 bars. A drag shows the bar under the finger (its time label and value in the label row of the
  balance block); on release the value goes away.
- A tap (press and release with no real movement) pins the bar under the finger. It keeps the
  selected colour; the label row shows its time label and the amount shows its value. A pin does
  not lock the page scroll. A new range, a drag, "Next" on the newest bar, or leaving the screen
  clears it.
- While a bar is pinned the label row has a round button on each side of the time label: "Previous
  point" and "Next point" (one bar back or forward). The circle is 30, fill `#FFFFFF1A` (as the
  copy button), white chevron 16; the touch area is 48 (`hitSlop`). Press feedback is the platform
  form (Material ripple on Android, dimmed circle on iOS). "Previous" on the first bar is dimmed
  and disabled. The time label has a minimum width, so the buttons do not move. At a large text
  size the row wraps.
- The flat empty chart has no tap and no buttons. Screen readers keep the one adjustable element;
  its value reads the pinned bar.

### Navigation bar (top)

Page `p-1-0` has no title bar and no back button. The real onboarding flow
on `p-2-0` uses a back button on dense steps. On iOS the back button uses
liquid glass (decision of 2026-11-25); for Android see
[Platform: Android](#platform-android). On `p-1-0` the top area holds only:

- Onboarding: the system status bar over the glow.
- Home: two icon buttons (Scan left, Settings right) at top 67.
- Crypto and Money: nothing above the balance label.

See Open points for back navigation.

### Tab bar

- Anatomy: a floating pill with four tabs: Home, Credentials, Money, Agents.
  Each tab has a 24 px icon and a label.
- Size: 350 × 62, left 22, top 770 on a 393 × 852 frame (bottom gap 20).
  Inline padding 4.
- Tokens: fill `--color-tabbar` (`#3C3C3CB3`), border 1 px
  `--color-border-subtle` (`#FFFFFF14`), radius `--radius-full` (31).
- Inactive tab: `flex: 1`, icon 24 px white stroke 1.5, gap 1, label
  10 / 12 / 600 `#EBEBEB`.
- Active tab: a 90 × 54 pill, fill `--color-tab-active` (`#3F3F3F`), radius 27,
  label in `--color-accent` (`#1F89FA`). The icon colour differs: blue on
  Home (11), white on Crypto and Money (see Open points).
- Do: keep four tabs (decision of 2026-11-25).
- iOS: the tab bar uses liquid glass (decision of 2026-11-25). The fill and
  border above are the flat Paper import; the iOS system material replaces
  them. Android: see [Platform: Android](#platform-android).
- iOS, every version (also on the iOS 26 capsule): the selected tab has a filled icon (Max, 2026-12-14). Home,
  Credentials, Money and Agents use the filled forms (`tab*Filled` in
  `Icon.js`, `assets/tabs/tab*Filled.png`); Account uses `<letter>.circle.fill`
  when selected and `<letter>.circle` when not.
- Do not (iOS): add a top border line or a solid full-width bar. Android
  uses the Material 3 navigation bar, which is a solid full-width bar.

### Camera scanner

- Background `#3D3D3D` (stands in for the camera image).
- Scrim: black at 50 % with a square cutout.
- Four corner marks: 18 × 18, 3 px white, radius 4, at (92, 328), (292, 328),
  (92, 528), (292, 528). The marked square is 218 × 218.
- No title, no hint text, no close button in the design.

### Import: recovery phrase and private key

Decision of 2026-12-17 (Max). Files: `onboarding/import/ImportWaySheet.js`,
`onboarding/screens/ImportPhrase.js`, `onboarding/screens/ImportKey.js`,
`components/PhraseGrid.js` (`WordSuggestionBar`), `logic/importValidation.js`.

- Recover sheet: words and key are two choices you can see. With cloud
  backup: the cloud tile, the row "Recovery phrase · 24 words", the row
  "Private key · One long code", then the small tiles Scan QR and From NFC
  chip. Without cloud: "Recovery phrase" is the large light tile, "Private
  key" a row under it. The key row opens the key screen; Back from it
  returns to the sheet, as from the phrase screen. Add profile > Recover
  uses the same sheet.
- Phrase screen: 24 slots when it opens (every Verus wallet makes 24 words;
  only 24 words give the private Z address). Title "Enter your 24 words"
  (or the count in use). No 12/24 switch: a text button "My phrase has 12
  words" (and back, "My phrase has 24 words") and "Use a private key" under
  the grid. A pasted phrase of 12, 15, 18, 21 or 24 words sets the slot
  count by itself.
- Paste: a text action at the right of the top bar on the phrase and the key
  screen (`HeaderButton`: the iOS bar button capsule; the Android top app bar
  text button). Always in view; no Paste link under the grid.
- Word suggestions: a bar on the keyboard's top edge while a word slot has
  focus (`DenseScreen` `keyboardBar`; the button rides above it). It shows
  the count of list words so far ("4 of 24") and, from 2 letters, up to 3
  BIP39 list words that start with the text; a tap fills the slot and moves
  to the next one. When only one list word starts with the text, it fills
  the slot and the focus moves on; the rest of that word, and a space or
  Next, typed after it are not taken into the next slot. When no list word
  starts with the text, the slot shows its error at once and the bar shows
  the closest list words (the longest shared start). iOS: the input
  accessory bar (`surfaceRaised`, words side by side, thin lines between
  them), in the place of the QuickType bar, which is off on these fields.
  Android: Material 3 suggestion chips (outline `borderField`, radius 8, 32
  high in a 48 dp touch area, the ripple) on `surfaceCard`. Only list words
  show; the system keyboard still learns nothing (autocorrect off,
  `visible-password` on Android).
- Large system text (iOS device check of 2026-12-17): the bar stays one row and
  a word never breaks. From 130 % it shows 2 words, from 160 % 1 word
  (`suggestionCount`), the row scrolls sideways when they still do not fit
  (iOS bar and Android chips alike). Continue stays on the keyboard on the
  phrase and the key screen at every text size (`DenseScreen` `pinFooter`;
  key screen since the re-check of 2026-12-18); other dense screens keep the
  button at the end of the content at large text. With the keyboard closed
  Continue is pinned only while the heading and the first field (word 1, the
  key field) show above it (`DenseScreen` `restEnd`; Max, 2026-12-18: on
  360 x 640 at the largest text and display size only the icon, half the
  title and Continue showed). Else (short phone or large text) it ends the
  scrolling content, with the space of the bottom action area under it, and
  goes back on the keyboard while the keyboard is open (Android: unless the
  field is cramped, see "The field wins" below). Both import screens open
  with the heading (icon, title, body) in view: with the keyboard open the
  screen scrolls only as far as the focused field needs (`DenseScreen`
  `keepHeading`), not "title to the top", and never past the field's own top.
- Short phone (`isShortScreen`, under 680; Android re-check of 2026-12-18 on
  360 x 640): the phrase screen opens with the keyboard closed (one slot row
  fits above the bar and Continue; the heading would scroll away). The key
  screen leaves out the step icon, has 16 between its parts and a field of 80
  (112 elsewhere), so field, hint, Scan QR and "Use words instead" show
  without a scroll at text size 1.
- The field wins (re-check of 2026-12-18, largest text): a focused field is
  always in full above the keyboard (and the word bar), before its label,
  hint or Continue. Android, when the field box itself (its label not
  counted) does not fit between the top bar and the pinned Continue
  (`isCramped`; 360 x 640 at font 2.0 and the largest display size: about
  55 dp under the top bar; at text size 1 the phrase slot fits in the 62 dp
  above Continue and the word chips, so nothing moves), until the keyboard closes
  Continue ends the content (under the field, reachable by scroll) and the
  top bar scrolls with the content (scroll up for Back and Paste; system
  Back works). iOS fits again once the scroll area has its keyboard size.
- A private key pasted on the phrase screen (top bar Paste, or into a slot)
  shows the notice "This is a private key, not words." under the title, with
  the dark button "Use as private key"; it opens the key screen with the key
  in it.
- Key screen: hint "One long code of letters and numbers." under the field;
  text buttons "Scan QR" (the camera access sheet, then the scanner of the
  import sheet; a scanned phrase or key goes on as from the sheet) and "Use
  words instead". The key screen does not open the keyboard on arrival (iOS
  and Android; Android device check of 2026-12-17): the heading, field, hint,
  Scan QR and "Use words instead" show at once, the links right under the hint
  in the scrolling content; a tap on the field or Paste starts the input, and
  with the field focused it stays in full with its hint above Continue. The
  phrase screen reveals the focused slot in full above the suggestion bar.
- Clipboard: after a pasted phrase or key is taken (a valid phrase in the
  grid, a valid key in the field or caught on the phrase screen), the app
  empties the clipboard, as for a copied phrase (Copy button).

## Platform: iOS

Decision of 2026-12-11 (Max): iOS controls are native too. A control that
iOS draws in Liquid Glass also takes its press effect from iOS.

### Glass icon button (back, close, Home scan)

Components: `GlassIconButton`, `BackButton` and `SharedBack` in
`src/redesign/components/Layout.js`; `GlassSurface` in
`src/redesign/components/GlassSurface.ios.js`.

- A 44 × 44 circle of Liquid Glass with one icon.
- The glass is interactive (`interactive`, the default of `GlassSurface`),
  and the icon is a child of the glass. The touch must land on the glass:
  then iOS plays its press effect (the glass grows, lights up and springs
  back).
- No press effect of our own on the glass: no opacity change, no scale.
- Below iOS 26 there is no glass. The button is a plain circle
  (`--color-fill-icon-button`) and dims to 70 % on a press.
- Back button on a pushed screen (decision of 2026-12-12): ONE glass back
  button for a whole stack, above the cards (`SharedBack`). It never moves
  with a screen; the screens slide under it, as in the iOS 26 navigation bar
  of Settings. The Home stack, Onboarding and Backup each have one. Backup
  and Add account are flows inside the Home stack: their screens give their
  button to the one of the Home stack, so there is never a second button.
- A screen gives the fixed button its icon, label and action through
  `BackButton` or `TopBar`, and keeps an empty 44 × 44 place for it in its
  top bar. A screen never draws a back button of its own. A test fails when
  a screen does (`components/__tests__/backButtonGuard.unit.test.js`).
- Between two screens with a back button the button stays as it is in every
  frame: same place, same glass, same icon. A screen with another icon (close
  X on a full page, for example Add account and Scan QR in Onboarding) gives
  that icon; the old icon fades out in 90 ms and the new one fades in.
- From a screen with no back button (a tab): the glass materializes in place
  (UIKit, 250 ms), glass from its first frame; the chevron fades in after
  80 ms (260 ms). Back to such a screen: the chevron fades out (90 ms), then
  the glass dematerializes in place (280 ms). These times are inside the ones
  measured in Settings on iOS 26.5 at 60 fps.
- A system sheet over the page (a credential over Activity): the button stays
  in place under the sheet, so it is there in every frame of the sheet's
  close slide.
- Never fade, scale or move the glass by an opacity or a transform: the glass
  stops (iOS 26.5). Only the icon inside the glass fades.
- A press closes the keyboard while the finger is down. It runs the action
  of the screen that had the button when the finger went down; if another
  screen took the button before the release (a scan opens the next screen),
  the release does nothing. After a press that opens another screen, a
  second press before the transition has nearly ended (450 ms) does nothing,
  so a fast double tap goes back one screen. A press that stays on the screen
  (Backup words: the previous page) locks nothing.
- VoiceOver and UI tests find Back at the screen's empty place (label and
  test ID), in the screen's own order; the fixed button above it is hidden
  from VoiceOver. A tap on the place lands on the fixed button.
- Swipe back: while the finger drags, the button keeps the icon of the screen
  that the finger moves. When the swipe completes, the button changes as for
  Back (16 ms after the release). A cancelled swipe changes nothing. (Settings
  fades the chevron with the drag when the screen below has no back button;
  the fixed button changes only at the release.)
- A drag that starts on the button swipes back too, as in Settings: the
  screen follows the finger and completes or springs back as for an edge
  swipe. The glass shows its press effect at the touch and ends it when the
  drag starts; the release runs no Back. The drag follows the rules of a
  press: it moves only the screen that had the button at the touch start,
  only its own card, and nothing during the lock after a Back. A screen with
  the swipe off (`gestureEnabled: false`), the first screen of a flow
  (Backup) and a card still in its transition do not move; a screen that
  loses the button during the drag springs back.
- The close button on an iOS system sheet (`SheetScreen`, Scan QR) keeps its
  own glass (`BackButton systemSheet`), from the first frame. iOS moves the
  whole sheet as one layer, so no other glass overlaps it during the slide.
  At the close the plain circle stands in at once.
- New round glass button: use `GlassIconButton` or `BackButton`. Do not
  set `interactive={false}` on a glass that the user can press, and do not
  draw the icon in a layer above the glass.
- The tab bar and the sheets (partial and full-height) are system parts;
  iOS gives them their press and drag behaviour. A button inside a sheet
  keeps its own press feedback.

## Platform: Android

Decision of 2026-12-11 (Max): Android is native. Each platform uses its own
system patterns: iOS its system sheets and liquid glass, Android
Material 3. Do not copy an iOS pattern to Android, and do not copy an
Android pattern to iOS. Colours, type, spacing and content are the same on
both platforms; only the patterns below differ.

Apply this to every new screen. Before you build a part that the system
draws differently on the two platforms (a bar, a sheet, a page transition, a
menu, a picker), find the Material 3 pattern and use it on Android.

The Material 3 sizes below are from the Material 3 specification. The
colours are Valu colours chosen to fit them; the designer has not drawn
these parts yet. When a design exists, it wins.

### Tab bar (Material 3 navigation bar)

Component: `src/redesign/home/AndroidTabBar.js`.

- Full width, attached to the bottom edge. Its colour continues under the
  system navigation area.
- The bar is part of the layout: the content ends above it. A tab screen
  keeps a 32 gap under its last row (`TAB_BAR_CLEARANCE`).
- Size: 80 high. Icon 24. Label 12 / 16 / 600 (11 below a 400 dp width),
  always shown.
- Selected tab: a 64 × 32 pill behind the icon, radius 16, fill accent at
  26 % (`#1F89FA42`); icon and label `#6DB4FF`. The ripple stays inside the
  pill.
- Motion (Max, 2026-12-11), in `src/redesign/home/AndroidTabIcon.js`: when
  a tab becomes selected, the pill fades in and grows from its centre in
  100 ms, and the icon makes one small move of its own in 340 ms (the door
  opens, the star turns, the coin lands, the sparks twinkle, the account
  tile pops). The colour changes at once. No motion when the system asks
  for reduced motion.
- One icon shape for both states. Only the colour shows the selected state.
- Fill `#333333`, one step lighter than the page. No outline, no shadow, no
  blur.
- Do not: float the bar, round its corners, or give the selected tab a pill
  around icon and label.

### Full-screen page

A screen that takes the whole display for one task (Scan QR code).

- It is a normal screen of the stack and opens with the platform motion.
  Back and the close mark close it.
- Motion (Android 17 Settings, measured 2026-12-14; `androidPageOptions` in
  `src/redesign/components/stackMotion.js`): the new page fades in and grows
  from 90 % to 100 % in 220 ms; the page under it fades out and moves 8 % to
  the left. Back is the reverse in 200 ms. The back circle belongs to its
  page and moves with it. No slide from the right. With "Remove animations"
  the page changes at once. The onboarding and backup screens over the
  shared gradient grow from 90 % in the same way (their own timing, with
  the glow). iOS keeps its slide.
- Top row: the close mark (X) or the back arrow on the left, the title next
  to it on the left, 22 / 28 / 600 (`type.titlePage`), one line with an
  ellipsis. An action, when there is one, on the right. The left edge of
  the button's circle is the left edge of the content (the hint text on
  Scan QR code).
- A hint under the top row is left-aligned.
- Do not: slide it up from the bottom like an iOS sheet, and do not centre
  the title.

### Back gesture

Android 16 and later (Max, 2026-12-14; `predictiveBack.js`, native
`ValuPredictiveBack.kt`): a back swipe from the screen edge on a pushed
page of the new Home stack previews the close while the finger is down, as
Android 17 Settings. The preview follows the finger's travel x (0 to 1 of
the screen width; native sends `touchX` from the swipe edge, not
`BackEventCompat.progress`, which runs about 0.87 of the travel):

- Page scale `1 − 0.15 · (1 − e^(−4x))`: 91.7 / 88.2 / 86.4 / 85.5 % at
  x = 20 / 40 / 60 / 80 % (system, measured on an Android 17 emulator);
  90 % at x = 0.27, flat near 85 %.
- Shift (left edge swipe only) `23 dp · (1 − e^(−4x))`: 13 / 18 / 21 / 22 dp
  (34 / 47 / 55 / 58 px at 1080 px). No shift from the right edge (the
  system showed none); the scale is the same from both edges.
- Corners: 28 dp (the token; the system's are about 40 dp), full from
  x = 0.1.
- The page before shows in place behind, dimmed by a black scrim of 45 %
  (the card overlay of the top card, full from x = 0.1; the system dims 40
  to 50 %). The scrim fades out with the page close.

Release closes the page with the page close from where the preview is; a
cancelled swipe springs back. Back acts on the release only, through the
same path as the Back button, so the result is always that of Back.

- Not on Android 15 and older (no preview; Back as before), with "Remove
  animations", and not on Home (Back leaves the app), Backup, Add account,
  the onboarding screens and Scan QR code (the camera view does not take
  the rounded corners), nor while a sheet, an alert, the keyboard or
  a page change is in front or running: there Back is as before.
- iOS is unchanged (its own swipe back).

### Sheet (Material 3 modal bottom sheet)

Every sheet on Android is the Material 3 system bottom sheet of
react-native-screens (`BottomSheetBehavior`). Decision of 2026-12-11 (Max):
the system sheet, not a sheet drawn in JS. One exception: a sheet that holds
an action that must finish is drawn by the app, with the same look (see
below).

- Attached to the bottom edge, full width. Top corners 28, bottom corners 0.
  The sheet colour continues under the system navigation area.
- Scrim: the system scrim over the whole window. No blur, no gradient border.
- Drag handle: 32 × 4, radius 2, white at 40 %, centred on top (the app
  draws it; react-native-screens has none on Android).
- Close: a tall sheet (detent 1.0, full height below the status bar) has no scrim strip above it to
  tap: it closes with the X, a drag down and Back. A sheet that is not on
  the screen yet (it waits for the sheet before it to go) ignores Back.
- A sheet that holds an action that must finish (`holdsAction`: the Share
  Request confirm step and its result, the old-wallet password sheet) is
  drawn by the app (`src/redesign/components/drawnSheet.js`, an RN `Modal`)
  from open to close. Why: the drag of the system bottom sheet is in native
  code, and it hid the confirm sheet during Sign (26 of 27 fast drags). The
  drawn sheet looks the same: bottom edge, full width up to 640, top corners
  28, fill `#292929` under the navigation area, the 32 × 4 handle, black
  scrim at 30 % (the dim of the system sheet). While the action runs
  (`swipe={false}`) a drag, a tap on the scrim and Back do nothing; the lock
  starts with the tap on the action button, and the screen of the sheet
  does not go back. The `Modal` covers the whole window, also a full-height
  sheet behind it. Any other sheet stays the system sheet. A sheet with
  `swipe={false}` must pass `holdsAction` on Android.
- Keyboard: while a system sheet is open the window does not pan
  (`windowPan.js`); the sheet sits on the keyboard by itself. The drawn
  sheet rises by the keyboard height; in its tight form its place above
  the keyboard is part of the layout, so the form and the place change in
  the same frame. Tight form and Back: see
  [Sheet and alert](#sheet-and-alert).
- The partial sheets (`Sheet`, `SheetFrame` in
  `src/redesign/components/Sheet.js`) fit their content. Fill `#292929`.
  An Android system sheet is drawn inside its stack, so `SheetHost`
  (`src/redesign/components/systemSheet.js`) at each redesigned root (the
  new Home, onboarding) draws it over the window. A new redesigned root
  that opens sheets must have a `SheetHost`.
- Buttons of a full-height sheet (Receive Credential, Receive Pass, Share
  Request; decision of 2026-12-15): one row, as in the Android system panels
  (Internet, volume). The second action ("Decline", "Close") is at the left,
  the confirm action ("Accept", "Continue") at the right, each as wide as its
  label, at least 48 dp high. When the two labels do not fit in one row
  (narrow phone, very large text) the pair stacks at full width with the
  confirm button on top (`PairRow`; QA 2026-12-15 on a 360 dp phone: a
  wrapped row left two right-aligned buttons of unequal width). The button bar is opaque. While content is under it, it has the
  fill `#3D3D3D` (`colors.surfaceRaised`) and a hairline on top; at the end
  of the content, and when all content fits, it has the sheet fill and no
  line. No fade: Material 3 cuts content with a hard edge at a bar. The top
  row keeps the sheet fill when content scrolls under it. The accept label
  is "Accept" ("Accept Pass"); the ID is in the pill at the top.
- Buttons of a partial sheet (Max, 2026-12-15, "one row on the Android
  small sheets too"): a pair is the same row, the second action at the left
  and the confirm action at the right, and the same stack when the labels
  do not fit (`PairRow`, `pairButton` in
  `src/redesign/components/ValuButton.js`). A single button keeps the full
  width. iOS keeps the Figma column.
- The full-height sheets (Receive Credential, Share Request, the credential view) are system
  sheets of the native stack (`ANDROID_SHEET_OPTIONS` in
  `src/redesign/home/HomeShell.js`, screen `credentials/SheetScreen.js`).
  They go up to the status bar, as the Android photo picker (Max,
  2026-12-14): detent 1.0, which react-native-screens measures from the
  window height minus the system top inset, so the top edge is the bottom
  of the status bar and the sheet never goes under it. The 28 dp top
  corners and the handle stay. The top row is the full-screen page row: the
  X on the left (its circle at 20 dp), the title next to it
  on the left, 22 / 28 / 600, one line with an ellipsis. iOS keeps the
  centred title, except the credential view, which has none on iOS
  (decision of 2026-12-15).
  Fill `#292929`, as the partial sheets (Max, 2026-12-12): the scrim
  darkens the page behind to about `#1A1A1A`, and `#1F1F1F` did not stand
  apart from it. iOS keeps `#1F1F1F`.
- New sheet: use one of these two components. Do not build a third.

### Back button and close mark (Material 3 icon button)

Component: `BackButton` in `src/redesign/components/Layout.js`. Decision of
2026-12-11 (Max).

- A white icon in a soft round fill, as Android 17 (Max, 2026-12-14): 40 dp,
  fill dark grey `#404040` at 66 % (`#404040A8`, `colors.fillBackButton`).
  No glass, no blur, no border. The touch area is 48 dp (4 dp past the
  circle on each side).
- One fill on every background, no case per screen. The first fill, white at
  12 % (`#FFFFFF1F`), was nearly invisible on the bright green of the
  onboarding gradient (Recover a wallet, Android 17, 2026-12-14): the white
  icon had 1.8 : 1 against it. With `#404040A8` (WCAG 2 contrast of the
  white icon against the circle; a UI part needs 3 : 1):
  - lightest gradient under the circle (`#9FC1A6`, measured): circle
    `#606C63`, icon 5.5 : 1, circle against the gradient 2.8 : 1;
  - page `#292929`: circle `#383838` (a light circle on the page, as
    before but a little softer: 1.24 : 1 against the page, was 1.46 : 1),
    icon 11.7 : 1;
  - camera of a scanner, worst case a white scene: circle `#818181`, icon
    3.9 : 1.
- Position: the left edge of the circle is at 20 dp on every screen
  (`BACK_LEFT_ANDROID`, one constant), and its top is the same distance
  below the status bar (`useTopBarTop`; a tall sheet has its handle row
  above). Android 17 keeps the button fixed while the content below has its
  own edge (16 dp cards on Activity, the centred column on dense screens).
  The touch area starts at 16 dp.
- The fill is a surface, but scrolling content still must not pass under
  it: on a page that scrolls, the scroll area starts below the top bar
  (coin screen, Money details; decision of 2026-12-12). On iOS the glass
  back button floats over the content.
- Back is the Material 3 arrow; close is the X.
- Press: a round ripple inside the circle, radius 20. No opacity change.
- Do not: draw the iOS glass circle or the chevron on Android.

### Press feedback (Material ripple)

Helper: `src/redesign/components/press.js`. Decision of 2026-12-11 (Max).

- Each part that the user can press shows the Material ripple on Android:
  buttons, text links, rows, tiles, pills, chips and segments.
- The ripple stays inside the part and follows its corner radius: the
  ripple is the foreground of the `Pressable`, and `rippleClip` in its
  style cuts it to the rounded shape. Use the two together. Colour:
  white at 16 % on a dark fill (`RIPPLE`), black at 16 % on a light fill
  such as the white primary button (`RIPPLE_ON_LIGHT`).
- A row inside a rounded card with padding: the row reaches the edges of the
  card (`rowInCard`) and the card has `rippleClip`, so the ripple fills the
  card's width and follows its corners. The content does not move.
- An icon with no fill (the eye in a password field, the Home scan button)
  has a round ripple, radius 20 (`RIPPLE_ICON`).
- No opacity or fill change on a press on Android. Write the iOS pressed
  style with `pressedStyle(pressed, style)`; it does nothing on Android.
- A part that is off shows no ripple.
- New `Pressable`: give it `android_ripple` from the helper.
- Not changed: the credential cards (in the stack, in Receive Credential,
  in Share Request and in the credential view). The credential and Expired
  rows of the Credentials tab are rows and have the ripple. A card is a drawn picture with its own corners.

### Not changed yet

- Android alerts copy the iOS look (see Open points).

## Token table (Tailwind v4 theme proposal)

This block is a proposal. It is not in the Paper file and not in the app.

```css
@theme {
  /* Neutral surfaces */
  --color-surface: #292929;
  --color-surface-card: #1F1F1F;
  --color-surface-raised: #3D3D3D;
  --color-surface-glass: #292929B3;
  --color-fill-subtle: #00000052;
  --color-fill-field: #0000000F;
  --color-fill-icon-button: #FFFFFF1A;
  --color-tabbar: #3C3C3CB3;
  --color-tab-active: #3F3F3F;
  --color-backdrop: #26272A;

  /* Text and lines */
  --color-text: #FFFFFF;
  --color-text-secondary: #EBEBEB;
  --color-text-muted: #737373;
  --color-text-placeholder: #FFFFFF66;
  --color-text-on-primary: #3D3D3D;
  --color-border: #FFFFFF1A;
  --color-border-on-light: #0000001A;
  --color-border-subtle: #FFFFFF14;

  /* Brand and accent */
  --color-primary: #FAFAFA;
  --color-accent: #1F89FA;
  --color-success: #42DF5E;
  --color-success-soft: #90F993;
  --color-highlight: #FFD56F;
  --color-error: #FF6B6B; /* addition by Max's side, not the design team */

  /* Categories */
  --color-action-receive: #1F89FA;
  --color-action-transfer: #F153AB;
  --color-action-buy: #899BFF;
  --color-action-sell: #5DB9BA;
  --color-asset-vrsc: #3165D4;

  /* Alert and overlays */
  --color-scrim: #28283066;
  --color-alert-surface: #CDCDD0EB;
  --color-alert-text: #000000;
  --color-alert-button: #78788052;
  --color-alert-confirm: #0A72EA;
  --color-scanner-scrim: #00000080;

  /* Brand gradient stops */
  --color-brand-mint: #B1FFCA;
  --color-brand-green-light: #7BFEA4;
  --color-brand-green: #45FC7E;
  --color-brand-teal: #33E4BF;
  --color-brand-cyan: #21CBFF;
  --color-brand-blue: #51A4FD;
  --color-brand-sky: #81D2E4;

  /* Opacity */
  --opacity-step: 60%;
  --opacity-placeholder: 40%;

  /* Type */
  --font-sans: "Inter", system-ui, sans-serif;
  --font-weight-regular: 400;
  --font-weight-semibold: 600;
  --tracking-normal: 0em;
  --text-display: 48px;   --leading-display: 58px;
  --text-title: 28px;     --leading-title: 36px;
  --text-alert: 17px;     --leading-alert: 22px;
  --text-label: 16px;     --leading-label: 19px;
  --text-body-lg: 16px;   --leading-body-lg: 19px;
  --text-body: 14px;      --leading-body: 18px;
  --text-label-sm: 13px;  --leading-label-sm: 16px;
  --text-caption: 12px;   --leading-caption: 15px;
  --text-tab: 10px;       --leading-tab: 12px;

  /* Spacing */
  --spacing-1: 4px;
  --spacing-2: 8px;
  --spacing-3: 12px;
  --spacing-4: 16px;
  --spacing-5: 20px;
  --spacing-6: 24px;
  --spacing-8: 32px;
  --spacing-9: 36px;
  --spacing-10: 40px;
  --spacing-12: 48px;

  /* Radius */
  --radius-xs: 4px;
  --radius-sm: 12px;
  --radius-md: 20px;
  --radius-lg: 24px;
  --radius-field: 30px;
  --radius-icon-tile: 32px;
  --radius-alert: 34px;
  --radius-full: 9999px;

  /* Containers (component widths seen in the designs) */
  --container-tab-content: 361px;
  --container-onboarding: 362px;
  --container-step: 330px;
  --container-panel-content: 298px;
  --container-tabbar: 350px;

  /* Reference frames (not responsive breakpoints) */
  --breakpoint-phone: 393px;
  --breakpoint-phone-pro: 402px;
}
```

`--color-scanner-scrim` is the design's black path at `opacity="0.5"`, written
as `#00000080`.

Component sizes that are not tokens: primary button height 50; text button
and alert button height 48; icon button 44; tab bar height 62; active tab
90 × 54; app icon tile 96 in a 112 frame; avatar 40; icon disc 32; step and
hero icon 48; tab icon 24; done-step icon 16.

## How to apply in React Native

Proposal only. No app code is written by this document.

### What the app does now

- `App.js` builds the Paper theme from `MD2LightTheme` with
  `primary: Colors.primaryColor` (`#00a3ce`) and `accent:
  Colors.verusGreenColor`, and sets `version: 2`.
- `src/globals/colors.js` holds the legacy palette (`Colors`).
- The app follows the appearance setting of the phone (2026-12-25).
  `App.js` sets `StatusBar barStyle="dark-content"` for the old wallet UI on
  Android; each redesigned root sets its own (`useBarStyle`).
- Bundled text fonts are Source Sans Pro and Avenir
  (`android/app/src/main/assets/fonts`, `UIAppFonts`). Decision of
  2026-11-25: the app bundles Inter. On 2026-11-25 no Inter font file is in
  this branch yet.
- `src/containers/RootStack/HomeTabScreens/HomeTabScreens.js` defines six tabs
  (Wallet, Services, Identity, Settings, Convert, Scan) with Feather icons.
- `package.json` has `react-native-svg` 15.12.1 and `react-native-paper`
  5.12.5. It has no gradient library and no blur library.

### Where the theme should live

```
src/theme/
  tokens.js        // raw values from the token table, plain JS object
  paperTheme.js    // MD3 dark theme built from tokens
  typography.js    // text roles as StyleSheet-ready objects
  index.js         // re-exports
```

- `tokens.js` is the one source of values. Components import tokens, not hex
  literals.
- Keep `src/globals/colors.js` for legacy screens. Do not change legacy
  screens to the new tokens unless the screen is redesigned.
- Switch `App.js` to the new theme only when the first redesigned screen
  ships, and only with a decision from Max, because the change reaches every
  Paper component in the app.

### Token to React Native Paper 5 (MD3) mapping

Build the theme from `MD3DarkTheme` with `version: 3`.

| MD3 key | Token | Value | Why |
| --- | --- | --- | --- |
| `colors.primary` | `--color-accent` | `#1F89FA` | Paper uses `primary` for focus outline, active tab and selection. That is the blue role in the designs. |
| `colors.onPrimary` | `--color-text` | `#FFFFFF` | |
| `colors.background` | `--color-surface` | `#292929` | |
| `colors.surface` | `--color-surface` | `#292929` | Sheets and dialogs |
| `colors.surfaceVariant` | `--color-surface-card` | `#1F1F1F` | Cards |
| `colors.onSurface`, `onBackground` | `--color-text` | `#FFFFFF` | |
| `colors.onSurfaceVariant` | `--color-text-secondary` | `#EBEBEB` | |
| `colors.outline` | `--color-border` | `#FFFFFF1A` | |
| `colors.outlineVariant` | `--color-border-subtle` | `#FFFFFF14` | |
| `colors.secondaryContainer` | `--color-tab-active` | `#3F3F3F` | Active pill in Paper `BottomNavigation` |
| `colors.backdrop` | `--color-scrim` | `#28283066` | `Modal` and `Dialog` tint. The blur comes on top (see Other mappings). |
| `colors.error` | `--color-error` | `#FF6B6B` | Addition by Max's side |
| `colors.elevation.level0`–`level5` | `--color-surface` | `#292929` | The designs have no elevation tint. |
| `roundness` | — | (do not rely on it) | Paper derives component radii from `roundness` with its own multipliers. Set each radius from the radius tokens in the shared component. |

The primary button is white (`#FAFAFA`) with a dark label, which is not the
Paper `primary` role. Build it as one shared component (for example
`ValuButton`) that reads `--color-primary`, `--color-text-on-primary`,
`--color-border` and `--radius-lg`. Paper `Button` with `buttonColor` and
`textColor` can be its base.

### Typography in Paper

Use `configureFonts({ config: { ... } })` with MD3 variants:

| MD3 variant | Role | Values |
| --- | --- | --- |
| `displaySmall` | Display (balance) | Inter 600, 48 / 58 |
| `headlineMedium` | Title | Inter 600, 28 / 36 |
| `titleLarge` | Alert title | Inter 600, 17 / 22 |
| `titleMedium` | Label large | Inter 600, 16 / 19 |
| `bodyLarge` | Body large | Inter 400, 16 / 19 |
| `bodyMedium` | Body | Inter 400, 14 / 18 |
| `labelMedium` | Label small | Inter 600, 13 / 16 |
| `bodySmall` | Caption | Inter 400, 12 / 15 |
| `labelSmall` | Tab label | Inter 600, 10 / 12 |

Set `letterSpacing: 0` on every variant. MD3 defaults have non-zero
letter spacing.

Inter is bundled by decision of 2026-11-25. Bundle the Regular (400) and
SemiBold (600) files. On Android, a custom font weight needs its own file and
family name (for example `Inter-Regular`, `Inter-SemiBold`), because
`fontWeight` alone does not select the file.

### Other mappings

- Status bar: `light-content` on every redesigned screen (all designs are
  dark).
- Onboarding background: one component, mounted once behind the onboarding
  navigator (screens get `cardStyle: { backgroundColor: 'transparent' }`).
  Draw it with the approved drawing library; the library is chosen at build
  time. Follow [Onboarding background](#onboarding-background) and the
  mockup note for the clock, the colour sets and reduced motion.
- Sheet and alert backdrop: blur the real screen behind and add the
  `--color-scrim` tint. The app has no blur library today. Choosing one is a
  dependency change at build time.
- Glass panel: same blur need as the sheet backdrop.
- Conic gradient avatar: `react-native-svg` has no conic gradient. Export the
  avatar as an image, or approximate it. Needs a decision.
- Tab bar: React Navigation 6 bottom tabs with a custom `tabBar` component.
  Make the tab bar absolutely positioned and add bottom padding to each tab
  screen so content does not hide under it.
- Alert: OS permission prompts are drawn by the OS. For every in-app
  question, use the one shared [Sheet and alert](#sheet-and-alert) component.
- Safe areas: the designs place content by absolute `top` values on a fixed
  frame. In code, use `react-native-safe-area-context` insets plus the
  spacing tokens. Do not hard-code `top: 67`.

## Open points

### Values that differ between artboards

1. Two frame sizes. Onboarding artboards are 402 × 874; Home, Crypto and Money
   are 393 × 852. Layout values are not comparable one to one.
2. Page gutters differ: 16 (tab screens), 20 (02, 03), 36 (step screens
   04–09), 30 (sheet on 10). The step text block on 04 and 06 is 342 wide and
   ends 24 px from the right edge, while the button is 330 wide with 36 px on
   both sides. Decide one gutter per screen type.
3. Balance digits and the action grid start at left 14; the label and the
   asset row start at left 16.
4. Title line height: 28 / 36 on screens and sheet, 28 / 34 on the welcome
   card.
5. Title-to-body gap: 8 on step screens, 16 in the welcome card and the
   sheet. Body size: 16 / 19 on step screens, 14 / 18 in the card and the
   sheet.
6. Active tab icon: Home (11) uses an inline 22 px SVG with a 2 px blue
   (`#1F89FA`) stroke and a 3 px icon-to-label gap. The active Money tab
   (Crypto, Money) uses the same 24 px white icon file as the inactive state,
   1.5 px stroke, 1 px gap. Only its label is blue.
7. Icon strokes vary: 1, 1.33, 1.5, 1.6 and 2 px. A single icon set needs one
   rule (proposal: 1.5 px at 24 px).
8. Four different glow images and three glow positions in Paper. Resolved
   for the build by the decision of 2026-11-25 (one time-driven background).
   The flow note for `p-2-0` (decision 11 there) still says the colour
   changes by stage. That text predates Max's decision and is replaced by it.
9. Hex overlay is on 02, 04, 06, 09 but not on 03, 05, 07, and its position
   changes per screen.
10. Artboard "Crypto - Empty balance" is named Crypto, but its tab bar shows
    "Money" as active.
11. Scanner (08): the QR preview image (196 × 196 at left 62, top 375) does
    not line up with the corner marks (218 × 218 at left 92, top 328). This
    looks like an import error.
12. Sheet card position: on "Sheet - Send attributes" (393 wide) the card is
    at left 30 with width 343, so the right gap is 20 and the left gap is 30.
    The values look copied from the 402-wide artboard 10.
13. Two blues for actions: `#1F89FA` (accent) and `#0A72EA` (the light system
    alert on 05 and 07, reference only). Decision 2026-12-15: `#1F89FA` is no
    longer a button fill, so the sheet primary is white. Sheet exception (Max,
    2026-12-15): the sheet confirm button is blue again (`#0573E9`, `accent`). The `#0A72EA` alert
    "Yes" button stays reference only, because the app does not build the
    light alert.
14. Paper import differs from Figma (sheet). The Figma CSS wins. Paper
    "Sheet - Send attributes" has:
    - card left 30 on a 393 frame; Figma: left 29, bottom 24 on a 402 frame;
    - card border 1 px `#FFFFFF1A`; Figma CSS: no border (gradient in Figma,
      stops unknown);
    - content width 295; Figma: 293;
    - icon stroke 1.8; Figma: 2;
    - title line height 36; Figma: 34;
    - item row height 56, inline padding 7, no vertical padding, border
      `#FFFFFF1A`; Figma: height 58, padding 8 12 8 8, border
      `rgba(255,255,255,0.08)`;
    - app icon `linear-gradient(in oklab 135deg, #4AA8F0 0%, #6FD9A0 100%)`
      with a 26 × 22 logo; Figma: "Verification" conic gradient with a
      28 × 28 logo;
    - trailing icon stroke 1.6; Figma: 1;
    - primary button `#6385F0` with border `#FFFFFF1A`; Figma: `#1F89FA`, no
      border (the app draws the white primary button; decision 2026-12-15);
    - secondary button border `#0000001A`; Figma: no border.
15. Title line height for 28 px titles: 36 on Paper screens and on the Paper
    sheets; 34 on the welcome card (11) and in the Figma sheet CSS. The
    Figma sheet suggests 34 may be the team's value. Confirm in Figma.
16. Borders on white buttons and dark surfaces: Paper now has 1 px
    `#0000001A` and `#FFFFFF1A`. The Figma sheet CSS has no border on its
    card and buttons. Check other Figma frames before keeping these borders.

### Things the designs do not define

1. Light mode: closed on 2026-12-25. No artboard shows it; Max chose the look
   from a mockup. See [Light set](#light-set).
2. Pressed, disabled, loading and error states for every component: buttons,
   text fields, rows, cards, tabs.
3. Text field label, helper text, error text, filled value and secure-entry
   (password) toggle.
4. Small screens (iPhone SE, 375 × 667; small Android). The step screens use
   absolute positions on an 874 px high frame; content will overlap on short
   screens. Scroll behaviour is not defined.
5. Android: status bar, navigation bar, the alert (iOS style only) and the
   keyboard.
6. Back navigation and a top bar with a title for any screen.
7. Lists with more than one row (row gap, dividers, empty list, loading).
8. Toasts, snackbars, inline banners, progress indicators and skeletons.
9. Focus order, minimum touch size for the 16 px balance link icon, and
   Dynamic Type / font scaling.
10. Contrast: opacity 0.6 on `#EBEBEB` over `#292929` and the 40 %
    placeholder are low. Not measured in this document.
11. Motion: transitions between steps and sheet entry. The onboarding
    background motion style is not decided: the mockup offers Slow drift
    (its default), Breathing, Flowing and Colour only.
12. Real icon set name. The icons are exported SVG paths, not a named
    library.
13. Sheet card gradient border: closed on 2026-12-11. The system sheet draws
    its own edge.
14. Sheet backdrop blur and tint: closed on 2026-12-11. The system sheet
    draws the dim.
15. Weight 500 appears once in Figma (`font/size/title/100`, a hidden button
    sub-label). This document keeps two weights until a visible use exists.

### Places where the designs assume something the app does not do

1. Tabs: decided on 2026-11-25. The redesign keeps the four tabs (Home,
   Credentials, Money, Agents). Still open: how the app's six current tabs
   (Wallet, Services, Identity, Settings, Convert, Scan) and their functions
   map to these four. In the design, Scan and Settings are icon buttons on
   Home.
2. Onboarding: the designs sign in with Valu email and password, then a
   device key (Face ID), then connect an account by QR scan, then accept
   credentials into a "valuid@" identity. The app creates a local profile and
   wallet from a seed. A source search found no email sign-in, "Recover
   vault", "Agents" or "Credentials" tab. Product names in copy also differ:
   "Valu Vault", "ValuMe", "Valu Verse". The real onboarding flow for the
   app is on Paper page `p-2-0` (see Authority).
3. Fonts: decided on 2026-11-25 that the app bundles Inter. Today the app
   bundles Source Sans Pro and Avenir only.
4. Theme: the app uses an MD2 light theme with a cyan primary (`#00a3ce`).
5. Blur and conic gradients need libraries or images that the app does not
   have. A drawing library for the gradient is approved (2026-11-25); the
   blur library is not decided.
6. The alert on 05 asks to enable biometrics with app-styled copy; on iOS the
   Face ID permission prompt is a system alert with its own copy.

## Maintenance

- When the Paper file changes, re-read the changed values with
  `get_computed_styles` and update the tables here in the same change.
- When Max decides an open point, move the decision into the relevant section
  and delete the open point.
