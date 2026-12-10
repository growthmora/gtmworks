file: `conversation-filter.test.mjs`
promise: The Conversations list's filters and order (#1495, B82): with nothing chosen the current ones show by last activity, and each choice counts the Conversations of the chosen Show (current, archived or both)
promise; choices of one kind add up, kinds narrow each other and the title search, an archived one is idle, an Agent chosen that the Show no longer holds stays a choice at none, an unknown status narrows nothing, and each chosen filter says what taking it off would show; the order is the last activity, the start, or the tokens used most first with the uncounted last; a page is the next after the last one shown in that order, and a row that left meanwhile does not lose its place; by tokens used, a page taken before the counts were in is followed by every row not shown yet once they are, whichever way the counts fall, and a cursor whose row has not moved goes on after it (#1601).
runtime: 0.1 s
also guarded by: components/conversation-filter-sort.test.tsx (the panel, chips, empty result and order drawn on these counts)
also guarded by; all-conversations.spec.ts (the same over the Engine's own figures)
decision: new (#1495)
