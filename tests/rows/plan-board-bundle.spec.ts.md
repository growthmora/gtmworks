file: `plan-board-bundle.spec.ts`
promise: In the browser, a board page's one bundled script wires every control after a chunk that failed to load: a Search page whose saved searches are refused still says it is wired and opens its account menu, the failure reported as the page's error (#3452).
runtime: 20 s
also guarded by: plan-board-addon.test.mjs (the order the bundle runs the page's modules in)
decision: new (#3452)

## Cases
| `plan-board-bundle.spec.ts` "a Search page whose saved searches fail to load still wires its menus (#3452)" | stays | A chunk refused on the network and the page's own error are the browser's. |
