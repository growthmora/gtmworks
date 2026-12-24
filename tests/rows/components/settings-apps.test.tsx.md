file: `components/settings-apps.test.tsx`
promise: Settings, Apps as a component: connected and attention apps are grouped apart from the rest and searched in either language; a non-Owner gets no button; Connect opens the vendor's window at the click, points it at the sign-in page and follows it until connected; a refused connect closes that window and says why; Disconnect asks first, naming the Agents that lose it, then returns to the list.
promise: (#30)
promise: The list and an app's page take the place they are drawn in (an address per view in Settings)
promise; a connect or disconnect also reads the apps again for the sidebar's count; an Engine that cannot be read shows only that, and one offering no app only that; while a sign-in is followed, back is marked unavailable and has no address, so neither a modifier nor a middle click leaves; a blocked sign-in window starts no sign-in and says how to allow it.
promise: (#201)
promise: Per Agent (#30): a connected card shows the faces of the Agents that use it; an app's page has one row per Agent with its own state and a switch only for an Agent on its own profile, none for a non-Owner; a switch signs in or turns off for that Agent alone with its toast; an Agent needing attention has its own Reconnect; Who gets access refuses none picked and signs in each picked Agent at its own click; no page names the engine or shows a path, in either language.
promise: (#459)
promise: The own-tool card adds a command that runs in the work sandbox: no address, a command and its arguments one per line, a missing command said and nothing sent, and a command server's page shows its command as typed. its key rows are a name and a masked multiline value, sent with Test and Add, an added server's page lists their names only, and the rows read whole in Egyptian Arabic (#1021)
promise; a keyed server turned on for an Agent, through Connect or that Agent's switch, asks for every key's value again, one hidden input per name, and sends nothing until they are typed (#1037).
promise: (#914)
promise: An app whose install has no client of its own opens no window, sends nothing and says what the install owner adds, with the steps; a sign-in the vendor refused says its reason, naming the app.
promise: (#1025)
promise: An app the Engine never tested reads unchecked with Try again, never Reconnect, and a missing OAuth client hides only sign-in actions, so checking an existing connection stays offered; a refused test shows the Engine's own short reason beside each Agent it refused.
promise: Each key row has an "as a file" switch that Test sends, and the card marks which keys are files, in both languages; a value input is marked by the picked Agents' own servers, naming them when they differ (#1022).
promise: Replace values sends only the keys typed, by name, to each Agent that has the server on, says when none is typed and reads whole in Egyptian Arabic (#1023).
promise: Connected holds only a working App and Waiting for you the App that waits for its sign-in, needs attention or is being checked; the count says Checking… with no number while a test runs (#2513).
promise: A search no App answers lists the Skills that reach it with their Agents linked to each Agent's tools, offers "Your own tool (MCP)" to an Administrator and says an Administrator adds it to anyone else, says nothing reaches it when no Skill does and that the Skills could not be read when an Agent's cannot, in both languages (#2515).
promise: A shared Skill links to the Skills page, an App hidden only by the open category offers no Skills, and a read that failed after a good one says the Skills cannot be read (#2515).
promise: An App that waits for its sign-in reads Manage on its card, a server the Owner added included, never Sign in, and the card still says it waits (#2516).
promise: An App's page shows only the history read for that App, and a read again that fails leaves the lines out (#2809).
promise: (#2908) The own-tool form: only the pressed button says it runs, Remove and Disconnect say so while they run, an Add asks every picked Agent and lists each one's outcome, a taken name is refused with its App's page offered, the name's Engine key is shown and an Arabic-only name refused before anything is sent, a refused field or a press's result is focused, an Add every Agent answered opens the new App's page; a Token App's page replaces the token for every Agent that has it on; an App two servers share shows each address.
promise: An Administrator's "Add your own tool" sits beside the search and opens the own-tool form, and a Member who is not one has none; the empty answer keeps its own (#2706).
promise: An App still being checked stays under Connected and Waiting for you counts only the App that waits; an Add whose Activity line was not written reads added with its line missing and reads the Apps again, a retry says the line is written, and a preset's per-Agent outcomes stay when its card becomes the added server's (#3042).
promise: A preset's missing Activity line is written from the App page it became by its Write the line button, which sends the Agent and the App and no key, says the line is written, and says a refusal under it; a late answer leaves outcomes a later step dismissed dismissed (#3111).
promise: One lost ask about a sign-in ends nothing on the page: it goes on being followed until it is connected.
promise: An App whose client the Company makes at the vendor says which address to name there as its redirect URL.
promise: An App that did not answer is said to have lost its sign-in only when that may be why: one with no sign-in, or whose server was down, says that it didn't answer.
runtime: 15 s
also guarded by: settings-apps.spec.ts
decision: new
decision, extended (#2515)
decision, extended (#2513)
decision, extended (#2516)
decision, extended (#2663)
decision, extended (#2809)
decision, extended (#2908)
decision, extended (#2706)
decision, extended (#3042)
decision, extended (#3111)
