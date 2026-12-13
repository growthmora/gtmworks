file: `components/settings-lazy.test.tsx`
promise: A settings part loaded on demand whose code arrives after the interface language changed hydrates in the language the server drew it in, then takes the new one, with no mismatch reported (React #418, #3002).
promise; the same for the Agents' looks and the parts' kept reads when the page is drawn again before its code arrives (#3035).
runtime: 1 s
also guarded by: first-run.spec.ts and every spec that chooses a language in Your account (tests/choose-language.ts)
decision: new
decision, extended (#3035)
