file: `design-components.spec.ts`
promise: Every component `DESIGN.md` names is drawn with its values: background, text colour, radius, padding, height, shadow and font, read from the computed styles where a screen of the seed draws it at 1440, in English and the one dark theme (ADR 0070), and the hover of a button and a navigation item; a component with no place on a screen fails.
runtime: —
also guarded by: design-values.test.mjs (the tokens and the stylesheets)
decision: new (#808)
decision, extended (#2920)
decision, narrowed (#3700): one interface language and one theme (ADR 0070), so one test measures every component

## Cases

| `design-components.spec.ts` "every component DESIGN.md names has a place on a screen, and only those" | stays | A component added to `DESIGN.md` is checked from the day it is named (#808). |
| `design-components.spec.ts` "every component is drawn with DESIGN.md's values" | stays | A card has the design system's values, read from the page, never a picture (#805, #808), in the English and dark interface that is the only one (#3700, ADR 0070). |
| `design-components.spec.ts` "every component is drawn with DESIGN.md's values in en, light" | removed | #3700: one interface language, English, and one theme, dark (ADR 0070); `design-components.spec.ts` "every component is drawn with DESIGN.md's values" keeps the proof. |
| `design-components.spec.ts` "every component is drawn with DESIGN.md's values in en, dark" | removed | #3700: with one language and one theme there is one test, the one above, named without them. Since #3700 one English, dark test (ADR 0070). |
| `design-components.spec.ts` "every component is drawn with DESIGN.md's values in ar, light" | removed | #3700: one interface language, English, and one theme, dark (ADR 0070); `design-components.spec.ts` "every component is drawn with DESIGN.md's values" keeps the proof. |
| `design-components.spec.ts` "every component is drawn with DESIGN.md's values in ar, dark" | removed | #3700: one interface language, English, and one theme, dark (ADR 0070); `design-components.spec.ts` "every component is drawn with DESIGN.md's values" keeps the proof. |
