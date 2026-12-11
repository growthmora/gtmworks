file: `language.spec.ts`
promise: English by default, the account language across sessions and devices, automatic content direction, and Arabic sign-in.
runtime: —
also guarded by: components/settings-overlay.test.tsx (one language save at a time)
decision: keep 2 of its 3 cases
decision; 1 moved (#218, case by case above)
decision; keeps the direction checks

## Cases

| `language.spec.ts` "390px language choice survives the previous save finishing" | moved | `components/settings-overlay.test.tsx` "while the chosen language is being saved the other choice waits, so the choice made is the one saved" (the other choice disabled while the save is on its way, one save carrying the chosen language, both choices back once it is done). Guarded already: a saved language turning the page's language and direction, after signing in again and on another device, by `language.spec.ts` "English default, account language across sessions/devices, automatic content direction and bilingual screenshots". |
| `language.spec.ts` "English default, account language across sessions/devices, automatic content direction and bilingual screenshots" | stays | Sign-in and the account across sessions and devices: the language saved to the account turns the shell right to left after signing in again and on a second device; every section's title in both languages, the sidebar's edge, Task titles on the board, in a Task's window and on Home (Tasks on the fake Engine made through the board's route, #845, #2155; the old board's Card page and the sidebar's Recent list left with it, #846) in their own direction, and the bilingual screenshots. The English/Arabic direction checks live here. |
| `language.spec.ts` "anonymous sign-in defaults to English and can render Arabic including its confirmation message" | stays | Sign-in: the signed-out screens start in English, turn right to left in Arabic, and keep the language through the reset-link request. |
