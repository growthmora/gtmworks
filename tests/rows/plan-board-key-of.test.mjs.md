file: `plan-board-key-of.test.mjs`
promise: The key a Plan board shortcut is read as (#1391, #1877): a letter, digit or mark by what it writes, `/` written with Shift too, `?` kept as itself and the Arabic question mark read as it, on an Arabic keyboard the letter or mark in its place (zah, where `/` is, is `/`)
promise, on QWERTZ `+` where `]` is read as `]`, and on AZERTY `!` where `/` is read as what it writes.
runtime: 0.1 s
also guarded by: plan-board-shortcuts.spec.ts (the keys pressed in the browser through the gate)
decision: new (#1877)
