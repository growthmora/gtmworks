file: `components/device-leaving.test.tsx`
promise: The Device app leaves for a page the server draws once nothing is unsaved (#5792): with nothing unsaved it leaves at once; unsaved work, in a frame of gtmworks's own too, takes the page away so it hands over what it holds, and is waited for; a write on its way is answered first, and a read is not waited for. With no network the router waits for it (device-router.test.tsx).
runtime: —
also guarded by: plan-board-leaving.spec.ts through the Device app's door (tests/doors.ts)
decision: new (#5792)
