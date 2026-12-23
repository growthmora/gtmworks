file: `settings-engine-wait.spec.ts`
promise: Settings never waits on the Engine (#898, ADR 0030): with the fake Engine holding every management read until the page has drawn and says what it reads, the plugin's one call for many reads included (#1565: Learning reads only that way), and never longer than four seconds (#971: a fixed four seconds let a loaded lane push a read past a call's five-second deadline)
promise, each load drawn inside four seconds while its reads are held, an Agent's page, its Advanced settings (#1211)
promise, Company, Models, Usage, Learning, Routines, Company knowledge and Apps each draw what gtmworks stores with a first byte under half a second (the quickest of up to three loads, each page drawn once before it is measured and each load sent once the page it leaves has had no request start or end for half a second and after a save that keeps no read a load before it left, #1565)
promise, say «Reading…» for each part the Engine backs and fill it in when its read lands, the page never has more than four Engine reads open at once, and no page opened asks the server to draw it again (#1565: an Agent's page focused its own tab, whose link prepared that same page)
promise; an Agent's page fills its About from the Engine and the server writes its `settings_opened` line.
promise, every management read is held, gtmworks's plugin's batch of reads (a POST) included, so a part whose page brought nothing of it and asks the Engine at once still says «Reading…» while the Engine is held (#3216).
runtime: 90 s
also guarded by: settings-part-queue.test.mjs (the cap of four)
also guarded by, components/settings-models-parts.test.tsx (a part's states)
decision: new
decision, extended (#3216)

## Cases

| `settings-engine-wait.spec.ts` "with every management read held until the page has drawn, each Settings page draws at once and fills in when the Engine answers" | stays | Only the whole app with a held fake Engine shows a page drawn before its Engine reads land, and how many of them a page opens at once. |
| `settings-engine-wait.spec.ts` "an open of Settings › Agents writes its settings_opened line, and the old Agent address opens its page whose About fills in" | stays | The log line is written by the server once the response has gone; only the running app writes it. An old Settings address opens the Agent page and fills in its About from the Engine (#4130). |
