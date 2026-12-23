file: `components/lead-dock.test.tsx`
promise: Lead's dock (#3701) closes on Escape pressed anywhere on the page, and stays open while the key belongs to an open menu or dialog; it opens on Private for a person who writes, and on Team for a Company Viewer, with no Private (CRITIQUE Fix 8) and no line on who reads it, as the chat inside says the account is view-only (#4463).
runtime: —
also guarded by: role-check.spec.ts (the dock opened, typed into and closed by every Role)
decision: new (#3701)
