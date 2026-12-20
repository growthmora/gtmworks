file: `web-search.spec.ts`
promise: Settings › Tools says what every Agent searches the web with (#3707, the Tools and safety slice): the backends the Engine's own picker says the Company can use now, by its row names, a backend offered once its key is given, applied by an Administrator to every Agent's profile and one Company log row per Agent written; an Agent whose profile cannot use it is named, not written
promise; a Manager is offered no picker, and the route refuses their read and their apply.
runtime: 9 s
also guarded by: web-search.test.mjs (the Engine's rows, the pick and its read-back, the apply and its log, no browser)
decision: new (#3707)

## Cases

| `web-search.spec.ts` "an Administrator applies what every Agent searches with, from the backends the Engine can use now, and each Agent written is logged" | stays | Added with #3707. Only a browser shows the picker reading the Engine's ready backends inside the web search keys' group, a key given adding its backend after a reload, the choice applied to both Agents' profiles and logged once each, the line naming how many Agents search another way, and an Agent without the key named in the alert and left as it was. |
| `web-search.spec.ts` "a Manager is offered no web search picker, and the route refuses their read and their apply" | stays | Added with #3707. Only a browser shows Settings › Tools offering a Manager no picker while the route refuses their read and their apply (403) and the Agents keep what they search with. |
