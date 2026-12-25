file: `plan-board-history-limit.test.mjs`
promise: A read of an open Plan card's history not answered whole within the page's limit on it (`readLimit` in shared.js, #5156), or whose body the network cut, is a failed one: the card says its history could not be read, stops being busy and reads it again from Try again; older comments not answered are said as not loaded with their button offered again, and a linked comment's older page that failed is not asked again by the page itself, its button going on to the comment; a read not answered says nothing while a later one is open
runtime: 0.1 s
also guarded by: —
decision: new (#5156)
