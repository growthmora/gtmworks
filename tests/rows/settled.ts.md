file: `settled.ts`
promise: browser and component helper: wait for a region that reads to say it settled (`aria-busy="false"`), failing with the region's name when it never does or never says it reads at all (#2752)
promise, and a locator is read again when its element leaves the page, so a server stand-in replaced once hydrated is never waited on in its place (#3232)
runtime: —
also guarded by: components/settled-regions.test.tsx
decision: helper
decision, new (#2752)
decision, extended (#3232)
