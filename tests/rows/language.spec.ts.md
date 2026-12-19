file: `language.spec.ts`
promise: The interface is English and left to right on every section, with every section titled; what people write keeps its own direction: an Arabic Task title reads right to left on the board, in its window and on Home, beside an English one (ADR 0070).
runtime: —
also guarded by: components/conversation.test.tsx (a message in the other script keeps its own direction)
decision: keep 2 of its 3 cases
decision; 1 moved (#218, case by case above)
decision; keeps the direction checks
decision, changed (#3700): English only; the account language and the Arabic sign-in cases went with the language switch (ADR 0070)

## Cases

| `language.spec.ts` "390px language choice survives the previous save finishing" | moved | `components/settings-overlay.test.tsx` "while the chosen language is being saved the other choice waits, so the choice made is the one saved" (the other choice disabled while the save is on its way, one save carrying the chosen language, both choices back once it is done). Guarded already: a saved language turning the page's language and direction, after signing in again and on another device, by `language.spec.ts` "English default, account language across sessions/devices, automatic content direction and bilingual screenshots". Both went with the language switch (#3700, ADR 0070). |
| `language.spec.ts` "English default, account language across sessions/devices, automatic content direction and bilingual screenshots" | removed | #3700 (ADR 0070): no language is saved to the account. Its English half, every section's title, the sidebar's edge, Task titles in their own direction on the board, in a Task's window and on Home, and the screenshots, stays in `language.spec.ts` "English and left to right, every section titled, and a Task title in Arabic keeps its own direction, with screenshots". Since #3700 one English, dark test (ADR 0070). |
| `language.spec.ts` "English and left to right, every section titled, and a Task title in Arabic keeps its own direction, with screenshots" | stays | Sign-in and the whole shell: every section's title, the sidebar at the left edge at 1440 and 390, the board's columns left to right, and an Arabic Task title right to left beside an English one on the board, in a Task's window and on Home (Tasks on the fake Engine made through the board's route, #845, #2155). The content direction checks live here (#3700). Changed (#3706): Inbox's title says what is there, Waiting on you or Inbox. |
| `language.spec.ts` "anonymous sign-in defaults to English and can render Arabic including its confirmation message" | removed | #3700: the Arabic interface, right-to-left layout and light theme are gone (ADR 0070), so there is nothing of its own left to prove. |
