file: `agent-safety.spec.ts`
promise: An Agent's Tools tab says how it asks first and what it keeps away from (#3707, the Tools and safety slice): an Administrator sets the approval mode (Never ask confirmed first), the commands it never runs, what a Routine does with a risky step and nobody there, when it stops after refusals, hiding secrets in what it writes and the sites it never opens, each the Engine's own key of the Agent's profile, read back after a reload and one Company log row per change
promise; a Manager and a Viewer read every value with no control to change it, a direct request from either is refused, and the approval and security keys the tab does not draw are refused for an Administrator too.
runtime: 10 s
also guarded by: engine-settings.test.mjs (the keys written, the lists checked and every other approval and security key refused, no browser)
decision: new (#3707)

## Cases

| `agent-safety.spec.ts` "an Administrator sets how an Agent asks first and what it keeps away from, the Engine keeps each, and each is logged once" | stays | Added with #3707. Only a browser shows the Engine's defaults on a fresh profile, Never ask held behind its question, a list item added, refused when repeated and removed, a value that is not a site refused under its field, the list and its switch saved as one, the values read back after a reload, and one log row per change with a list logged as its items. |
| `agent-safety.spec.ts` "a Manager and a Viewer read how an Agent asks first and change nothing; every other approval and security key is refused, whoever asks" | stays | Added with #3707. Only a browser shows the values an Administrator set reaching a Manager and a Viewer with every control disabled or absent and the note saying who changes them, while the route refuses their write (403), an Administrator's write of a key the tab does not draw (403) and a list with an item twice (400), and the Engine keeps what it held. |
