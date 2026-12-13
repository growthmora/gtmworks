file: `voice-preferences.test.mjs`
promise: A Member's own voice preferences (#1481): the approved design's choices (30 s to 5 minutes, a 0.5 to 2.5 s pause, None, Soft tick or Low hum)
promise, an empty value as no override so the Agent profile's value holds, a value the design does not offer refused whole, a `people` row read as its overrides, and a failed read of it as no preferences at all, so no choice is drawn to save over unread ones.
promise: Two sets of preferences are the same when their three choices are (#3121).
runtime: 0.1 s
also guarded by: components/your-voice.test.tsx (the page)
also guarded by; dictation.spec.ts (the override on the app)
also guarded by; supabase/tests/person_voice.sql (the database)
decision: new
decision, extended (#3121)
