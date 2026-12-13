file: `settings-held-language.spec.ts`
promise: A Settings part loaded on its own hydrates in the language the server drew it in when the language is chosen in Your account before the part's code arrives, then follows the chosen one, with no hydration mismatch (#3017).
promise: At Settings' own address the save draws Settings afresh, so the part waits for its code in the chosen language (#3121).
runtime: —
also guarded by: first-run.spec.ts (the language chosen in Settings after first run)
also guarded by, components/settings-lazy.test.tsx (the held language, #3002)
decision: new (#3017)
decision, extended (#3121)

## Cases

| `settings-held-language.spec.ts` "a language chosen before the member note has its code changes the page with no hydration mismatch (#3017)" | stays | Only a real browser hydrating the server's streamed page shows the mismatch: the member note's chunk is held back while the language save's answer lands, then let through (#3017). |
