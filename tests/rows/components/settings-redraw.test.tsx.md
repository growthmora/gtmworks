file: `components/settings-redraw.test.tsx`
promise: A Settings part draws a change again with `router.refresh()` off Settings, over a page and at Settings' own address before any move inside them, and over their frame once moved inside never does: it reads the page afresh at a one-off address that is cleaned once shown, reads each later move inside Settings afresh and refreshes the page and the sidebar once Settings are left, a read the router never shows is given up and its mark taken off if shown late, the layouts alone (the sidebar's) are read at once or once Settings are left, and a part left as the person moves away reads the page reached (#3035).
promise; over the frame, the focus a part names after its change goes there once the fresh read is drawn, when only a container of it held the focus (#3142).
runtime: 1 s
also guarded by: settings-redraw.spec.ts (each kind of change at Settings' address, with no reload)
also guarded by; company-knowledge.spec.ts (Edit takes the focus back after a save at Settings' address)
decision: new (#3035)
decision, extended (#3142)
