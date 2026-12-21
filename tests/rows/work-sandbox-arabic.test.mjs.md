file: `work-sandbox-arabic.test.mjs`
promise: The work sandbox image's Arabic check measures the line on its own page, never on the empty document Chromium starts with, and a page it cannot measure fails with the page's own error (#3992).
runtime: 0.3 s
also guarded by: scripts/check-work-sandbox.mjs (a built image)
decision: new (#3992)
