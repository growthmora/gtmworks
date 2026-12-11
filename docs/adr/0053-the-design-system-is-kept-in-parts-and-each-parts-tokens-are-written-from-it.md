---
status: accepted
date: 2026-12-10
---

# The design system is kept in parts, and each part's tokens are written from it

Omar's «موافق يلا اولوية قصوي» (2026-12-10, decision 0166, #2524): the files every ticket edits get a file or a line
per entry. This is the design system's share of that.

## Context

- `DESIGN.md` held one front matter of 435 colours, 47 type entries, radii, spacing, shadows, motion and 47 components, of
  which 370 lines were the Plan board's `pb-` set and its `plan-board-` components. Every Plan board ticket that changed
  a look edited that one file, and so did the tickets on other screens.
- Two files were written from that front matter and committed: `lib/design-tokens.mjs` ("never edit", #808) and the
  Plan board's `addons/plan-board/public/tokens.css` and `label-colours.mjs` (`scripts/plan-board-tokens.mjs`). A
  Plan board token changed `DESIGN.md`, `lib/design-tokens.mjs` (every token, in one JSON block), `tokens.css` and the
  generator, in four places a person wrote only one of. A test merge of the open pull requests found `DESIGN.md` in 2 of
  4 that conflicted, and the generated token files in the rest; parallel Plan board tickets each merged `main` 4 to 6
  times, a full CI each.

## Decision

1. **`DESIGN.md` keeps the shared system**: the colours, type, spacing, radii, shadows and motion every screen draws
   with, and the rules that hold everywhere. **A screen or Add-on keeps its own part**, a file of the same shape (a front
   matter of the same sections, then its rules), linked from `DESIGN.md`'s "Parts". The Plan board's part is
   `addons/plan-board/DESIGN.md`, with `addons/plan-board/design/card.md`, `home.md` and `views.md`: its `pb-` tokens and
   `plan-board-` components, one file per area (the board, the open card, the home and settings screens, the views and
   labels), and its rules (its map's ground). A file of the Add-on is held to 600 lines (`tests/plan-board-shape.test.mjs`,
   #1701), and the part was split to keep that guard whole. The list of parts is `lib/design-parts.mjs`; a name lives in one part, and a name two parts both keep is an error
   (`readDesign`). A ticket on one screen edits that screen's part only.
2. **Each part's generated output is written from that part, one file per part, and committed.** `lib/design-tokens.mjs`
   is the shared front matter only; `addons/plan-board/public/tokens.css` and `label-colours.mjs` are written from the
   Plan board's part, with the shared values it reads (`gw-` names). A change to one screen's tokens rewrites that
   screen's output and no other.
3. **The checks read the new layout**: `tests/design-values.test.mjs` holds each part to its own names and the shared
   file to none of a part's; `tests/design-components.ts` reads the components of all parts as one design;
   `scripts/plan-board-tokens.mjs check` reads the shared file and the Plan board's part. The product looks exactly the
   same: the same names carry the same values (every section of the front matters, merged, equals the one file's).

## Why committed, one file per part, and not "generated at build time and not committed"

- The Plan board's image holds only its own folder and is built by its own workflow (ADR 0045): `tokens.css` has to
  be in that folder when it is built, and the image build has no `DESIGN.md` to read. Writing it at build time would
  give the Add-on's image build a step that reaches into the repo's root, which is the coupling the Add-on was made to
  avoid.
- `lib/design-tokens.mjs` is imported by the server's own code at run time, in the image, where `DESIGN.md` and the
  YAML reader are not. A build step would have to run before the dev server, `vitest`, `tsc`, `knip`, the Docker build
  and every test that imports it; one that is forgotten fails with "cannot find module" far from its cause.
- A committed file stays reviewable (the pull request shows the value that changed) and `check` still fails a stale one.
- The conflict this removes is the shared one. Each generated custom property is on its own line, so two tickets on
  different screens' tokens change different files, and two on one screen change different lines of one file; a
  generated file is rewritten by `write`, so a merge that does conflict is settled by running `write` again, never by
  hand.

## Consequences

- A ticket on a screen with no part of its own still edits `DESIGN.md`. When a screen gets enough tickets to conflict,
  its tokens move to a part of its own the way the Plan board's did: a file, an entry in `lib/design-parts.mjs`, its
  line in `DESIGN.md`'s "Parts", its prefix in `tests/design-values.test.mjs`.
- Tickets on the Plan board's own screens still share `scripts/plan-board-tokens.mjs`, which lists every `--pb-` property
  in one array, and the generated `tokens.css`; the dispatcher's one live ticket per area (decision 0166) is what keeps
  those apart. Splitting that list by area is a later step if that stops being enough.
