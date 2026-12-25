file: `components/work-list.test.tsx`
promise: Resting 400 ms on Work opens its places at once and then up to five boards, the latest first, with nothing in the list moving; passing over Work, or a page that opens under a pointer at rest, opens nothing (#5147).
promise: The list closes on leaving, a press, Escape and scrolling, the pointer crosses to it without losing it, and a press on Work goes where it goes (#5147).
promise: The right arrow opens it with its first item in focus, with the keys of the rail's other menus (#5147).
promise: A read that fails leaves the places and the other kind's boards, and another person on the same browser finds none of the first one's (#5147).
promise: A sign-in as another person, in another tab or in this page, leaves no board of the one in the list of the other (#5147).
promise: The number of Tasks on Work stays in sight, and a finger opens nothing (#5147).
runtime: —
also guarded by: work-list.spec.ts (the boards on the app, by Role)
decision: new (#5147)
