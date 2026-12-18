file: `settings-own-choices.spec.ts`
promise: A person's own Your voice choice made in Settings at their own address, after a move inside them, is drawn with no reload of the page, kept and shown again when its section is reached again. Opened over a page, and at the address before any move, it still shows, and Your account says the theme and the language are held, with no switch for either (#3121, #3700).
runtime: —
also guarded by: settings-redraw.spec.ts (the other Settings changes drawn with no reload, #3035)
also guarded by, components/your-voice.test.tsx (Your voice shows the preferences it is drawn again with)
decision: new (#3121)
decision, changed (#3700): the language and look cases went with their switches (ADR 0070)

## Cases

| `settings-own-choices.spec.ts` "a language chosen in Your account at Settings' address, en to ar, changes the page's language and direction with no reload" | removed | #3700: the Arabic interface, right-to-left layout and light theme are gone (ADR 0070), so there is nothing of its own left to prove. |
| `settings-own-choices.spec.ts` "a language chosen in Your account at Settings' address, ar to en, changes the page's language and direction with no reload" | removed | #3700: the Arabic interface, right-to-left layout and light theme are gone (ADR 0070), so there is nothing of its own left to prove. |
| `settings-own-choices.spec.ts` "a look chosen in Your account at Settings' address is the page's look at once, with no reload" | removed | #3700: the Arabic interface, right-to-left layout and light theme are gone (ADR 0070), so there is nothing of its own left to prove. |
| `settings-own-choices.spec.ts` "a Your voice choice at Settings' address is kept, shown again when the section is reached again, with no reload" | stays | The section the router kept from before the save is drawn first and the fresh read after: Your voice follows it (#3121). Its frames come late, so a move read a frame after its press rather than with it fails the case (#3529). |
| `settings-own-choices.spec.ts` "opened over a page, and at Settings' address before any move, a language, a look and a voice choice still show, with no reload" | removed | #3700 (ADR 0070): the language and look choices are gone; its voice choice and Your account stay guarded by the case below.|
| `settings-own-choices.spec.ts` "opened over a page, and at Settings' address before any move, Your account holds the theme and language and a voice choice still shows, with no reload" | stays | The guard that a save drawn with no reload leaves the other places drawn, over a page and at the address before any move; Your account says the theme and the language are held, with no switch (#3121, #3700). |
