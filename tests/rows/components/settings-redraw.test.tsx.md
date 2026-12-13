file: `components/settings-redraw.test.tsx`
promise: A Settings part draws a change again with `router.refresh()` off Settings and over a page, and over Settings' own frame never does: it reads the page afresh at a one-off address that is cleaned once shown, reads each later move inside Settings afresh and refreshes the page and the sidebar once Settings are left, a part left as the person moves away reads the page reached (#3035), and a part drawn anew by a fresh read over the frame keeps what it held while one drawn later starts again (#3143).
runtime: 1 s
also guarded by: settings-redraw.spec.ts (each kind of change at Settings' address, with no reload)
decision: new (#3035); extended (#3143)
