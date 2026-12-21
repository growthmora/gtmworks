file: `settings-page.test.mjs`
promise: The overlay lists the reference's sections then About, which every Role sees (#616)
promise, and a Viewer sees only theirs; a search finds only the sections the Role sees, by their name in the interface language, Arabic without its marks (#613)
promise, and by what each page does, from its `settingsFind.<section>` words in both catalogues, the English and the Arabic words finding Members and every section having them (#1552)
promise; "Open company knowledge" has the Company knowledge address for every Role but a Viewer (#192)
promise; a learned Skill's page has an address for the Roles that read Learning, and none for a Viewer or a name the page would not accept (#2066)
promise; Engine logs and system is the install owner Administrator's Settings section in the Engine group (the raw Engine dashboard linked inside it), and no other Role sees it (#869, #3707)
promise; Backup is the install owner's alone, whatever their Role, and absent for an Administrator who is not one, in the list and a search (#917).
promise: Your voice stands on its own beside Your account for every Role with a box, and a Viewer is never opened on it.
promise: (#1481)
runtime: 0.3 s
also guarded by: settings-overlay.spec.ts
decision: keep
decision, extended (#192)
decision, extended (#2066)
decision, extended (#3707)
