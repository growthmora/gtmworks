file: `components/fit-box.test.tsx`
promise: In a browser that does not know `field-sizing` (an iPhone before iOS 26.2) the chat's box grows with the words, up to its limit, is measured again at another width, and goes back to one line once empty.
promise: A placeholder of two lines is read whole in an empty box.
runtime: 2 s
also guarded by: nothing
decision: new
