file: `settings-held-redraw.spec.ts`
promise: Settings → Models hydrates as the server drew it while its code was on the way, nothing asking the server meanwhile; a Settings part whose code is held while the page is drawn again with a changed Agent's look hydrates with no mismatch (React #418, #3035).
runtime: —
also guarded by: components/settings-lazy.test.tsx (every context a held part reads, the kept reads included)
decision: new (#3035)
decision, changed (#3700): the Models case no longer changes the interface language, which is English only (ADR 0070)

## Cases

| `settings-held-redraw.spec.ts` "Settings → Models hydrates in the language the server drew it in, though the language was changed while its code was on the way" | removed | #3700 (ADR 0070): no language changes while the code is on the way. What else it proved stays in `settings-held-redraw.spec.ts` "Settings → Models hydrates as the server drew it, and nothing asks the server while its code is on the way". Since #3700 one English, dark test (ADR 0070). |
| `settings-held-redraw.spec.ts` "Settings → Models hydrates as the server drew it, and nothing asks the server while its code is on the way" | stays | Only a real browser streaming the server's page with the part's chunk held back shows that the whole page waits for Models' code: past the sidebar's poll on the page's own clock nothing is asked, and it hydrates with no mismatch (#3035, #2564, #3700). |
| `settings-held-redraw.spec.ts` "a Settings part hydrates with the Agents' looks it was drawn with when the page is drawn again with a changed look before its code arrives" | stays | The page drawn again from the server with a changed look while Tools' keys' chunk is held back reports no hydration mismatch (#3035). |
