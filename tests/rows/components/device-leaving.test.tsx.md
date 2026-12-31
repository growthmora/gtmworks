file: `components/device-leaving.test.tsx`
promise: The Device app leaves for a page the server draws once nothing is unsaved (#5792): with nothing unsaved it leaves at once; unsaved work, in a frame of gtmworks's own too, takes the page away so it hands over what it holds, and is waited for; a write on its way is answered first, and a read is not waited for; with no network the person is told, and it leaves once it is back.
runtime: —
also guarded by: plan-board-leaving.spec.ts through the Device app's door (tests/doors.ts)
decision: new (#5792)
