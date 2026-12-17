file: `design-values.test.mjs`
promise: The design system's values hold as values (#808): `DESIGN.md`'s front matter names every token `app/tokens.css` carries, its six motion tokens included, with the same value in light and dark (`-dark`) and no other, its Paperclip colours, radii, fonts, stage tones, shadows and Agent face colours are the ones `components/paperclip/theme.css`, Tailwind's theme and `lib/agent-look.ts` carry, every component refers only to values it names, and no stylesheet under `app/` writes a colour, shadow, radius, font size, family or weight that is not a token past the listed exceptions, which only shrink.
promise: The HTML the server writes itself (the Engine dashboard's refusal page and its way back) takes its values from `lib/design-tokens.mjs`, which is the front matter as `scripts/design-tokens.mjs` writes it, and writes no raw colour.
promise: The design is kept in parts (ADR 0054, #2524): each part (`DESIGN.md` and the Plan board's files under `addons/plan-board/`) keeps only its own names, no name is in two parts, and every component refers only to values the parts name.
promise: `DESIGN.md` no longer forbids raising the JavaScript budget, which was removed (vault decision 0024, #3677).
runtime: 0.2 s
also guarded by: design-components.spec.ts (the components as drawn)
decision: new (#808)
decision; holds the motion tokens (#1293)
