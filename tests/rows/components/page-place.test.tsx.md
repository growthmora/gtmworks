file: `components/page-place.test.tsx`
promise: Back and Forward bring a page that scrolls inside its own box to where it was left, once it is tall enough to, and hold it there until its parts have settled; a link opens a page at its top, one Back came to before included, and left there it comes back at its top (#5859); a person who scrolls, presses or types before the page is all there stays where they are; a page says nothing of its place while the next is on its way or an overlay takes a history entry (#5363).
runtime: 3 s
also guarded by: `page-places.spec.ts` (the running app's own pages and router)
decision: new (#5363)
