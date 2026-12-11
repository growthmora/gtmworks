file: `hydration-lag.spec.ts`
promise: The board, Settings and the Plan board hydrate with no React error, however late the rows of their page's flight data arrive (#2392).
runtime: 15 s

## Cases

| `hydration-lag.spec.ts` "the board hydrates with no error however late the rows of its page arrive" | stays | A lagging network is a timing no other spec makes: a proxy of the spec's own holds the page's HTML back at every second row of its flight data, so the browser runs the page's scripts before the Shell's row (an async server component) has arrived. React then drew the workspace div again and failed with #418 (the app drew `div[data-workspace]` around `<Shell/>`, whose direct child was that pending row). The fixture fails the test on the error the page reports. |
| `hydration-lag.spec.ts` "Settings, with its parts streaming in hydrates with no error however late the rows of its page arrive" | stays | The same sweep over Settings › Models, whose parts stream in through Suspense. |
| `hydration-lag.spec.ts` "the Plan board hydrates with no error however late the rows of its page arrive" | stays | The same sweep over the Plan board's page. |
