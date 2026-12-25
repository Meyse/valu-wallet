---
name: accessibility
description: Accessibility rules for the Valu Wallet redesign. Use for any work on visible UI in src/redesign/ (a new or changed screen, component, colour, text style, control, sheet, motion or gesture). Run corepack pnpm a11y before you say the work is done.
---

# Accessibility (src/redesign)

Use this skill for any work on visible UI in `src/redesign/`. Level: WCAG 2.2. The minimum
(AA) is the gate: `corepack pnpm a11y` fails below it. The target (AAA) is a warning.

The gate also runs by itself on each pull request and each push to `main`
(`.github/workflows/accessibility.yml`, the same command). A new or changed screen is not done until
`corepack pnpm a11y` passes, locally and in that workflow.

## The twelve rules

| No. | Rule | Checked by |
| --- | --- | --- |
| 1 | Text contrast with its background (minimum 4.5:1; 3:1 for text of 24 px, or 18.5 px bold, and up) | contrast test + static check (each text colour is in the table) |
| 2 | Icons that carry meaning, field borders, control outlines: 3:1 | contrast test + static check (each `Icon` colour is in the table) |
| 3 | Colour is never the only sign for selected, error, success: add an icon, a word or a shape | you (greyscale) |
| 4 | Touch area of each control: 44 x 44 pt iOS, 48 x 48 dp Android (size, or size + `hitSlop`) | static check |
| 5 | Text size: smallest 11; body 16 or 17 (target) | static check |
| 6 | Text follows the system text size: `Text` and `TextInput` come from `components/Text.js` (never from `react-native`: the app default is off); no `allowFontScaling={false}`; no `maxFontSizeMultiplier` below 2, no `fixedLines` and no `adjustsFontSizeToFit` without an `a11y-reason:` comment; all text and functions work at 200 %, nothing cut off (`minHeight`, not `height`, on anything that holds text); a sheet's content scrolls (`SheetFrame` does it; with `fit` the content brings its own `ScrollView`) | static check + you |
| 7 | Paragraph line height 1.5 x the text size (target, warning) | static check |
| 8 | Each control has a screen reader name, role and state (button, field, tab, radio) | lint + static check + you |
| 9 | Each field has a visible label that stays; the placeholder is not the label | you |
| 10 | Errors say what is wrong and how to correct it, in words, next to the field, announced (`ErrorText` in `components/Layout.js`) | you |
| 11 | Motion stops with Reduce Motion (Reanimated follows it by default; else `useReducedMotion`); a time limit can be extended | you |
| 12 | Each gesture (swipe, drag, long press, camera scan) has a visible button that does the same; a screen reader action alone is not enough | you |

The contrast numbers live in one place: `src/redesign/theme/contrastPairs.js` (`MINIMUM`,
`TARGET`, and the table of every real colour pair). The static limits are at the top of
`scripts/a11y/staticCheck.js`. Do not copy them elsewhere.

## Before you say the work is done

1. Run `corepack pnpm a11y`. It must print `Failures: 0` and exit 0. Read the target warnings for
   the files you touched.
2. Do the hand checks below for what you changed.
3. Never pass the gate by lowering a rule number, removing a pair from the table, or adding
   `a11y-reason:` without a real reason. If a rule cannot pass without a visible design change
   (a colour, a size, a new control), do not decide it yourself: report the measured value and the
   smallest correction to Max (`AGENTS.md`, "Working rules"), unless your task already says to
   make it.

## Hand checks (no tool can do these)

- Greyscale: the selected tab, a selected choice, an error and a success still read without colour.
- 200 % system text (iOS Larger Text, Android font size and display size at max): no text cut off,
  no control unreachable; avoid fixed heights on anything that holds text (use `minHeight`). At a
  larger size `components/Text.js` lifts `numberOfLines`, so a one-line text wraps: let its row grow.
  A part that cannot grow (a fixed bar, a picture letter) takes `maxFontSizeMultiplier` and/or
  `fixedLines` with an `a11y-reason:`; the gate lists them all.
  `components/Text.js` caps all text at 200 % and display text (24 and up) at 150 %. Parts side by
  side (label and value, title and badge, name and buttons, a two-column grid) stack from
  `useStacked()` (130 %): use it in the shared row or grid, never a per-screen copy, and keep the
  default size unchanged.
- Screen reader (VoiceOver, TalkBack): each name makes sense alone ("Show password", not "eye");
  the order follows the screen; headers have `accessibilityRole="header"`; state changes are read.
- Visible labels above fields; error text in words, next to the field.
- Reduce Motion on: no slide, loop or large movement; a fade is fine.
- Each gesture has a second way.
- Colours the test cannot compute: text on the onboarding gradient, on a credential card colour,
  on iOS Liquid Glass.

## Add a colour pair to the contrast test

When a screen puts a token (or a literal colour) on a background that is not in the table:

1. Add one line to `PAIRS` in `src/redesign/theme/contrastPairs.js`:
   `{fg: 'accent', bg: ['surface', 'fillSubtle'], kind: 'text', where: 'Screen: element'}`.
   `fg` is a token name or a hex, or `{color, opacity}` for a node opacity; `bg` is the layer stack,
   bottom first (a layer with alpha paints over the ones below); `kind` is `text`, `large` or
   `graphic`. The test measures each pair in the dark set, in the light set and in the light set
   inside a sheet; `set: 'light'` or `set: 'dark'` limits a pair to one.
2. Run `corepack pnpm a11y`. The static check fails on a text colour (`color` in a `Text` or
   `TextInput` style, `placeholderTextColor`) or an `Icon` colour that is no `fg` of the table, and on
   a text style `opacity` whose colour + opacity is not in the table: a raw hex or a new opacity
   needs its pair. A colour the test cannot compute (an issuer card colour) or an exempt one (a
   disabled control, WCAG 1.4.3) takes an `a11y-reason:` comment instead; the gate lists it as "not
   measured". If the contrast test fails, propose the colour change (keep the hue, move only as far
   as the minimum needs, prefer one token over many screens); once it is agreed, record it in
   `docs/accessibility/changes.md`.
