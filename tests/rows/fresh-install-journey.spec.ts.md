file: `fresh-install-journey.spec.ts`
promise: The whole journey on a fresh install (#329)
promise, on the fake Engine: the setup link creates the Owner with a password; signed out, they sign in with it, answer alone and land in one Conversation with Lead, whose reply comes in the same Conversation; the board opens as the Engine's own Kanban board with its five columns and the empty board's note naming Lead (#834)
promise, the sidebar's Private chats mark Lead as main and the Agents page lists it, and Lead's details show Latest activity and Connected tools; Lead's request to act is decided from its card in the Conversation, Lead's Engine session (#878, #883)
promise, offering the Owner Always allow too, and Allow once reaches the Run, which replies; Waiting on you and Numbers are on the path (a Conversation's request is the Run's own, no item there since #883)
promise; Connect apps in the "+" menu opens the sheet over the chat with the typed message kept, the Owner connects an app there, Lead's Connected tools lists it Connected and the log has one row, and Escape gives focus back to "+" (Lead asking for an app in its reply was the old Conversation record's ask_for_app, gone with #883)
promise; no visited page, nor Lead's details panel, the "+" menu or the apps sheet, names the Engine or an agency, in English or Arabic.
promise: (first-run project, last)
runtime: —
also guarded by: the tickets' own specs: first-run.spec.ts
also guarded by, conversation-steer.spec.ts
also guarded by, settings-apps.spec.ts
also guarded by, connected-tools.spec.ts
also guarded by, plus-menu-items.spec.ts
decision: new (#329)
