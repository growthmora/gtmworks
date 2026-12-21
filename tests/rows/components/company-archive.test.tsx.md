file: `components/company-archive.test.tsx`
promise: The Company auto-archive control reads every Agent's choice, says "2 Agents are set differently", saves After 12 hours through the settings route and shows the saved value and toast (#3912); a Manager reads it disabled with its line and sends no save.
runtime: 1.5 s
also guarded by: company-archive.spec.ts (the same on the app and the Engine sweep)
also guarded by; company-archive.test.mjs (the service)
decision: new
