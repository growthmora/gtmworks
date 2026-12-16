file: `settings-own-choices.spec.ts`
promise: A person's own language, look and Your voice choice made in Settings at their own address, after a move inside them, are drawn with no reload of the page: the language changes Settings' words, the page's `lang` and `dir` at once, in both languages, and the sidebar once Settings close; the look is the page's at once; a voice choice is kept and shown again when its section is reached again. Opened over a page, and at the address before any move, all three still show (#3121).
runtime: —
also guarded by: settings-redraw.spec.ts (the other Settings changes drawn with no reload, #3035)
also guarded by, components/your-voice.test.tsx (Your voice shows the preferences it is drawn again with)
also guarded by, settings-held-language.spec.ts (a language chosen before a part's code arrives, #3017)
decision: new (#3121)

## Cases

| `settings-own-choices.spec.ts` "a language chosen in Your account at Settings' address, en to ar, changes the page's language and direction with no reload" | stays | Only Next's router in a real browser loads the whole page again when a save revalidates the layout at Settings' own address after a move inside them; the case fails on the revalidation (#3121). |
| `settings-own-choices.spec.ts` "a language chosen in Your account at Settings' address, ar to en, changes the page's language and direction with no reload" | stays | The same from Arabic, so the direction is proved both ways (#3121). |
| `settings-own-choices.spec.ts` "a look chosen in Your account at Settings' address is the page's look at once, with no reload" | stays | The look is the root layout's `data-theme`, which the page cannot read again there: Settings set it (#3121). |
| `settings-own-choices.spec.ts` "a Your voice choice at Settings' address is kept, shown again when the section is reached again, with no reload" | stays | The section the router kept from before the save is drawn first and the fresh read after: Your voice follows it (#3121). Its frames come late, so a move read a frame after its press rather than with it fails the case (#3529). |
| `settings-own-choices.spec.ts` "opened over a page, and at Settings' address before any move, a language, a look and a voice choice still show, with no reload" | stays | The guard that the saves no longer revalidating leaves the other places drawn: over a page the sidebar follows at once (#3121). |
