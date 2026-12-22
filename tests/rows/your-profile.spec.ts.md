file: `your-profile.spec.ts`
promise: One door into Settings (#3418): the person row opens Settings › Your profile and the gear beside it opens Settings, both named links, with no menu above them and no theme button.
promise: "More" opens Skills, Library and Usage, and opening one closes it (#3418).
promise: Your profile changes the person's own name, trimmed and never empty or over 80 characters, and the sidebar and Members show it at once (#3418).
promise: Nobody changes another person's name or photo, an Administrator included; a photo is uploaded, cropped square and shown where the initial was, one over 2 MB or not an image is refused with why, in the page and by the route, and removing it brings the initial back (#3418).
promise: Your account holds the theme, the language, the Plan board part and leaving (#3418).
runtime: —
also guarded by: person-profile.test.mjs (the name and photo rules)
also guarded by; supabase/tests/person_name_photo.sql (the own-row functions, the bucket's policies and the Plan board's people view)
also guarded by; team-chat-team.spec.ts (a changed name over a chat's messages)
also guarded by; settings-overlay.spec.ts (the gear's focus and the sections)
decision: new (#3418)

## Cases

| `your-profile.spec.ts` "the rail's You opens Your profile and Your account, and the gear opens Settings, both named" | stays | Through the page (#3701): You is a menu named for the person and their Role with Your profile and Your account, Your profile at its address and the focus given back to You, and the gear opened by the keyboard. |
| `your-profile.spec.ts` "More opens Skills, Library and Usage" | stays | Home left it by the lab: Today is the rail's first place. Each page opened from the rail's More (#3701; Inbox and Agents are the rail's own places), the menu closed after, and Usage at Settings' address. |
| `your-profile.spec.ts` "Your profile changes the person's own name, trimmed and never empty, and the sidebar shows it at once" | stays | A journey through the form, the route and the database: the trimmed name stored, the sidebar and Members drawn with it, and the route refusing a blank and a long name. |
| `your-profile.spec.ts` "nobody changes another person's name or photo, an Administrator included" | stays | The routes as an Administrator: another person's name and photo, and a request naming nobody, are refused, and the rows stay. |
| `your-profile.spec.ts` "a photo is uploaded, cropped square and shown for the initial; one too large or not an image is refused with why; removing it brings the initial back" | stays | A journey through the page, the route, the bucket and the database: the refusals said in the page and by the route, the crop square and moved by the keyboard, the photo stored, drawn and served, and the initial back once removed. |
| `your-profile.spec.ts` "Your account holds the theme and language, the Plan board part and leaving" | stays | The section's parts in the page, and the theme and language stored and drawn. Since #3700 one English, dark test (ADR 0070). |
