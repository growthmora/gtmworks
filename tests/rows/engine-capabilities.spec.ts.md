file: `engine-capabilities.spec.ts`
promise: Settings › Everything the Engine can do lists the Engine's 102 capabilities under eight headings, each saying where it lives in gtmworks; every row is shown at its home or held with its decision (ADR 0074 included), a search narrows the list, and a row opens its home for a Role that may open it (#3707).
runtime: 30 s
also guarded by: engine-capabilities.test.mjs (the list, its homes and its search, no browser)
decision: new (#3707)

## Cases

| `engine-capabilities.spec.ts` "a Manager finds a capability, reads where it lives, and opens its home" | stays | Added with #3707; extended with the closing slice: the page as a Manager draws it: the count, the headings, a held row (Browser toolset, ADR 0042) and a closing-slice row held by ADR 0074, the newly shown Quick commands row opening the Agent's Settings tab, a home the Manager may not open named with no link, and the search narrowing to Archive idle conversations, whose link opens the main Agent's Settings tab at its Conversations heading. |
| `engine-capabilities.spec.ts` "a search that finds nothing says so; a Viewer is not offered the page" | stays | Added with #3707. The no-match note, and a Viewer sent to the page's address opening another section, as Settings keeps the Company's pages from a Viewer. |
