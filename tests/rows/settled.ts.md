file: `settled.ts`
promise: browser and component helper: wait for a region that reads to say it settled (`aria-busy="false"`), failing with the region's name when it never does or never says it reads at all (#2752); a locator is read again when its element leaves the page, so a server stand-in replaced at hydration is not waited on (#3232)
runtime: —
also guarded by: components/settled-regions.test.tsx
decision: helper
decision, new (#2752)
