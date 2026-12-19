file: `components/sidebar-nav.test.tsx`
promise: Settings entries in the sidebar (#1826, #2062): Recurring tasks after Marketing board and Company knowledge after Activity log are main entries at 1440 and in the 390 drawer, shown only to the Roles that may open their Settings pages (their labels from both catalogues, the Arabic one drawn too)
promise, remembering the page they were opened from, and marked current while that Settings page is open and on no other section.
runtime: —
also guarded by: settings-routines.spec.ts and company-knowledge.spec.ts (the press and its return in the whole app)
decision: new (#1826)
decision, the rail's More (#3701): on a phone the tab bar's More lists Numbers first, the rail's place the tab bar has no room for
decision, Company knowledge (#2062)
