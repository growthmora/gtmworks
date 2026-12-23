file: `plan-board-leaving.spec.ts`
promise: What a person changed on a Plan board is saved when they leave it at once (#4226)
promise, in the browser on a line made slow: a change on its way, a file with an Arabic name and another card's change behind it are all saved after the person opened another page of gtmworks; the Kanban tab waits for what is on its way; and a reload asks before it takes anything unsaved with it.
runtime: 25 s
also guarded by: plan-board-lost-write.test.mjs (a write never answered), plan-board-cut-writes.test.mjs (a write whose answer was cut)
decision: new (#4226)

## Cases
| `plan-board-leaving.spec.ts` "changes made just before going to another page of gtmworks are saved, a file among them (#4226)" | stays | New (#4226): the board's frame is taken off gtmworks's page by the real router, and what waited is read back from the store. |
| `plan-board-leaving.spec.ts` "the Kanban tab waits for a change on its way, and closing or reloading the page asks first (#4226)" | stays | New (#4226): the browser's own question and a whole page opened in place of this one, which no unit test has. |
| `plan-board-leaving.spec.ts` "the browser is asked to hold the page back only while something is unsaved (#4301)" | stays | New (#4301): the listeners are counted on gtmworks's own page, in the browser, before, during and after a save held on its way. |
