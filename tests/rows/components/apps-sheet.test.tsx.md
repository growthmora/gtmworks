file: `components/apps-sheet.test.tsx`
promise: Connect apps as a sheet (#201): the sidebar button opens it with the keyboard in the search field; the close button, Escape and a press on the backdrop close it with its leave, back to the button
promise; while the apps are read it draws its head and search with no list; an app's button opens its page inside the sheet with no router call and back returns to that button; Disconnect returns to the list and keeps the keyboard on the button once the apps are read again; back stays while a sign-in is followed; an app whose test never reached the Engine says it could not check, and its Try again opens the app and runs the test in one click, showing Needs attention and the Engine's own reason, never Reconnect (#1025)
promise; a non-Owner reads it with no button; the count on the button is the badge's, read once after the page is drawn and again when the sheet opens, and an Engine that cannot be read leaves it out and the sheet says only so; on a phone the sheet opened from the drawer holds Tab and Escape closes it alone.
promise: The apps are read by the browser (`GET /api/company-apps`)
promise, kept per Company and language: a read under a minute old serves the next page with no read of its own, another language reads again, and a read that fails after a good one keeps the count and the open app's page; Disconnect reads them again without drawing the page behind; back is marked unavailable while a sign-in is followed, and closing the sheet then cancels the sign-in (sent with keepalive)
promise, closes the vendor's window and says so in a toast.
promise, a page drawn with nothing held shows the list the web process kept at once while the Engine's read is held, and the read replaces it; when that read fails, the kept list's apps are tested as if it were the read (#2498).
promise: While an app's test has not answered the sidebar's count and the sheet's chip name no connected number (#2513).
promise: A test that never answers is asked again until it is given up and then leaves its app checking; the test counts only its own Company's asks, so a retry an earlier test left on the real clock cannot change it (#2736). The list holds `aria-busy="true"` while the apps are read and an app's test is waited for, and `false` once the last answer is drawn; a test that never answers is waited for until it is given up, with the clock moved on to each retry, not a count of steps (#2752). A test asked for any other Company (an earlier test's retry) is answered at once by the stub, so it is never held, never counted among a test's own, and never keeps a place in Settings' queue of four; the busy-list test sends one to prove it (#3108's queue run).
runtime: 4 s
also guarded by: settings-apps.spec.ts (the sheet through the server, per Role)
decision: new
decision, extended (#2498)
decision, extended (#2498): a refused read drops the kept list, and a kept list answered after a change is not shown
decision, extended (#2513)
decision, extended (#2754): a sheet opened while a read of the Company's apps is on its way is given that read (#2634)
decision, extended (#2736)
decision, extended (#3418): the account menu is gone, and its Connect apps item with it
