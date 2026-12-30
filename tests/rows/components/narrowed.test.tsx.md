file: `components/narrowed.test.tsx`
promise: The Kanban board opens again with the search words and the filters it was left with in that browser tab, each board of the Company its own, and shows them in its box and its filter button; Clear filters clears them for good (#5420).
promise: The Library and All conversations are as they were narrowed at the same place in the browser's history, after a reload too, and whole at a new one; what one person narrowed by is not there for the next who signs in, and a browser that keeps nothing narrows as before (#5420).
runtime: 4 s
also guarded by: `board-places.spec.ts` (both boards in the running app, by a tab, by Back and after a reload)
decision: new (#5420)
