file: `device-app.spec.ts`
promise: With its switch on, the Device app opens All conversations in the frame from files the browser keeps, and asks the server for no page but the one that starts it, which is never kept and carries the headers of every page; its files are kept for good, by names that carry their content (#5783).
promise: The switch in Settings › Your account is off at first, keeps nothing on a browser that never pressed it, opens the app when turned on, and turned off gives the server's page next. A press on a page that has not moved opens the server's in the same window and Back returns (#5783).
promise: Signed out, the app goes to sign in and returns to the address it was asked for; a Company of others is "not found"; a read that failed says so, and Try again reads it again; an answer of a newer release than the files on the page loads the address anew (#5783).
promise: All conversations looks the same through both doors, pixel for pixel, at 1440 and 390 px (#5783).
runtime: 15 s
also guarded by: all-conversations.spec.ts and sidebar-*.spec.ts, which run through the Device app's door too (tests/doors.ts)
decision: new (#5783)

## Cases

| `device-app.spec.ts` "with the switch on, All conversations opens in the frame and works, with no page asked of the server but the one that starts it" | stays | New (#5783): Only the running app has both doors: which documents the window asks for, the start page's headers through the gateway, the built files' names and how long they are kept, and an action sent to its route. |
| `device-app.spec.ts` "a press on a page that has not moved opens the server's in the same window, and Back returns; the switch in Settings turns the app on and off" | stays | New (#5783): The way between the two doors is the browser's own history over the proxy's choice, which no component test has. |
| `device-app.spec.ts` "a session that ended goes to sign in and returns; a Company of others is "not found"; a read that failed says so, with Try again" | stays | New (#5783): Sign-in's way back crosses the session cookie, the proxy and the app's first reads. |
| `device-app.spec.ts` "All conversations looks the same through both doors: computer" | stays | New (#5783): The whole page drawn by each door, compared pixel for pixel at 1440 px. |
| `device-app.spec.ts` "All conversations looks the same through both doors: phone" | stays | New (#5783): The same at 390 px. |
