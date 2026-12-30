---
status: accepted
date: 2026-12-18
---

# One interface language, English, and one dark theme

Decided by Omar as vault decision gtmworks 0218 (with 0219, the approved layout in `design-reference-layout/`), recorded on #3700, the first ticket of the layout spec #3698.

## Context

gtmworks was built in two interface languages, English and Egyptian Arabic, and in two looks, light and dark, with a System choice that followed the device. Every screen was drawn four ways: each language in each direction, and each in light and dark. Every interface string was written twice (`AGENTS.md`: "every new interface string goes in both languages, in its area's pair of files"), every stylesheet carried right-to-left rules beside its left-to-right ones, and the browser specs walked Arabic, right-to-left and light beside English and dark.

The new layout (#3698) is designed, reviewed and measured in English and dark only. Building it in four forms would double each of its eight tickets and leave three of the four forms designed by nobody.

## Decision

1. **One interface language: English.** Every interface string is written once, in English, in its area's file `lib/messages/areas/<area>.en.json`. The Arabic catalogues go: each area's `.ar.json`, every component catalogue's Arabic half, and the Plan board Add-on's `messages/*.ar.json`. Nothing picks a language: `lib/i18n.mjs` holds the English catalogue only and `getI18n` reads no stored language.
2. **One look: dark.** The light theme's tokens go, the dark values become the only ones, and the page is drawn dark whatever the device prefers. The theme switch, the System choice and the stored preference go.
3. **Left to right only.** The page's direction is never switched: the RTL-only styles, the direction switching and the Arabic interface fonts go.
4. **No switch.** Settings shows no Language or Theme row. In their place, Your account names this ADR: AGENTS-HERMES 1.4's Theme and Interface language rows are held by it.
5. **A stored choice is read as English and dark.** A person whose stored language was Arabic, or whose theme was light or System, sees the English dark app with nothing broken; their stored value is never read again. The Plan board Add-on is no longer told a language or a theme by the gate (`x-gtmworks-language` and `x-gtmworks-theme` leave its contract).

What people write stays theirs: a message, a card, a note or a name in Arabic is shown as written, in its own direction (`dir="auto"`, `lib/bidi.tsx`), searched as Arabic (`lib/arabic-search.mjs`), and an Agent still answers in the language it is written to.

## What it replaces

- `AGENTS.md`'s rule that every new interface string goes in both languages, in its area's pair of files (#2523): a ticket now writes English only, in its area's one file.
- The Egyptian Arabic interface and its wording rule (worded as in `design-reference/`).
- The light theme and the System look (#616), with Your account's Appearance switch and Interface language choice, the account menu's theme choice, and the language choice of a person in no Company yet.

## Considered options

- **Keep Arabic and light, and build the new layout in all four forms.** Rejected by Omar (0218): it doubles every ticket of the spec and the design was never drawn in the other three forms.
- **Hide the switches and keep the catalogues and styles for later.** Rejected: an unseen form still has to be kept up by every ticket and tested by every spec, and it rots without anyone looking at it.

## Consequences

- Each later ticket of #3698 writes one language and tests one form.
- `scripts/check-i18n.mjs` and `scripts/add-messages.mjs` read and write English only; `lib/messages/areas.mjs` lists one file per area.
- The `people.language` and `people.theme` columns keep whatever an older release stored, and nothing reads them; the account functions that set them (`set_language`, `set_theme`) are dropped.
- A second language or a light theme, if ever wanted again, is a new decision and a new design, not a switch back.
- The drawings of the older screens, Arabic and light included, left the tree on 2026-12-30 (#5601); `design/README.md` names the commit that holds them. `design-reference-layout/` is the one reference in the tree, in English and dark.
