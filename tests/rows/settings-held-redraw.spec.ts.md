file: `settings-held-redraw.spec.ts`
promise: Settings → Models hydrates in the language the server drew it in though the language changed while its code was on the way, nothing asking the server meanwhile, then follows the new one; a Settings part whose code is held while the page is drawn again with a changed Agent's look hydrates with no mismatch (React #418, #3035).
runtime: —
also guarded by: components/settings-lazy.test.tsx (every context a held part reads, the kept reads included)
also guarded by, settings-held-language.spec.ts (the language chosen in Your account, #3017)
decision: new (#3035)

## Cases

| `settings-held-redraw.spec.ts` "Settings → Models hydrates in the language the server drew it in, though the language was changed while its code was on the way" | stays | Only a real browser streaming the server's page with the part's chunk held back shows that the whole page waits for Models' code: past the sidebar's poll on the page's own clock nothing is asked, so it hydrates in the server's language (#3035, #2564). |
| `settings-held-redraw.spec.ts` "a Settings part hydrates with the Agents' looks it was drawn with when the page is drawn again with a changed look before its code arrives" | stays | The page drawn again from the server with a changed look while Tools' keys' chunk is held back reports no hydration mismatch (#3035). |
