file: `at-rest.ts`
promise: browser helper: every measure a test takes through a locator (`boundingBox()`, and an `evaluate` or `evaluateAll` whose function reads a place or a size) waits until the element is at rest (no finite animation that can move it on it, on what holds it or on its frame, and one place in two frames running), finds an element drawn anew again, and gives a box to a hundredth of a pixel; one that never rests fails the measure naming what moves it (#4772)
runtime: —
also guarded by: at-rest.spec.ts
decision: helper
decision, new (#4772)
