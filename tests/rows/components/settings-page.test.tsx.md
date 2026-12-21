file: `components/settings-page.test.tsx`
promise: On a phone the Settings list is a column of sections with its groups' names and Find a setting, the open section takes its place with no sideways scroll, and its section links and Your account choices each have a 44px tap area; while a chosen language is being saved the other choice waits, so one save carries the choice made.
promise: (moved from settings-overlay.spec.ts and language.spec.ts, #218)
promise: Appearance offers Light, Dark and System in both languages, checks the saved one, saves only a new choice and moves by arrow keys; About names a release, a main build and a source build, lists every shipped What's new entry in the interface language with the earlier ones opened and closed in place, and links both licenses (#616).
promise: Your voice is the eighteenth row, among the pages on their own.
promise: (#1481)
promise: An Agent's page opens on its Settings tab, and an address at a fragment keeps the fragment's focus over that tab (#2063).
runtime: 1.3 s
also guarded by: settings-overlay.spec.ts (the overlay through the server, per Role)
also guarded by, language.spec.ts (a saved language on the whole app)
decision: new
