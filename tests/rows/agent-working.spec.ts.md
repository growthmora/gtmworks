file: `agent-working.spec.ts`
promise: An Agent's Settings tab has Personality and context (#3707, the Models slice): an Administrator picks its personality from none and the presets fit for work, its time zone from the Engine's own list, whether and when it compresses a long chat, how long it reuses the start of its prompt, the longest tool output it reads and the loop stop, each the Engine's own key of the Agent's profile, read back after a reload and one Company log row per change
promise; a personality given another way is drawn as its own choice, a Manager and a Viewer read every value with no control to change it, a direct request from either is refused, and a value outside the Engine's bounds is refused for an Administrator too.
runtime: 8 s
also guarded by: engine-settings.test.mjs (the keys written and their bounds checked, no browser)
decision: new (#3707)

## Cases

| `agent-working.spec.ts` "an Administrator sets an Agent's personality, time zone and context settings, the Engine keeps each, and each is logged once" | stays | Added with #3707. Only a browser shows the Engine's defaults on a fresh profile, a personality picked from its seven choices, a time zone from the Engine's list, each context setting written as it changes, compression off holding its threshold unchangeable, the values read back after a reload, and one log row per change. |
| `agent-working.spec.ts` "a personality given another way is drawn as its own choice; a Manager and a Viewer read every value and change nothing" | stays | Added with #3707. Only a browser shows a personality the profile holds outside the offered seven drawn as its own checked choice with where it came from, every control disabled for a Manager and a Viewer with the note saying who changes them, while the route refuses their write (403) and an Administrator's value outside the Engine's bounds (400), and the Engine keeps what it held. |
