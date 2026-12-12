file: `hydration-lag.spec.ts`
promise: The board, Settings (also its Models section) and the Plan board hydrate with no React error, however late any row of their page's flight data arrives (#2392).
promise: On Next 16, which sends a page's ready rows in one script, the page is cut before each of its scripts instead, its code and its flight row alike (#2886).
runtime: 20 s
also guarded by: —
decision: new (#2392)
decision, extended (#2886): the cut places follow Next 16's one flight script.

## Cases

| `hydration-lag.spec.ts` "the board hydrates with no error however late the rows of its page arrive" | stays | A lagging network is a timing no other spec makes: a proxy of the spec's own holds the page's HTML back at each row of its flight data in turn, so the browser runs the page's scripts before the Shell's row (an async server component) has arrived. React then drew the workspace div again and failed with #418 (the app drew `div[data-workspace]` around `<Shell/>`, whose direct child was that pending row). The fixture fails the test on the error the page reports. |
| `hydration-lag.spec.ts` "Settings hydrates with no error however late the rows of its page arrive" | stays | The same sweep over Settings, whose overlay is a parallel route drawn with the page. |
| `hydration-lag.spec.ts` "Settings › Models, with its parts streaming in hydrates with no error however late the rows of its page arrive" | stays | The same sweep over Settings › Models, whose parts stream in through Suspense. |
| `hydration-lag.spec.ts` "the Plan board hydrates with no error however late the rows of its page arrive" | stays | The same sweep over the Plan board's page. |
