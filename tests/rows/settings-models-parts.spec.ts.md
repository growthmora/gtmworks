file: `settings-models-parts.spec.ts`
promise: Settings → Models opens at once with the Engine's sign-in read held ten seconds: speech-to-text fills in, the Providers list and the model choices (whose offers read the same accounts) say «Reading…» until the read lands, in English and Arabic at 1440 and 390 (each picture of the loading part is attached to the report)
promise; a part whose read then fails keeps its last good read and says it is being read again, and with no good read shows its own line while the others stay (#791, ADR 0030).
promise: The image backend (#1131) shows the Engine's ChatGPT sign-in row, applies it to every Agent, and says what would add one when the Company has none.
promise: The side jobs (#1262) are the ones the Engine describes, a made-up one too: an Administrator applies a model to one, the profile holds it read back after a reload, the others stay the Engine's and unwritten, the Activity log holds the Administrator and each key's value before and after, the route refuses a side job's key and address both as a side job and as an Advanced setting, and a Manager reads it with no control and is refused by the route.
runtime: 65 s
also guarded by: components/settings-models-parts.test.tsx (each part's states)
also guarded by, image-provider.test.mjs (the Engine route and the apply)
also guarded by, side-jobs.test.mjs (the side jobs' apply)
decision: new
decision, extended (#2939): the fake Engine now starts with gtmworks's plugin, so this file says it reads an Engine without it, part by part.
decision, extended (#2720): a row's head is clicked once React has hydrated it (tests/hydrated.ts); a click before then was lost and the row stayed closed.

## Cases

| `settings-models-parts.spec.ts` "with the sign-in read held, the section opens at once and the other parts fill in (1440)" | stays | Only the app with a fake Engine holding one read shows the parts arriving on their own; each language and width keeps its picture of the loading part. Since #3700 one English, dark test (ADR 0070). |
| `settings-models-parts.spec.ts` "with the sign-in read held, the section opens at once and the other parts fill in (390)" | stays | Only the app with a fake Engine holding one read shows the parts arriving on their own; each language and width keeps its picture of the loading part. Since #3700 one English, dark test (ADR 0070). |
| `settings-models-parts.spec.ts` "with the sign-in read held, the section opens at once and the other parts fill in (ar, 1440)" | removed | #3700: one interface language, English, and one theme, dark (ADR 0070); `settings-models-parts.spec.ts` "with the sign-in read held, the section opens at once and the other parts fill in (1440)" keeps the proof. |
| `settings-models-parts.spec.ts` "with the sign-in read held, the section opens at once and the other parts fill in (ar, 390)" | removed | #3700: one interface language, English, and one theme, dark (ADR 0070); `settings-models-parts.spec.ts` "with the sign-in read held, the section opens at once and the other parts fill in (390)" keeps the proof. |
| `settings-models-parts.spec.ts` "a part whose read fails keeps its last good read and says it is read again; with none it shows its own line" | stays | The kept read lives in the browser's memory for a visit: only moving between sections in one visit, then a reload, shows both sides. |
| `settings-models-parts.spec.ts` "the models screen says what makes the Company's images and applies the ChatGPT sign-in to every Agent" | stays | Added with #1131. The Engine's own row, the apply through the real route, and the no-backend line only together on the app; the fake Engine answers the image backend routes. |
| `settings-models-parts.spec.ts` "an Administrator picks a model for a side job the Engine describes, every Agent holds it, and the route refuses the rest" | stays | Added with #1262. The Engine's description, the apply through the real route, the Activity log row in the database and a Manager's refusal only together on the app. |
