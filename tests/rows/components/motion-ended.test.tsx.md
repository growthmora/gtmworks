file: `components/motion-ended.test.tsx`
promise: `motionEnded` (`tests/settled.ts`), the one wait for motion to end before a test measures, waits for every finite animation of an element, with `subtree` of its parts, and for one that began meanwhile; ignores an endless one; leaves out the ones a test names; counts a cancelled one as ended; and fails at its time limit naming the element and what still moves (#3924, spec #2749).
runtime: 1 s
also guarded by: fixed-waits.test.mjs (a test's own copy of the wait is refused)
decision: new (#3924)
