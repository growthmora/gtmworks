file: `company-effort.test.mjs`
promise: The Company default thinking level is Low, Medium or High (#3986), Medium until chosen, and unread without a row.
promise: gtmworks writes the Company default into a profile it makes itself, and a level outside the three choices is not written.
runtime: 0.1 s
also guarded by: supabase/migrations/20270729039860_company_default_effort.verify.sql (the column, choices and Owner-only function)
also guarded by; components/settings-models.test.tsx (the Owner's choice and the fact look)
decision: new (#3986)
