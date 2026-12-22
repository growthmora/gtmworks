file: `components/company-details-reader.test.tsx`
promise: In Settings › Company a Member who is not an Administrator reads the short name, website, description and Company-wide AI as facts, with no field, switch or button; an Administrator changes them in the same place (#4087, ADR 0073).
runtime: 1 s
also guarded by: settings-overlay.spec.ts (what each Role sees of Settings)
decision: new (#4087)
