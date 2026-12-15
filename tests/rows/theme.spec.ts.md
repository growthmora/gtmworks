file: `theme.spec.ts`
promise: The device theme by default, and the saved choice across sessions and devices.
runtime: —
also guarded by: sidebar.test.mjs (the menu entries)
decision: keep 1 of its 2 cases
decision; 1 moved (#218, case by case above)

## Cases

| `theme.spec.ts` "device default, server-rendered theme and saved choice across sessions and devices" | stays | Sign-in and the account across sessions and devices: the server draws the saved theme before any script runs, System (saved as `device`, #616) follows the system, and a look chosen in Settings › Your account (the account menu until #3418) stays after signing in again and on another device. |
| `theme.spec.ts` "the sun/moon button flips the shown theme and saves it; Device follows the system again" | moved | Gone with the sun/moon button (#3418), which the sidebar's gear replaced. Guarded already: the saved look drawn by the server, after signing in again and on another device, with the light and dark backgrounds and Device following the system, by `theme.spec.ts` "device default, server-rendered theme and saved choice across sessions and devices" (the same save, from Your account); the dark colours by the compared dark screens. |
