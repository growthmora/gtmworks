file: `components/company-apps-read.test.tsx`
promise: One page draw makes one read of the Company's apps and one test of each app that is on, however many parts of the page show them: the Shell's button and Settings › Apps share one read (#2634).
promise; a test asked again for an app is the one that answers, whichever of the two answers lands last, so an older test answer never replaces a newer one (#2634, ADR 0063).
promise; a change to an app lets go of every language's read on its way, and a list read begun under an earlier sign-in takes no place in the order of the next (#2839).
promise; a change that retires a first read, or another language's, reads it again, and a retired read the server refuses, before or after its replacement fails, still drops the list the web process kept (#3247).
promise: (#2614) A change in another tab of this browser reads the Company's apps again, and so does a tab come back to after a while.
runtime: 2 s
also guarded by: apps-sheet.test.tsx (the sheet and the count over the same store)
also guarded by; settings-apps.spec.ts (the section through the server)
decision: new (#2634)
decision, extended (#2839)
decision, extended (#2908)
decision, extended (#3247)
