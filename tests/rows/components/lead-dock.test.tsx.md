file: `components/lead-dock.test.tsx`
promise: Lead's dock (#3701) closes on Escape pressed anywhere on the page, and stays open while the key belongs to an open menu or dialog; it opens on Private for a person who writes, and on Team for a Company Viewer, with no Private and the reason the chat is read-only (CRITIQUE Fix 8).
runtime: —
also guarded by: role-check.spec.ts (the dock opened, typed into and closed by every Role)
decision: new (#3701)
