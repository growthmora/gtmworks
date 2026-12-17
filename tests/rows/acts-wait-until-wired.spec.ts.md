file: `acts-wait-until-wired.spec.ts`
promise: A press made as soon as a server-drawn control shows, before the page's scripts have wired it, waits for them and takes effect, with nothing in the spec asking for it (#3226): a Settings › Models row's head clicked with the page's scripts held opens the row once they arrive (#2720, #3271, #3275), and a Plan board top-bar button pressed with the chunk that holds page/menus.js (built/common.js, #3452) held opens its menu once it arrives (#3091).
runtime: —
also guarded by: hydrated.test.mjs (no spec waits for a control's handlers itself)
decision: new (#3226)

## Cases

| `acts-wait-until-wired.spec.ts` "a Settings › Models row's head clicked as the page shows, before its scripts arrive, opens the row" | stays | A real browser holding the page's scripts is the only place a press can meet a control the server drew before React hydrated it (#3226). |
| `acts-wait-until-wired.spec.ts` "a Plan board top-bar menu pressed as the board shows, before its menus' module arrives, opens" | stays | A real browser holding the Plan board's module is the only place a press can meet a top-bar button before page/menus.js wired it (#3226); it holds built/common.js, the chunk menus.js is bundled into (#3673). |
