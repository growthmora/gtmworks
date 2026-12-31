file: `screen-settings.test.mjs`
promise: What Settings is drawn from is one read for its frame and one for each section, which `GET /api/screens/settings` and `GET /api/screens/settings-section` answer (#5786): each Role opens its own sections and is told which one is not theirs; opening a section asks for that section's reads and no other's; a signed-out reader is sent to sign in with the way back, an old Agent address to the Agent's page, a removed Member where they are told so, a person of another Company "not found"; a read that failed is 503, and a part the section says it could not read stays null in its answer.
promise: A value a Role may not see is in none of its answers, and no key, token or secret is in anyone's (#5786).
promise: Every value of both reads is one JSON carries unchanged, a kept read of a part among them (#5786).
runtime: 0.7 s
also guarded by: settings-overlay.spec.ts, settings-team.spec.ts and the other `settings-*.spec.ts` (the page drawn from the reads), route-permissions.test.mjs (a screen's route answers through lib/screen-read.ts)
decision: new (#5786)
