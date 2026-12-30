file: `components/later.test.tsx`
promise: A part of a page whose code is fetched when a press opens it is drawn as its code arrives, with no timer waited for (React holds what replaces a Suspense fallback for 300 ms), at once the next time, and its code is fetched once; code that did not come is said by the page around it and asked for again the next time (#5210).
runtime: 1 s
also guarded by: —
decision: new (#5210)
