file: `app-history.spec.ts`
promise: An App's page on the running app (#2519), at 390 and 1440, in English and Arabic: it says who added the App and when and who last signed it in, from the Activity log's own rows; an App the main Agent gave an Agent as it was made says so and that nobody signed it in yet; an App with no row reads "Unknown"; and a Viewer who may not read a row about an Agent they are not shown is told nobody's name.
runtime: 45 s
also guarded by: `app-history.test.mjs` (the read)
decision: new

## Cases

| `app-history.spec.ts` "at 390, each App's page says who added it and who signed it in, or that it is unknown" | stays | The rows are read through the real route with the person's own session, beside the App's state a fake Engine serves, in the language the person's setting picks, at a phone's width. Since #3700 one English, dark test (ADR 0070). |
| `app-history.spec.ts` "at 1440, each App's page says who added it and who signed it in, or that it is unknown" | stays | The same journey at a desk's width: the route, the log's rows and the Engine's state only meet in the running app. Since #3700 one English, dark test (ADR 0070). |
| `app-history.spec.ts` "a reader is told only what the Activity log lets them read" | stays | What a Viewer is told is decided by the Activity log's row-level security for the Agents they are shown (permissions), which only the running app with a real session applies. |
