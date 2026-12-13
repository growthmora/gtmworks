file: `components/activity-log-read.test.tsx`
promise: The Activity log's read names the doer for an Agent as for a person: Who set to an Agent returns only the rows it wrote, never the rows a person wrote about it, with the count that matches (#3284).
runtime: 1 s
also guarded by: activity-log.spec.ts (the page's count for Who and About an Agent)
also guarded by, activity-log.test.mjs (the filters' meaning)
decision: new (#3284)
