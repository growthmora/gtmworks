file: `components/settings-redraw.test.tsx`
promise: A Settings part draws a change again with `router.refresh()` off Settings and over a page, and over Settings' own frame never does once moved inside them (loaded at their address and not yet moved, it does, as a fresh read there draws the whole overlay anew, #3144): it reads the page afresh at a one-off address that is cleaned once shown, reads each later move inside Settings afresh and refreshes the page and the sidebar once Settings are left, and a part left as the person moves away reads the page reached (#3035).
runtime: 1 s
also guarded by: settings-redraw.spec.ts (each kind of change at Settings' address, with no reload)
decision: new (#3035)
