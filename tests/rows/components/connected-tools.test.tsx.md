file: `components/connected-tools.test.tsx`
promise: An Agent's "Connected tools" in its details (#204): each row's tile, name and use, ending in Connected with a check, Turned off for it, Needs attention or Not connected, in English and in the reference's Arabic; the Owner's Manage turns connected rows into Disconnect and reads Done, Done restores them, and Connect sits on a row not connected; an Agent with no app reads the empty line with its own name; an Engine that cannot be read shows the apps' line with no rows and no Manage.
promise: Drawn with no rows given, the section shows its heading alone and reads this Agent's tools from `/api/company-apps` after it, so no page waits on the Engine (#201)
promise, and a failed read shows the apps' line.
promise: A hand-off to the apps sheet takes the App's state from the sheet and runs no test again for the sheet's other results (#1592).
promise: Each row's state line sits under its description in the text column, and only a button is at the row's end: at 280 and 340 px, in English and Arabic, a waiting app's description keeps whole words on at most 3 lines with its state line below it (#2482).
promise: (#2697) An App added on the Connect apps sheet while an Agent's details are open shows in its Connected tools without a reload.
promise: (#4487) Connect says whether another Agent has the App on, never counting the Agent itself or one still waiting for its sign-in.
promise: (#4517) Connect says the App's sign-in kind as the Company's list has it.
runtime: 1 s
also guarded by: connected-tools.spec.ts (the rows on the server and the fake Engine)
decision: new
decision, extended (#2908)
