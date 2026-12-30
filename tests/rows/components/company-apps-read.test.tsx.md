file: `components/company-apps-read.test.tsx`
promise: One page draw makes one read of the Company's apps and one test of each app that is on, however many parts of the page show them: the Shell's button and Settings › Apps share one read (#2634).
promise; a test asked again for an app is the one that answers, whichever of the two answers lands last, so an older test answer never replaces a newer one (#2634, ADR 0063).
promise; a change to an app lets go of every language's read on its way, and a list read begun under an earlier sign-in takes no place in the order of the next (#2839).
promise: (#2614) A change in another tab of this browser reads the Company's apps again, and so does a tab come back to after a while.
promise: (#3252) A person the server refused never keeps or later gets a list the web process kept, whatever read carried it or however late its kept answer lands, and an answer read for another person than the tab's is not drawn.
promise: (#3261) A refusal is the person's in every language of the Company, so a list another language's failed read carried forward is dropped and its kept answer not drawn; and a list or an app's test answered for another person leaves the list settled, unreadable or no longer checking, never reading with nothing on its way.
promise: (#3262) A refusal that names another person is an answer for someone else, so this reader's kept list stays; one naming this person drops it.
promise: (#3272) A failed test's retry is sent only while its list and sign-in still wait for it: one for a list read again, or for the person before a sign-in, sends nothing and never leaves the list busy; and no case leaves a retry for a later one.
promise: (#4455) An App a list reads as connected on one Agent and still checking on another is tested like any App that is on, so no Agent of it stays checking; and a later list keeps the last tested state only of the Agents it reads as checking.
runtime: 2 s
also guarded by: apps-sheet.test.tsx (the sheet and the count over the same store)
also guarded by; settings-apps.spec.ts (the section through the server)
decision: new (#2634)
decision, extended (#2839)
decision, extended (#2908)
decision, extended (#3252)
decision, extended (#3261)
decision, extended (#3262)
decision, extended (#3272)
