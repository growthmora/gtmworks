file: `settings-about.spec.ts`
promise: #616, through the server for a Viewer: Your account's Appearance offers Light, Dark and System; System follows the device's own setting as it changes, and Light or Dark is saved to the account and stays after a reload whatever the device shows, by pointer and by keyboard.
promise: About names the version the server runs as, lists What's new from `lib/whats-new/` and `lib/whats-new.json` newest first with the earlier ones opened in place, in English and then in Arabic right to left with no sideways scroll on a phone, and opens gtmworks's license and the third-party notices as plain text from the app, which answers no other name.
runtime: —
also guarded by: components/settings-overlay.test.tsx (the same choices and page without the server)
also guarded by, theme.spec.ts (the account menu's choices across sessions and devices)
decision: new (#616)

## Cases

| `settings-about.spec.ts` "Your account holds no theme choice: the page is dark on a dark device and on a light one" | stays | Added with #616. The account's look through the server: the saved choice in the database and on the server-drawn page after a reload, and the device's own setting followed only under System, which the browser emulates. Since #3700 one English, dark test (ADR 0070). |
| `settings-about.spec.ts` "About shows the installed version, What's new from the release notes and the licenses" | stays | Added with #616. The version the running server was started as, the shipped release notes in both interface languages with the language changed through Your account, and the license files served by the app's own route. Since #3700 one English, dark test (ADR 0070). |
