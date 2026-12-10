file: `framing.spec.ts`
promise: No other site frames gtmworks or its Plan board (#1954): through the real web server, a page, an API route, a file, the manifest, the sign-in page, a missing page and the Plan board Add-on's page, API and missing page through the gate each carry `Content-Security-Policy: frame-ancestors 'self'` and `X-Frame-Options: SAMEORIGIN`; a page of another origin of the same site that frames a signed-in person's gtmworks page or Plan board page has it answered as that person and shown nothing.
runtime: 10 s
also guarded by: frame-ancestors.test.mjs (each way a head is written)
also guarded by, plan-board.spec.ts (gtmworks's own frame still opens the board)
decision: new (#1954)

## Cases
| `framing.spec.ts` "every response gtmworks serves refuses frames from another site: a page, an API route, a file and the Plan board through its gate" | stays | Next writes each kind of response its own way, and the Add-on's answer is passed on by the gate: only the real web server shows every one carries the refusal. |
| `framing.spec.ts` "a page of another origin cannot frame a gtmworks page: the frame stays empty" | stays | Refusing the frame is the browser's: only a real browser shows the frame stays empty. |
| `framing.spec.ts` "a page of another origin cannot frame a Plan board page: the frame stays empty" | stays | As above, for the Add-on's page through the gate. |
| `framing.spec.ts` "a page of another origin frames a Plan card's embed and sees the card, and frames nothing else of the Plan board (#1789)" | stays | Opening the one page to a foreign frame is the browser's reading of both programs' policies, and the page holds no Shell. |
