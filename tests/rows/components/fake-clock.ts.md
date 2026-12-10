file: `components/fake-clock.ts`
promise: component helper: a fake clock for a dialog's 190 ms leave and a wait for what React draws next that leaves the clock still, so the exit-timing tests do not race a busy browser (new, #501)
runtime: —
also guarded by: components/ready-made.test.tsx
also guarded by, components/first-run-choice.test.tsx
also guarded by, components/settings-overlay.test.tsx
also guarded by, components/card-sheet.test.tsx
decision: helper
decision, new
